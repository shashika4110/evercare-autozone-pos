
package com.autospare.service;

import com.autospare.dto.inventory.PurchasePaymentRequest;
import com.autospare.dto.inventory.PurchasePaymentResponse;
import com.autospare.dto.inventory.PurchaseReceiptItemRequest;
import com.autospare.dto.inventory.PurchaseReceiptItemResponse;
import com.autospare.dto.inventory.PurchaseReceiptRequest;
import com.autospare.dto.inventory.PurchaseReceiptResponse;
import com.autospare.dto.inventory.PurchaseReturnItemRequest;
import com.autospare.dto.inventory.PurchaseReturnRequest;
import com.autospare.dto.inventory.PurchaseReturnResponse;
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
public class PurchaseService {

    private static final ZoneId SHOP_ZONE = ZoneId.of("Asia/Colombo");

    private final JdbcTemplate jdbcTemplate;

    public PurchaseService(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Transactional(readOnly = true)
    public List<PurchaseReceiptResponse> list() {

        List<ReceiptSummary> receipts = jdbcTemplate.query("""
                SELECT pr.id, pr.receipt_no, s.name AS supplier_name,
                       pr.total_amount, pr.notes, pr.created_at
                FROM purchase_receipts pr
                JOIN suppliers s ON s.id = pr.supplier_id
                ORDER BY pr.created_at DESC, pr.id DESC
                """, (rs, rowNum) -> new ReceiptSummary(
                rs.getLong("id"),
                rs.getString("receipt_no"),
                rs.getString("supplier_name"),
                rs.getBigDecimal("total_amount"),
                rs.getString("notes"),
                rs.getObject("created_at", OffsetDateTime.class)
        ));

        return receipts.stream()
                .map(receipt -> loadReceipt(receipt.id()))
                .toList();
    }

    @Transactional
    public PurchaseReceiptResponse receive(PurchaseReceiptRequest request) {

        String supplierName = cleanRequired(
                request.supplierName(),
                "Supplier name"
        );

        List<PurchaseReceiptItemRequest> items = request.items();

        ensureUniqueProducts(items);

        Map<Long, LockedInventory> locked = new HashMap<>();

        for (Long productId : new TreeSet<>(
                items.stream()
                        .map(PurchaseReceiptItemRequest::productId)
                        .toList()
        )) {
            locked.put(productId, lockInventory(productId));
        }

        jdbcTemplate.update("""
                INSERT INTO suppliers (name, phone)
                VALUES (?, ?)
                ON CONFLICT DO NOTHING
                """,
                supplierName,
                clean(request.supplierPhone())
        );

        Long supplierId = jdbcTemplate.queryForObject(
                "SELECT id FROM suppliers WHERE lower(name) = lower(?)",
                Long.class,
                supplierName
        );

        if (supplierId == null) {
            throw new IllegalStateException("Could not save supplier");
        }

        List<PreparedReceiptItem> prepared = items.stream().map(item -> {

            LockedInventory inventory = locked.get(item.productId());

            BigDecimal unitCost = money6(item.unitCost());

            BigDecimal lineTotal = money(
                    unitCost.multiply(BigDecimal.valueOf(item.quantity()))
            );

            BigDecimal oldValue = inventory.averageUnitCost()
                    .multiply(BigDecimal.valueOf(inventory.quantityOnHand()));

            BigDecimal receivedValue = unitCost.multiply(
                    BigDecimal.valueOf(item.quantity())
            );

            int updatedQuantity = Math.addExact(
                    inventory.quantityOnHand(),
                    item.quantity()
            );

            BigDecimal averageCost = oldValue.add(receivedValue)
                    .divide(
                            BigDecimal.valueOf(updatedQuantity),
                            6,
                            RoundingMode.HALF_UP
                    );

            return new PreparedReceiptItem(
                    item,
                    inventory,
                    unitCost,
                    lineTotal,
                    updatedQuantity,
                    averageCost
            );

        }).toList();

        BigDecimal total = prepared.stream()
                .map(PreparedReceiptItem::lineTotal)
                .reduce(BigDecimal.ZERO.setScale(2), BigDecimal::add);

        Long receiptSequence = jdbcTemplate.queryForObject(
                "SELECT nextval('purchase_receipt_number_seq')",
                Long.class
        );

        if (receiptSequence == null) {
            throw new IllegalStateException(
                    "Could not allocate purchase receipt number"
            );
        }

        String receiptNo = "PUR-" +
                LocalDate.now(SHOP_ZONE)
                        .format(DateTimeFormatter.BASIC_ISO_DATE)
                + "-" + String.format("%06d", receiptSequence);

        Long receiptId = jdbcTemplate.queryForObject("""
                INSERT INTO purchase_receipts
                    (receipt_no, supplier_id, total_amount, notes)
                VALUES (?, ?, ?, ?)
                RETURNING id
                """,
                Long.class,
                receiptNo,
                supplierId,
                total,
                clean(request.notes())
        );

        if (receiptId == null) {
            throw new IllegalStateException(
                    "Could not save purchase receipt"
            );
        }

        // Initial supplier payment

        BigDecimal initialPayment = request.initialPaymentAmount() == null
                ? BigDecimal.ZERO.setScale(2)
                : money(request.initialPaymentAmount());

        if (initialPayment.compareTo(BigDecimal.ZERO) < 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Initial payment cannot be negative"
            );
        }

        if (initialPayment.compareTo(total) > 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Initial payment cannot exceed purchase total"
            );
        }

        if (initialPayment.compareTo(BigDecimal.ZERO) > 0) {

            String method = normalizePaymentMethod(
                    request.initialPaymentMethod()
            );

            recordSupplierPayment(
                    receiptId,
                    receiptNo,
                    initialPayment,
                    method,
                    clean(request.initialPaymentNotes())
            );
        }

        // Existing inventory and weighted-average costing logic

        for (PreparedReceiptItem item : prepared) {

            LockedInventory inventory = item.inventory();

            jdbcTemplate.update("""
                    INSERT INTO purchase_receipt_items
                        (receipt_id, product_id, product_name, sku,
                         quantity, unit_cost, line_total)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    receiptId,
                    item.request().productId(),
                    inventory.productName(),
                    inventory.sku(),
                    item.request().quantity(),
                    item.unitCost(),
                    item.lineTotal()
            );

            jdbcTemplate.update("""
                    UPDATE inventory
                    SET quantity_on_hand = ?,
                        average_unit_cost = ?,
                        updated_at = CURRENT_TIMESTAMP,
                        version = version + 1
                    WHERE product_id = ?
                    """,
                    item.updatedQuantity(),
                    item.averageCost(),
                    item.request().productId()
            );

            BigDecimal valueChange = money(
                    item.averageCost()
                            .multiply(BigDecimal.valueOf(item.updatedQuantity()))
                            .subtract(
                                    inventory.averageUnitCost()
                                            .multiply(
                                                    BigDecimal.valueOf(
                                                            inventory.quantityOnHand()
                                                    )
                                            )
                            )
            );

            jdbcTemplate.update("""
                    INSERT INTO stock_movements
                        (product_id, movement_type, quantity_change,
                         quantity_after, reason, unit_cost,
                         inventory_value_change, average_cost_after,
                         reference_type, reference_id)
                    VALUES (?, 'PURCHASE', ?, ?, ?, ?, ?, ?,
                            'PURCHASE_RECEIPT', ?)
                    """,
                    item.request().productId(),
                    item.request().quantity(),
                    item.updatedQuantity(),
                    "Purchase receipt " + receiptNo,
                    item.unitCost(),
                    valueChange,
                    item.averageCost(),
                    receiptId
            );

            jdbcTemplate.update("""
                    UPDATE products
                    SET purchase_price = ?,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """,
                    item.unitCost(),
                    item.request().productId()
            );
        }

        return loadReceipt(receiptId);
    }

    // Add a later supplier payment

    @Transactional
    public PurchaseReceiptResponse addPayment(
            long receiptId,
            PurchasePaymentRequest request
    ) {

        List<BigDecimal> receiptTotals = jdbcTemplate.query("""
                SELECT total_amount
                FROM purchase_receipts
                WHERE id = ?
                FOR UPDATE
                """,
                (rs, rowNum) -> rs.getBigDecimal("total_amount"),
                receiptId
        );

        if (receiptTotals.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "Purchase receipt not found"
            );
        }

        BigDecimal total = receiptTotals.getFirst();

        BigDecimal paid = jdbcTemplate.queryForObject("""
                SELECT COALESCE(SUM(amount), 0)
                FROM purchase_payments
                WHERE receipt_id = ?
                """,
                BigDecimal.class,
                receiptId
        );

        if (request.amount() == null) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Payment amount is required"
            );
        }

        BigDecimal amount = money(request.amount());

        if (amount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Payment amount must be greater than zero"
            );
        }

        BigDecimal outstanding = money(total.subtract(paid));

        if (amount.compareTo(outstanding) > 0) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Payment exceeds outstanding balance: " + outstanding
            );
        }

        String method = normalizePaymentMethod(
                request.paymentMethod()
        );

        String receiptNo = jdbcTemplate.queryForObject("""
                SELECT receipt_no
                FROM purchase_receipts
                WHERE id = ?
                """,
                String.class,
                receiptId
        );

        recordSupplierPayment(
                receiptId,
                receiptNo,
                amount,
                method,
                clean(request.notes())
        );

        return loadReceipt(receiptId);
    }

    // Save supplier payment and record cash movement when method is CASH

    private void recordSupplierPayment(
            long receiptId,
            String receiptNo,
            BigDecimal amount,
            String method,
            String notes
    ) {

        Long paymentId = jdbcTemplate.queryForObject("""
                INSERT INTO purchase_payments
                    (receipt_id, amount, payment_method, payment_notes)
                VALUES (?, ?, ?, ?)
                RETURNING id
                """,
                Long.class,
                receiptId,
                amount,
                method,
                notes
        );

        if (paymentId == null) {
            throw new IllegalStateException(
                    "Could not save supplier payment"
            );
        }

        // Only cash payments affect the physical cash balance

        if ("CASH".equals(method)) {

            jdbcTemplate.update("""
                    INSERT INTO cash_transactions
                        (business_date, transaction_type, amount,
                         description, purchase_payment_id)
                    VALUES (?, 'SUPPLIER_PAYMENT', ?, ?, ?)
                    """,
                    LocalDate.now(SHOP_ZONE),
                    amount,
                    "Supplier payment for " + receiptNo,
                    paymentId
            );
        }
    }

    @Transactional
    public PurchaseReturnResponse returnToSupplier(
            long receiptId,
            PurchaseReturnRequest request
    ) {

        ensureUniqueReturnItems(request.items());

        List<ReturnCandidate> candidates = new ArrayList<>();

        Set<Long> productIds = new TreeSet<>();

        for (PurchaseReturnItemRequest item : request.items()) {

            List<ReturnCandidate> rows = jdbcTemplate.query("""
                    SELECT pri.id AS receipt_item_id,
                           pri.product_id,
                           pri.quantity AS purchased_quantity,
                           pri.unit_cost,
                           p.name AS product_name,
                           p.sku,
                           i.quantity_on_hand,
                           i.average_unit_cost
                    FROM purchase_receipt_items pri
                    JOIN purchase_receipts pr ON pr.id = pri.receipt_id
                    JOIN products p ON p.id = pri.product_id
                    JOIN inventory i ON i.product_id = p.id
                    WHERE pr.id = ? AND pri.id = ?
                    """,
                    (rs, rowNum) -> new ReturnCandidate(
                            rs.getLong("receipt_item_id"),
                            rs.getLong("product_id"),
                            rs.getInt("purchased_quantity"),
                            rs.getBigDecimal("unit_cost"),
                            rs.getString("product_name"),
                            rs.getString("sku"),
                            rs.getInt("quantity_on_hand"),
                            rs.getBigDecimal("average_unit_cost")
                    ),
                    receiptId,
                    item.receiptItemId()
            );

            if (rows.isEmpty()) {
                throw new ResponseStatusException(
                        HttpStatus.NOT_FOUND,
                        "Purchase receipt item not found"
                );
            }

            candidates.add(rows.getFirst());

            productIds.add(rows.getFirst().productId());
        }

        Map<Long, LockedInventory> locked = new HashMap<>();

        for (Long productId : productIds) {
            locked.put(productId, lockInventory(productId));
        }

        List<PreparedReturnItem> prepared = new ArrayList<>();

        for (int index = 0; index < request.items().size(); index++) {

            PurchaseReturnItemRequest requestItem =
                    request.items().get(index);

            ReturnCandidate candidate = candidates.get(index);

            int alreadyReturned = jdbcTemplate.queryForObject("""
                    SELECT COALESCE(SUM(quantity), 0)
                    FROM purchase_return_items
                    WHERE receipt_item_id = ?
                    """,
                    Integer.class,
                    requestItem.receiptItemId()
            );

            if (requestItem.quantity()
                    > candidate.purchasedQuantity() - alreadyReturned) {

                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "Return quantity exceeds the remaining purchased quantity for "
                                + candidate.productName()
                );
            }

            LockedInventory current = locked.get(candidate.productId());

            if (requestItem.quantity() > current.quantityOnHand()) {
                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "Insufficient stock to return "
                                + candidate.productName()
                                + " to the supplier"
                );
            }

            BigDecimal returnUnitCost = candidate.unitCost();

            BigDecimal inventoryUnitCost = current.averageUnitCost();

            BigDecimal returnTotal = money(
                    returnUnitCost.multiply(
                            BigDecimal.valueOf(requestItem.quantity())
                    )
            );

            prepared.add(new PreparedReturnItem(
                    requestItem,
                    candidate,
                    current,
                    returnUnitCost,
                    inventoryUnitCost,
                    returnTotal
            ));
        }

        BigDecimal total = prepared.stream()
                .map(PreparedReturnItem::returnTotal)
                .reduce(BigDecimal.ZERO.setScale(2), BigDecimal::add);

        Long returnSequence = jdbcTemplate.queryForObject(
                "SELECT nextval('purchase_return_number_seq')",
                Long.class
        );

        if (returnSequence == null) {
            throw new IllegalStateException(
                    "Could not allocate purchase return number"
            );
        }

        String returnNo = "PRET-" +
                LocalDate.now(SHOP_ZONE)
                        .format(DateTimeFormatter.BASIC_ISO_DATE)
                + "-" + String.format("%06d", returnSequence);

        Long returnId = jdbcTemplate.queryForObject("""
                INSERT INTO purchase_returns
                    (return_no, receipt_id, total_amount, notes)
                VALUES (?, ?, ?, ?)
                RETURNING id
                """,
                Long.class,
                returnNo,
                receiptId,
                total,
                clean(request.notes())
        );

        if (returnId == null) {
            throw new IllegalStateException(
                    "Could not save purchase return"
            );
        }

        for (PreparedReturnItem item : prepared) {

            LockedInventory current = item.inventory();

            int updatedQuantity = current.quantityOnHand()
                    - item.request().quantity();

            BigDecimal inventoryValueChange = money(
                    item.inventoryUnitCost()
                            .multiply(
                                    BigDecimal.valueOf(item.request().quantity())
                            )
                            .negate()
            );

            jdbcTemplate.update("""
                    INSERT INTO purchase_return_items
                        (return_id, receipt_item_id, product_id,
                         quantity, unit_cost, inventory_unit_cost, line_total)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    returnId,
                    item.request().receiptItemId(),
                    item.candidate().productId(),
                    item.request().quantity(),
                    item.returnUnitCost(),
                    item.inventoryUnitCost(),
                    item.returnTotal()
            );

            jdbcTemplate.update("""
                    UPDATE inventory
                    SET quantity_on_hand = ?,
                        updated_at = CURRENT_TIMESTAMP,
                        version = version + 1
                    WHERE product_id = ?
                    """,
                    updatedQuantity,
                    item.candidate().productId()
            );

            jdbcTemplate.update("""
                    INSERT INTO stock_movements
                        (product_id, movement_type, quantity_change,
                         quantity_after, reason, unit_cost,
                         inventory_value_change, average_cost_after,
                         reference_type, reference_id)
                    VALUES (?, 'PURCHASE_RETURN', ?, ?, ?, ?, ?, ?,
                            'PURCHASE_RETURN', ?)
                    """,
                    item.candidate().productId(),
                    -item.request().quantity(),
                    updatedQuantity,
                    "Purchase return " + returnNo,
                    item.inventoryUnitCost(),
                    inventoryValueChange,
                    item.inventoryUnitCost(),
                    returnId
            );
        }

        return jdbcTemplate.queryForObject("""
                SELECT id, return_no, receipt_id, total_amount, created_at
                FROM purchase_returns
                WHERE id = ?
                """,
                (rs, rowNum) -> new PurchaseReturnResponse(
                        rs.getLong("id"),
                        rs.getString("return_no"),
                        rs.getLong("receipt_id"),
                        rs.getBigDecimal("total_amount"),
                        rs.getObject("created_at", OffsetDateTime.class)
                ),
                returnId
        );
    }

    private PurchaseReceiptResponse loadReceipt(long receiptId) {

        ReceiptSummary summary = jdbcTemplate.queryForObject("""
                SELECT pr.id, pr.receipt_no,
                       s.name AS supplier_name,
                       pr.total_amount, pr.notes, pr.created_at
                FROM purchase_receipts pr
                JOIN suppliers s ON s.id = pr.supplier_id
                WHERE pr.id = ?
                """,
                (rs, rowNum) -> new ReceiptSummary(
                        rs.getLong("id"),
                        rs.getString("receipt_no"),
                        rs.getString("supplier_name"),
                        rs.getBigDecimal("total_amount"),
                        rs.getString("notes"),
                        rs.getObject("created_at", OffsetDateTime.class)
                ),
                receiptId
        );

        List<PurchaseReceiptItemResponse> items = jdbcTemplate.query("""
                SELECT pri.id, pri.product_id, pri.sku, pri.product_name,
                       pri.quantity, pri.unit_cost, pri.line_total,
                       COALESCE(SUM(prti.quantity), 0) AS returned_quantity
                FROM purchase_receipt_items pri
                LEFT JOIN purchase_return_items prti
                    ON prti.receipt_item_id = pri.id
                WHERE pri.receipt_id = ?
                GROUP BY pri.id
                ORDER BY pri.id
                """,
                (rs, rowNum) -> new PurchaseReceiptItemResponse(
                        rs.getLong("id"),
                        rs.getLong("product_id"),
                        rs.getString("sku"),
                        rs.getString("product_name"),
                        rs.getInt("quantity"),
                        rs.getInt("returned_quantity"),
                        rs.getBigDecimal("unit_cost"),
                        rs.getBigDecimal("line_total")
                ),
                receiptId
        );

        List<PurchasePaymentResponse> payments = jdbcTemplate.query("""
                SELECT id, amount, payment_method, payment_notes, paid_at
                FROM purchase_payments
                WHERE receipt_id = ?
                ORDER BY paid_at, id
                """,
                (rs, rowNum) -> new PurchasePaymentResponse(
                        rs.getLong("id"),
                        rs.getBigDecimal("amount"),
                        rs.getString("payment_method"),
                        rs.getString("payment_notes"),
                        rs.getObject("paid_at", OffsetDateTime.class)
                ),
                receiptId
        );

        BigDecimal paidAmount = payments.stream()
                .map(PurchasePaymentResponse::amount)
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        paidAmount = money(paidAmount);

        BigDecimal outstandingAmount = money(
                summary.totalAmount().subtract(paidAmount)
        );

        String paymentStatus;

        if (paidAmount.compareTo(BigDecimal.ZERO) == 0) {
            paymentStatus = "UNPAID";
        } else if (outstandingAmount.compareTo(BigDecimal.ZERO) == 0) {
            paymentStatus = "PAID";
        } else {
            paymentStatus = "PARTIALLY_PAID";
        }

        return new PurchaseReceiptResponse(
                summary.id(),
                summary.receiptNo(),
                summary.supplierName(),
                summary.totalAmount(),
                summary.notes(),
                summary.createdAt(),
                items,
                paidAmount,
                outstandingAmount,
                paymentStatus,
                payments
        );
    }

    private String normalizePaymentMethod(String value) {

        String method = value == null
                ? ""
                : value.trim().toUpperCase();

        if (!Set.of("CASH", "CARD", "BANK_TRANSFER").contains(method)) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Payment method must be CASH, CARD or BANK_TRANSFER"
            );
        }

        return method;
    }

    private LockedInventory lockInventory(long productId) {

        List<LockedInventory> rows = jdbcTemplate.query("""
                SELECT p.id, p.name, p.sku, p.active,
                       p.purchase_price, i.quantity_on_hand,
                       i.average_unit_cost
                FROM products p
                JOIN inventory i ON i.product_id = p.id
                WHERE p.id = ?
                FOR UPDATE OF p, i
                """,
                (rs, rowNum) -> new LockedInventory(
                        rs.getLong("id"),
                        rs.getString("name"),
                        rs.getString("sku"),
                        rs.getBoolean("active"),
                        rs.getBigDecimal("purchase_price"),
                        rs.getInt("quantity_on_hand"),
                        rs.getBigDecimal("average_unit_cost")
                ),
                productId
        );

        if (rows.isEmpty() || !rows.getFirst().active()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Active product inventory not found"
            );
        }

        return rows.getFirst();
    }

    private void ensureUniqueProducts(
            List<PurchaseReceiptItemRequest> items
    ) {

        if (items.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "At least one purchase item is required"
            );
        }

        Set<Long> ids = new HashSet<>();

        for (PurchaseReceiptItemRequest item : items) {

            if (!ids.add(item.productId())) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "A product may appear only once per receipt"
                );
            }
        }
    }

    private void ensureUniqueReturnItems(
            List<PurchaseReturnItemRequest> items
    ) {

        if (items.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "At least one purchase return item is required"
            );
        }

        Set<Long> ids = new HashSet<>();

        for (PurchaseReturnItemRequest item : items) {

            if (!ids.add(item.receiptItemId())) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "A receipt item may appear only once per return"
                );
            }
        }
    }

    private BigDecimal money(BigDecimal value) {
        return value.setScale(2, RoundingMode.HALF_UP);
    }

    private BigDecimal money6(BigDecimal value) {
        return value.setScale(6, RoundingMode.HALF_UP);
    }

    private String cleanRequired(String value, String field) {

        if (value == null || value.isBlank()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    field + " is required"
            );
        }

        return value.trim();
    }

    private String clean(String value) {
        return value == null || value.isBlank()
                ? null
                : value.trim();
    }

    private record LockedInventory(
            Long productId,
            String productName,
            String sku,
            boolean active,
            BigDecimal purchasePrice,
            int quantityOnHand,
            BigDecimal averageUnitCost
    ) {
    }

    private record PreparedReceiptItem(
            PurchaseReceiptItemRequest request,
            LockedInventory inventory,
            BigDecimal unitCost,
            BigDecimal lineTotal,
            int updatedQuantity,
            BigDecimal averageCost
    ) {
    }

    private record ReturnCandidate(
            Long receiptItemId,
            Long productId,
            int purchasedQuantity,
            BigDecimal unitCost,
            String productName,
            String sku,
            int quantityOnHand,
            BigDecimal averageUnitCost
    ) {
    }

    private record PreparedReturnItem(
            PurchaseReturnItemRequest request,
            ReturnCandidate candidate,
            LockedInventory inventory,
            BigDecimal returnUnitCost,
            BigDecimal inventoryUnitCost,
            BigDecimal returnTotal
    ) {
    }

    private record ReceiptSummary(
            Long id,
            String receiptNo,
            String supplierName,
            BigDecimal totalAmount,
            String notes,
            OffsetDateTime createdAt
    ) {
    }
}
