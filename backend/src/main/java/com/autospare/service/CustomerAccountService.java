package com.autospare.service;

import com.autospare.dto.customers.CustomerAccountResponse;
import com.autospare.dto.customers.CustomerLedgerEntryResponse;
import com.autospare.dto.customers.CustomerPaymentResponse;
import com.autospare.dto.customers.CustomerResponse;
import com.autospare.dto.sales.SaleLineResponse;
import com.autospare.dto.sales.SaleResponse;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Service
public class CustomerAccountService {
    private static final RowMapper<SaleResponse> SALE_MAPPER = (rs, rowNum) -> {
        BigDecimal previousBalance = rs.getBigDecimal("previous_balance");
        BigDecimal previousArrearsPaid = rs.getBigDecimal("previous_arrears_paid");
        BigDecimal totalPaymentReceived = rs.getBigDecimal("total_payment_received");
        BigDecimal outstandingAmount = rs.getBigDecimal("outstanding_amount");
        BigDecimal totalBalanceAfter = previousBalance
                .subtract(previousArrearsPaid)
                .add(outstandingAmount)
                .max(BigDecimal.ZERO)
                .setScale(2, RoundingMode.HALF_UP);
        return new SaleResponse(
                rs.getLong("id"),
                rs.getString("invoice_no"),
                rs.getObject("customer_id", Long.class),
                rs.getString("customer_name"),
                rs.getString("sale_type"),
                rs.getBigDecimal("subtotal"),
                rs.getBigDecimal("discount_amount"),
                rs.getBigDecimal("total_amount"),
                rs.getBigDecimal("paid_amount"),
                outstandingAmount,
                rs.getObject("created_at", OffsetDateTime.class),
                List.of(),
                previousBalance,
                previousArrearsPaid,
                totalPaymentReceived,
                totalBalanceAfter
        );
    };

    private final CustomerService customerService;
    private final JdbcTemplate jdbcTemplate;

    public CustomerAccountService(CustomerService customerService, JdbcTemplate jdbcTemplate) {
        this.customerService = customerService;
        this.jdbcTemplate = jdbcTemplate;
    }

    @Transactional(readOnly = true)
    public CustomerAccountResponse get(long customerId) {
        CustomerResponse customer = customerService.get(customerId);
        AccountTotals totals = jdbcTemplate.queryForObject("""
                SELECT COALESCE(SUM(s.total_amount - s.returned_amount), 0) AS total_purchases,
                       COALESCE(SUM(GREATEST(s.credit_amount - LEAST(s.credit_amount, s.returned_amount), 0)), 0)
                           AS total_credit_sales,
                       COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.customer_id = c.id), 0) AS total_paid,
                       c.opening_balance,
                       c.outstanding_balance
                FROM customers c
                LEFT JOIN sales s ON s.customer_id = c.id
                WHERE c.id = ?
                GROUP BY c.id
                """, (rs, rowNum) -> new AccountTotals(
                rs.getBigDecimal("total_purchases"),
                rs.getBigDecimal("total_credit_sales"),
                rs.getBigDecimal("total_paid"),
                rs.getBigDecimal("opening_balance"),
                rs.getBigDecimal("outstanding_balance")
        ), customerId);

        CustomerResponse accountCustomer = new CustomerResponse(
                customer.id(), customer.name(), customer.phone(), customer.address(), customer.email(),
                customer.customerType(), customer.creditLimit(), totals.outstandingBalance(),
                customer.notes(), customer.active()
        );

        List<SaleResponse> summaries = jdbcTemplate.query("""
                SELECT s.id, s.invoice_no, s.customer_id,
                       COALESCE(s.customer_name, c.name, 'Walk-in customer') AS customer_name,
                       s.sale_type, s.subtotal, s.discount_amount, s.total_amount,
                       s.paid_amount, s.outstanding_amount, s.created_at,
                       s.previous_balance, s.previous_arrears_paid, s.total_payment_received
                FROM sales s LEFT JOIN customers c ON c.id = s.customer_id
                WHERE s.customer_id = ?
                ORDER BY s.created_at DESC, s.id DESC
                """, SALE_MAPPER, customerId);

        Map<Long, List<SaleLineResponse>> linesBySale = new HashMap<>();
        jdbcTemplate.query("""
                SELECT si.sale_id, si.id AS sale_item_id, si.product_id, si.sku, si.product_name,
                       si.quantity, si.unit_price, si.discount_type, si.discount_value,
                       si.discount_percentage, si.unit_discount_amount, si.final_unit_price,
                       si.discount_amount, si.net_sales_amount,
                       COALESCE(SUM(sri.quantity), 0) AS returned_quantity
                FROM sale_items si
                JOIN sales s ON s.id = si.sale_id
                LEFT JOIN sales_return_items sri ON sri.sale_item_id = si.id
                WHERE s.customer_id = ?
                GROUP BY si.id, si.sale_id, si.product_id, si.sku, si.product_name,
                         si.quantity, si.unit_price, si.discount_type, si.discount_value,
                         si.discount_percentage, si.unit_discount_amount, si.final_unit_price,
                         si.discount_amount, si.net_sales_amount, s.created_at
                ORDER BY s.created_at DESC, si.id
                """, (rs, rowNum) -> {
            long saleId = rs.getLong("sale_id");
            SaleLineResponse item = new SaleLineResponse(
                    rs.getLong("product_id"),
                    rs.getString("sku"),
                    rs.getString("product_name"),
                    rs.getInt("quantity"),
                    rs.getBigDecimal("unit_price"),
                    rs.getString("discount_type"),
                    rs.getBigDecimal("discount_value"),
                    rs.getBigDecimal("discount_percentage"),
                    rs.getBigDecimal("unit_discount_amount"),
                    rs.getBigDecimal("final_unit_price"),
                    rs.getBigDecimal("discount_amount"),
                    rs.getBigDecimal("net_sales_amount"),
                    rs.getLong("sale_item_id"),
                    rs.getInt("returned_quantity")
            );
            linesBySale.computeIfAbsent(saleId, ignored -> new ArrayList<>()).add(item);
            return saleId;
        }, customerId);

        List<SaleResponse> invoices = summaries.stream()
                .map(sale -> new SaleResponse(
                        sale.id(), sale.invoiceNo(), sale.customerId(), sale.customerName(), sale.saleType(),
                        sale.subtotal(), sale.discountAmount(), sale.totalAmount(), sale.paidAmount(),
                        sale.outstandingAmount(), sale.createdAt(),
                        linesBySale.getOrDefault(sale.id(), List.of()),
                        sale.previousBalance(), sale.previousArrearsPaid(),
                        sale.totalPaymentReceived(), sale.totalBalanceAfter()
                ))
                .toList();

        List<CustomerPaymentResponse> payments = jdbcTemplate.query("""
                SELECT p.id, p.customer_id, p.sale_id, s.invoice_no, p.amount,
                       p.method, p.notes, p.created_at
                FROM payments p
                LEFT JOIN sales s ON s.id = p.sale_id
                WHERE p.customer_id = ?
                ORDER BY p.created_at DESC, p.id DESC
                """, (rs, rowNum) -> new CustomerPaymentResponse(
                rs.getLong("id"),
                rs.getLong("customer_id"),
                rs.getObject("sale_id", Long.class),
                rs.getString("invoice_no"),
                rs.getBigDecimal("amount"),
                rs.getString("method"),
                rs.getString("notes"),
                rs.getObject("created_at", OffsetDateTime.class)
        ), customerId);

        List<CustomerLedgerEntryResponse> creditHistory = jdbcTemplate.query("""
                SELECT id, transaction_type, reference_type, reference_id,
                       debit_amount, credit_amount, balance_after, description, created_at
                FROM customer_ledger
                WHERE customer_id = ?
                ORDER BY created_at DESC, id DESC
                """, (rs, rowNum) -> new CustomerLedgerEntryResponse(
                rs.getLong("id"),
                rs.getString("transaction_type"),
                rs.getString("reference_type"),
                rs.getLong("reference_id"),
                rs.getBigDecimal("debit_amount"),
                rs.getBigDecimal("credit_amount"),
                rs.getBigDecimal("balance_after"),
                rs.getString("description"),
                rs.getObject("created_at", OffsetDateTime.class)
        ), customerId);

        return new CustomerAccountResponse(
                accountCustomer,
                totals.openingBalance(),
                totals.totalPurchases(),
                totals.totalCreditSales(),
                totals.totalPaid(),
                totals.outstandingBalance(),
                invoices,
                payments,
                creditHistory
        );
    }

    private record AccountTotals(
            BigDecimal totalPurchases,
            BigDecimal totalCreditSales,
            BigDecimal totalPaid,
            BigDecimal openingBalance,
            BigDecimal outstandingBalance
    ) {
    }
}
