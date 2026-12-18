package com.autospare.service;

import com.autospare.dto.sales.SalesReturnItemRequest;
import com.autospare.dto.sales.SalesReturnRequest;
import com.autospare.dto.sales.SalesReturnResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

@Service
public class SalesReturnService {
    private static final ZoneId SHOP_ZONE = ZoneId.of("Asia/Colombo");
    private final JdbcTemplate jdbcTemplate;
    private final CustomerCreditAgingService agingService;
    private final SyncEventService syncEventService;

    public SalesReturnService(JdbcTemplate jdbcTemplate) {
        this(jdbcTemplate, null, null);
    }

    public SalesReturnService(JdbcTemplate jdbcTemplate, CustomerCreditAgingService agingService) {
        this(jdbcTemplate, agingService, null);
    }

    @Autowired
    public SalesReturnService(
            JdbcTemplate jdbcTemplate,
            CustomerCreditAgingService agingService,
            SyncEventService syncEventService
    ) {
        this.jdbcTemplate = jdbcTemplate;
        this.agingService = agingService;
        this.syncEventService = syncEventService;
    }

    @Transactional
    public SalesReturnResponse record(long saleId, SalesReturnRequest request) {
        ensureUniqueItems(request.items());
        List<Long> customerIds = jdbcTemplate.query("""
                SELECT customer_id FROM sales WHERE id = ?
                """, (rs, rowNum) -> rs.getObject("customer_id", Long.class), saleId);
        if (customerIds.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Invoice not found");
        }
        Long customerId = customerIds.getFirst();
        BigDecimal customerBalance = customerId == null ? null : lockCustomer(customerId);
        SaleHeader sale = lockSale(saleId);
        if (sale.customerId() != null && !sale.customerId().equals(customerId)) {
            throw new IllegalStateException("Invoice customer changed while processing a return");
        }
        if (customerId == null && request.refundMethod().equals("ACCOUNT_CREDIT")) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Account credit refunds require a registered customer account"
            );
        }

        List<SaleLineCandidate> saleLines = jdbcTemplate.query("""
                SELECT si.id, si.product_id, si.product_name, si.quantity, si.unit_cost,
                       si.net_sales_amount, si.cogs_amount,
                       COALESCE(SUM(sri.quantity), 0) AS returned_quantity,
                       COALESCE(SUM(sri.refund_amount), 0) AS refunded_amount,
                       COALESCE(SUM(sri.cogs_reversed), 0) AS cogs_reversed
                FROM sale_items si
                LEFT JOIN sales_return_items sri ON sri.sale_item_id = si.id
                WHERE si.sale_id = ?
                GROUP BY si.id
                """, (rs, rowNum) -> new SaleLineCandidate(
                rs.getLong("id"),
                rs.getLong("product_id"),
                rs.getString("product_name"),
                rs.getInt("quantity"),
                rs.getBigDecimal("unit_cost"),
                rs.getBigDecimal("net_sales_amount"),
                rs.getBigDecimal("cogs_amount"),
                rs.getInt("returned_quantity"),
                rs.getBigDecimal("refunded_amount"),
                rs.getBigDecimal("cogs_reversed")
        ), saleId);
        Map<Long, SaleLineCandidate> linesById = new HashMap<>();
        saleLines.forEach(line -> linesById.put(line.id(), line));

        List<PreparedReturn> prepared = new ArrayList<>();
        Set<Long> restockProductIds = new TreeSet<>();
        for (SalesReturnItemRequest item : request.items()) {
            SaleLineCandidate line = linesById.get(item.saleItemId());
            if (line == null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Return item is not on this invoice");
            }
            int remainingQuantity = line.quantity() - line.returnedQuantity();
            if (item.quantity() > remainingQuantity) {
                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "Return quantity exceeds the remaining quantity for " + line.productName()
                );
            }
            BigDecimal remainingRefund = line.netSalesAmount().subtract(line.refundedAmount());
            BigDecimal refundAmount = item.quantity() == remainingQuantity
                    ? remainingRefund
                    : money(line.netSalesAmount()
                        .multiply(BigDecimal.valueOf(item.quantity()))
                        .divide(BigDecimal.valueOf(line.quantity()), 2, RoundingMode.HALF_UP))
                        .min(remainingRefund);
            BigDecimal cogsReversed = item.restockable()
                    ? money(line.unitCost().multiply(BigDecimal.valueOf(item.quantity())))
                        .min(line.cogsAmount().subtract(line.cogsReversed()))
                    : BigDecimal.ZERO.setScale(2);
            prepared.add(new PreparedReturn(item, line, refundAmount, cogsReversed));
            if (item.restockable()) {
                restockProductIds.add(line.productId());
            }
        }

        Map<Long, InventoryBalance> inventories = new HashMap<>();
        for (Long productId : restockProductIds) {
            inventories.put(productId, lockInventory(productId));
        }
        BigDecimal returnTotal = prepared.stream()
                .map(PreparedReturn::refundAmount)
                .reduce(BigDecimal.ZERO.setScale(2), BigDecimal::add);
        BigDecimal invoiceOutstanding = sale.outstandingAmount()
                .subtract(returnTotal)
                .max(BigDecimal.ZERO)
                .setScale(2, RoundingMode.HALF_UP);
        BigDecimal newReturnedAmount = sale.returnedAmount().add(returnTotal);

        Long returnSequence = jdbcTemplate.queryForObject("SELECT nextval('sales_return_number_seq')", Long.class);
        if (returnSequence == null) {
            throw new IllegalStateException("Could not allocate sales return number");
        }
        String returnNo = "SRET-" + LocalDate.now(SHOP_ZONE).format(DateTimeFormatter.BASIC_ISO_DATE)
                + "-" + String.format("%06d", returnSequence);
        Long returnId = jdbcTemplate.queryForObject("""
                INSERT INTO sales_returns (return_no, sale_id, total_amount, refund_method, notes)
                VALUES (?, ?, ?, ?, ?)
                RETURNING id
                """, Long.class, returnNo, saleId, returnTotal, request.refundMethod(), clean(request.notes()));
        if (returnId == null) {
            throw new IllegalStateException("Could not save sales return");
        }

        for (PreparedReturn item : prepared) {
            InventoryBalance inventory = item.request().restockable()
                    ? inventories.get(item.line().productId())
                    : null;
            BigDecimal averageCostAfter = null;
            BigDecimal inventoryValueChange = null;
            int quantityAfter = 0;
            if (inventory != null) {
                int quantity = item.request().quantity();
                quantityAfter = Math.addExact(inventory.quantityOnHand(), quantity);
                BigDecimal oldValue = inventory.averageUnitCost()
                        .multiply(BigDecimal.valueOf(inventory.quantityOnHand()));
                BigDecimal returnedValue = item.line().unitCost().multiply(BigDecimal.valueOf(quantity));
                averageCostAfter = inventory.quantityOnHand() == 0
                        ? item.line().unitCost()
                        : oldValue.add(returnedValue)
                            .divide(BigDecimal.valueOf(quantityAfter), 6, RoundingMode.HALF_UP);
                inventoryValueChange = money(
                        averageCostAfter.multiply(BigDecimal.valueOf(quantityAfter)).subtract(oldValue)
                );
                jdbcTemplate.update("""
                        UPDATE inventory
                        SET quantity_on_hand = ?, average_unit_cost = ?,
                            updated_at = CURRENT_TIMESTAMP, version = version + 1
                        WHERE product_id = ?
                        """, quantityAfter, averageCostAfter, item.line().productId());
            }

            jdbcTemplate.update("""
                    INSERT INTO sales_return_items
                        (return_id, sale_item_id, product_id, quantity, restocked,
                         unit_cost, refund_amount, cogs_reversed)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """, returnId, item.line().id(), item.line().productId(), item.request().quantity(),
                    item.request().restockable(), item.line().unitCost(), item.refundAmount(),
                    item.cogsReversed());

            if (inventory != null) {
                jdbcTemplate.update("""
                        INSERT INTO stock_movements
                            (product_id, movement_type, quantity_change, quantity_after, reason,
                             unit_cost, inventory_value_change, average_cost_after, reference_type, reference_id)
                        VALUES (?, 'SALES_RETURN', ?, ?, ?, ?, ?, ?, 'SALES_RETURN', ?)
                        """, item.line().productId(), item.request().quantity(), quantityAfter,
                        "Sales return " + returnNo, item.line().unitCost(), inventoryValueChange,
                        averageCostAfter, returnId);
            }
        }

        jdbcTemplate.update("""
                UPDATE sales
                SET returned_amount = ?, outstanding_amount = ?
                WHERE id = ?
                """, newReturnedAmount, invoiceOutstanding, saleId);

        BigDecimal cashRefundAmount = BigDecimal.ZERO.setScale(2);
        BigDecimal accountCreditAmount = returnTotal;
        if (!request.refundMethod().equals("ACCOUNT_CREDIT")) {
            BigDecimal customerDebt = customerId == null
                    ? sale.outstandingAmount()
                    : customerBalance.max(BigDecimal.ZERO);
            cashRefundAmount = returnTotal.subtract(returnTotal.min(customerDebt));
            accountCreditAmount = returnTotal.subtract(cashRefundAmount);
            if (cashRefundAmount.signum() > 0) {
                jdbcTemplate.update("""
                        INSERT INTO sale_refunds (return_id, amount, method) VALUES (?, ?, ?)
                        """, returnId, cashRefundAmount, request.refundMethod());
            }
        }

        BigDecimal updatedCustomerBalance = customerBalance;
        if (customerId != null && returnTotal.signum() > 0) {
            BigDecimal afterReturn = customerBalance.subtract(returnTotal);
            jdbcTemplate.update("""
                    INSERT INTO customer_ledger
                        (customer_id, transaction_type, reference_type, reference_id,
                         debit_amount, credit_amount, balance_after, description)
                    VALUES (?, 'SALES_RETURN', 'SALES_RETURN', ?, 0, ?, ?, ?)
                    """, customerId, returnId, returnTotal, afterReturn, "Sales return " + returnNo);
            updatedCustomerBalance = afterReturn;
            if (cashRefundAmount.signum() > 0) {
                updatedCustomerBalance = afterReturn.add(cashRefundAmount);
                jdbcTemplate.update("""
                        INSERT INTO customer_ledger
                            (customer_id, transaction_type, reference_type, reference_id,
                             debit_amount, credit_amount, balance_after, description)
                        VALUES (?, 'REFUND', 'SALES_RETURN', ?, ?, 0, ?, ?)
                        """, customerId, returnId, cashRefundAmount, updatedCustomerBalance,
                        "Cash refund for " + returnNo);
            }
            jdbcTemplate.update("""
                    UPDATE customers
                    SET outstanding_balance = ?, updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """, updatedCustomerBalance, customerId);
        }

        OffsetDateTime createdAt = jdbcTemplate.queryForObject("""
                SELECT created_at FROM sales_returns WHERE id = ?
                """, (rs, rowNum) -> rs.getObject("created_at", OffsetDateTime.class), returnId);
        if (agingService != null) {
            agingService.syncOverdueNotifications();
        }
        if (syncEventService != null) {
            syncEventService.publish("RETURN_RECORDED");
        }
        return new SalesReturnResponse(
                returnId,
                returnNo,
                saleId,
                returnTotal,
                cashRefundAmount,
                accountCreditAmount,
                invoiceOutstanding,
                updatedCustomerBalance,
                createdAt
        );
    }

    private BigDecimal lockCustomer(long customerId) {
        List<BigDecimal> balances = jdbcTemplate.query("""
                SELECT outstanding_balance FROM customers WHERE id = ? FOR UPDATE
                """, (rs, rowNum) -> rs.getBigDecimal("outstanding_balance"), customerId);
        if (balances.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer account not found");
        }
        return balances.getFirst();
    }

    private SaleHeader lockSale(long saleId) {
        List<SaleHeader> sales = jdbcTemplate.query("""
                SELECT id, invoice_no, customer_id, total_amount, paid_amount,
                       outstanding_amount, returned_amount
                FROM sales WHERE id = ? FOR UPDATE
                """, (rs, rowNum) -> new SaleHeader(
                rs.getLong("id"),
                rs.getString("invoice_no"),
                rs.getObject("customer_id", Long.class),
                rs.getBigDecimal("total_amount"),
                rs.getBigDecimal("paid_amount"),
                rs.getBigDecimal("outstanding_amount"),
                rs.getBigDecimal("returned_amount")
        ), saleId);
        if (sales.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Invoice not found");
        }
        return sales.getFirst();
    }

    private InventoryBalance lockInventory(long productId) {
        List<InventoryBalance> inventories = jdbcTemplate.query("""
                SELECT quantity_on_hand, average_unit_cost
                FROM inventory WHERE product_id = ? FOR UPDATE
                """, (rs, rowNum) -> new InventoryBalance(
                rs.getInt("quantity_on_hand"),
                rs.getBigDecimal("average_unit_cost")
        ), productId);
        if (inventories.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Inventory record not found for returned item");
        }
        return inventories.getFirst();
    }

    private void ensureUniqueItems(List<SalesReturnItemRequest> items) {
        if (items.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "At least one return item is required");
        }
        Set<Long> ids = new HashSet<>();
        for (SalesReturnItemRequest item : items) {
            if (!ids.add(item.saleItemId())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A sale item may appear only once per return");
            }
        }
    }

    private BigDecimal money(BigDecimal value) {
        return value.setScale(2, RoundingMode.HALF_UP);
    }

    private String clean(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private record SaleHeader(
            Long id, String invoiceNo, Long customerId, BigDecimal totalAmount,
            BigDecimal paidAmount, BigDecimal outstandingAmount, BigDecimal returnedAmount
    ) {
    }

    private record SaleLineCandidate(
            Long id, Long productId, String productName, int quantity, BigDecimal unitCost,
            BigDecimal netSalesAmount, BigDecimal cogsAmount, int returnedQuantity,
            BigDecimal refundedAmount, BigDecimal cogsReversed
    ) {
    }

    private record PreparedReturn(
            SalesReturnItemRequest request, SaleLineCandidate line,
            BigDecimal refundAmount, BigDecimal cogsReversed
    ) {
    }

    private record InventoryBalance(int quantityOnHand, BigDecimal averageUnitCost) {
    }
}
