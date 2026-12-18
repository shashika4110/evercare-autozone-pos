package com.autospare.service;

import com.autospare.dto.inventory.BarcodeStockReceiveRequest;
import com.autospare.dto.inventory.InventoryItemResponse;
import com.autospare.dto.inventory.StockAdjustmentRequest;
import com.autospare.dto.inventory.StockReceivingHistoryResponse;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;

@Service
public class InventoryService {
    private static final RowMapper<InventoryItemResponse> ITEM_MAPPER = (rs, rowNum) -> {
        int stock = rs.getInt("quantity_on_hand");
        int minimum = rs.getInt("minimum_stock");
        return new InventoryItemResponse(
                rs.getLong("product_id"),
                rs.getString("sku"),
                rs.getString("barcode"),
                rs.getString("name"),
                rs.getString("category_name"),
                stock,
                minimum,
                rs.getString("unit"),
                stock <= minimum,
                rs.getBigDecimal("average_unit_cost"),
                rs.getBigDecimal("inventory_value")
        );
    };

    private final JdbcTemplate jdbcTemplate;

    public InventoryService(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Transactional(readOnly = true)
    public List<InventoryItemResponse> list(String search, boolean lowStockOnly) {
        String normalized = search == null ? "" : search.trim();
        return jdbcTemplate.query("""
                SELECT p.id AS product_id, p.sku, p.barcode, p.name, c.name AS category_name,
                       i.quantity_on_hand, p.minimum_stock, p.unit, i.average_unit_cost,
                       i.average_unit_cost * i.quantity_on_hand AS inventory_value
                FROM products p
                JOIN categories c ON c.id = p.category_id
                JOIN inventory i ON i.product_id = p.id
                WHERE p.active = TRUE
                  AND (? = '' OR lower(p.name) LIKE lower('%' || ? || '%')
                       OR lower(p.sku) LIKE lower('%' || ? || '%')
                       OR lower(COALESCE(p.barcode, '')) LIKE lower('%' || ? || '%'))
                  AND (? = FALSE OR i.quantity_on_hand <= p.minimum_stock)
                ORDER BY p.name
                """, ITEM_MAPPER, normalized, normalized, normalized, normalized, lowStockOnly);
    }

    @Transactional
    public InventoryItemResponse adjust(long productId, StockAdjustmentRequest request) {
        int change = request.quantityChange();
        if (change == 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Stock adjustment cannot be zero");
        }

        List<LockedInventory> rows = jdbcTemplate.query("""
                SELECT p.id, p.active, i.quantity_on_hand, i.average_unit_cost, p.purchase_price
                FROM products p
                JOIN inventory i ON i.product_id = p.id
                WHERE p.id = ?
                FOR UPDATE OF p, i
                """,
                (rs, rowNum) -> new LockedInventory(
                        rs.getBoolean("active"),
                        rs.getInt("quantity_on_hand"),
                        rs.getBigDecimal("average_unit_cost"),
                        rs.getBigDecimal("purchase_price")
                ),
                productId);
        if (rows.isEmpty() || !rows.getFirst().active()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Active product inventory not found");
        }
        int updatedQuantity = Math.addExact(rows.getFirst().quantityOnHand(), change);
        if (updatedQuantity < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Stock cannot become negative");
        }
        BigDecimal unitCost = rows.getFirst().averageUnitCost().signum() == 0
                ? rows.getFirst().purchasePrice()
                : rows.getFirst().averageUnitCost();
        BigDecimal averageCostAfter = rows.getFirst().averageUnitCost();
        if (change > 0) {
            BigDecimal oldValue = averageCostAfter.multiply(BigDecimal.valueOf(rows.getFirst().quantityOnHand()));
            BigDecimal addedValue = unitCost.multiply(BigDecimal.valueOf(change));
            averageCostAfter = rows.getFirst().quantityOnHand() == 0
                    ? unitCost
                    : oldValue.add(addedValue)
                        .divide(BigDecimal.valueOf(updatedQuantity), 6, RoundingMode.HALF_UP);
        }
        BigDecimal inventoryValueChange = unitCost
                .multiply(BigDecimal.valueOf(change))
                .setScale(2, RoundingMode.HALF_UP);

        jdbcTemplate.update("""
                UPDATE inventory
                SET quantity_on_hand = ?, average_unit_cost = ?,
                    updated_at = CURRENT_TIMESTAMP, version = version + 1
                WHERE product_id = ?
                """, updatedQuantity, averageCostAfter, productId);
        jdbcTemplate.update("""
                INSERT INTO stock_movements
                    (product_id, movement_type, quantity_change, quantity_after, reason,
                     unit_cost, inventory_value_change, average_cost_after, reference_type)
                VALUES (?, 'ADJUSTMENT', ?, ?, ?, ?, ?, ?, 'ADJUSTMENT')
                """, productId, change, updatedQuantity, clean(request.reason()),
                unitCost, inventoryValueChange, averageCostAfter);

        return jdbcTemplate.query("""
                SELECT p.id AS product_id, p.sku, p.barcode, p.name, c.name AS category_name,
                       i.quantity_on_hand, p.minimum_stock, p.unit, i.average_unit_cost,
                       i.average_unit_cost * i.quantity_on_hand AS inventory_value
                FROM products p
                JOIN categories c ON c.id = p.category_id
                JOIN inventory i ON i.product_id = p.id
                WHERE p.id = ?
                """, ITEM_MAPPER, productId).getFirst();
    }

    @Transactional
    public StockReceivingHistoryResponse receiveByBarcode(
            BarcodeStockReceiveRequest request,
            String actorUsername
    ) {
        String barcode = trimToNull(request.barcode());
        if (barcode == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Barcode is required");
        }
        int quantity = request.quantity() == null ? 0 : request.quantity();
        if (quantity <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Quantity must be greater than zero");
        }
        if (request.purchasePrice() == null || request.purchasePrice().signum() < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Purchase price cannot be negative");
        }
        String supplier = trimToNull(request.supplier());
        String referenceNumber = trimToNull(request.referenceNumber());
        String clientRequestId = trimToNull(request.clientRequestId());

        if (clientRequestId != null) {
            Boolean exists = jdbcTemplate.queryForObject(
                    "SELECT EXISTS (SELECT 1 FROM stock_movements WHERE client_request_id = ?)",
                    Boolean.class,
                    clientRequestId
            );
            if (Boolean.TRUE.equals(exists)) {
                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "This stock receiving transaction has already been recorded"
                );
            }
        }

        List<LockedReceivingProduct> rows = jdbcTemplate.query("""
                SELECT p.id, p.sku, p.barcode, p.name, b.name AS brand_name, p.unit, p.active,
                       i.quantity_on_hand, i.average_unit_cost
                FROM products p
                JOIN inventory i ON i.product_id = p.id
                LEFT JOIN brands b ON b.id = p.brand_id
                WHERE p.barcode IS NOT NULL AND lower(p.barcode) = lower(?)
                FOR UPDATE OF p, i
                """,
                (rs, rowNum) -> new LockedReceivingProduct(
                        rs.getLong("id"),
                        rs.getString("sku"),
                        rs.getString("barcode"),
                        rs.getString("name"),
                        rs.getString("brand_name"),
                        rs.getString("unit"),
                        rs.getBoolean("active"),
                        rs.getInt("quantity_on_hand"),
                        rs.getBigDecimal("average_unit_cost")
                ),
                barcode
        );
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown barcode");
        }
        LockedReceivingProduct product = rows.getFirst();
        if (!product.active()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Inactive products cannot receive stock");
        }

        if (referenceNumber != null) {
            Boolean duplicateRef = jdbcTemplate.queryForObject("""
                    SELECT EXISTS (
                        SELECT 1
                        FROM stock_movements
                        WHERE product_id = ?
                          AND movement_type = 'STOCK_RECEIVING'
                          AND reference_number IS NOT NULL
                          AND lower(reference_number) = lower(?)
                    )
                    """, Boolean.class, product.id(), referenceNumber);
            if (Boolean.TRUE.equals(duplicateRef)) {
                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "Stock receiving with reference number '" + referenceNumber + "' has already been recorded for this product"
                );
            }
        }

        int previousStock = product.quantityOnHand();
        int newStock = Math.addExact(previousStock, quantity);
        BigDecimal unitCost = request.purchasePrice().setScale(6, RoundingMode.HALF_UP);
        BigDecimal purchasePrice2 = request.purchasePrice().setScale(2, RoundingMode.HALF_UP);
        BigDecimal oldValue = product.averageUnitCost().multiply(BigDecimal.valueOf(previousStock));
        BigDecimal addedValue = unitCost.multiply(BigDecimal.valueOf(quantity));
        BigDecimal averageCostAfter = oldValue.add(addedValue)
                .divide(BigDecimal.valueOf(newStock), 6, RoundingMode.HALF_UP);
        BigDecimal inventoryValueChange = averageCostAfter
                .multiply(BigDecimal.valueOf(newStock))
                .subtract(oldValue)
                .setScale(2, RoundingMode.HALF_UP);

        if (supplier != null) {
            jdbcTemplate.update(
                    "INSERT INTO suppliers (name) VALUES (?) ON CONFLICT DO NOTHING",
                    supplier
            );
        }

        jdbcTemplate.update("""
                UPDATE inventory
                SET quantity_on_hand = ?, average_unit_cost = ?,
                    updated_at = CURRENT_TIMESTAMP, version = version + 1
                WHERE product_id = ?
                """, newStock, averageCostAfter, product.id());

        jdbcTemplate.update("""
                UPDATE products
                SET purchase_price = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """, purchasePrice2, product.id());

        String performedBy = resolveActorName(actorUsername);
        String reason = buildReceivingReason(supplier, referenceNumber);

        InsertedMovement inserted;
        try {
            inserted = jdbcTemplate.queryForObject("""
                    INSERT INTO stock_movements
                        (product_id, movement_type, quantity_change, quantity_after, reason,
                         unit_cost, inventory_value_change, average_cost_after, reference_type,
                         barcode, previous_quantity, supplier_name, reference_number,
                         performed_by, client_request_id)
                    VALUES (?, 'STOCK_RECEIVING', ?, ?, ?, ?, ?, ?, 'BARCODE_RECEIVING', ?, ?, ?, ?, ?, ?)
                    RETURNING id, created_at
                    """,
                    (rs, rowNum) -> new InsertedMovement(
                            rs.getLong("id"),
                            rs.getObject("created_at", OffsetDateTime.class)
                    ),
                    product.id(), quantity, newStock, reason,
                    unitCost, inventoryValueChange, averageCostAfter,
                    product.barcode(), previousStock, supplier, referenceNumber,
                    performedBy, clientRequestId
            );
        } catch (DataIntegrityViolationException exception) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Duplicate stock receiving transaction",
                    exception
            );
        }
        if (inserted == null) {
            throw new IllegalStateException("Could not record stock receiving transaction");
        }

        return new StockReceivingHistoryResponse(
                inserted.id(),
                product.id(),
                product.name(),
                product.sku(),
                product.brandName(),
                product.barcode(),
                quantity,
                previousStock,
                newStock,
                product.unit(),
                purchasePrice2,
                supplier,
                referenceNumber,
                inserted.createdAt(),
                performedBy
        );
    }

    @Transactional(readOnly = true)
    public List<StockReceivingHistoryResponse> listReceivingHistory(String search, Long productId) {
        String normalized = search == null ? "" : search.trim();
        StringBuilder sql = new StringBuilder("""
                SELECT sm.id, sm.product_id, p.name AS product_name, p.sku, b.name AS brand_name,
                       COALESCE(sm.barcode, p.barcode) AS barcode,
                       sm.quantity_change AS quantity_received,
                       COALESCE(sm.previous_quantity, sm.quantity_after - sm.quantity_change) AS previous_stock,
                       sm.quantity_after AS new_stock,
                       p.unit,
                       COALESCE(sm.unit_cost, p.purchase_price) AS purchase_price,
                       sm.supplier_name,
                       sm.reference_number,
                       sm.created_at,
                       COALESCE(sm.performed_by, 'System') AS performed_by
                FROM stock_movements sm
                JOIN products p ON p.id = sm.product_id
                LEFT JOIN brands b ON b.id = p.brand_id
                WHERE sm.movement_type = 'STOCK_RECEIVING'
                """);
        List<Object> params = new ArrayList<>();
        if (productId != null) {
            sql.append(" AND sm.product_id = ? ");
            params.add(productId);
        }
        if (!normalized.isEmpty()) {
            sql.append("""
                      AND (lower(p.name) LIKE lower('%' || ? || '%')
                           OR lower(p.sku) LIKE lower('%' || ? || '%')
                           OR lower(COALESCE(sm.barcode, p.barcode, '')) LIKE lower('%' || ? || '%')
                           OR lower(COALESCE(sm.supplier_name, '')) LIKE lower('%' || ? || '%')
                           OR lower(COALESCE(sm.reference_number, '')) LIKE lower('%' || ? || '%'))
                    """);
            for (int i = 0; i < 5; i++) {
                params.add(normalized);
            }
        }
        sql.append(" ORDER BY sm.created_at DESC, sm.id DESC LIMIT 200 ");

        return jdbcTemplate.query(
                sql.toString(),
                (rs, rowNum) -> new StockReceivingHistoryResponse(
                        rs.getLong("id"),
                        rs.getLong("product_id"),
                        rs.getString("product_name"),
                        rs.getString("sku"),
                        rs.getString("brand_name"),
                        rs.getString("barcode"),
                        rs.getInt("quantity_received"),
                        rs.getInt("previous_stock"),
                        rs.getInt("new_stock"),
                        rs.getString("unit"),
                        rs.getBigDecimal("purchase_price").setScale(2, RoundingMode.HALF_UP),
                        rs.getString("supplier_name"),
                        rs.getString("reference_number"),
                        rs.getObject("created_at", OffsetDateTime.class),
                        rs.getString("performed_by")
                ),
                params.toArray()
        );
    }

    @Transactional(readOnly = true)
    public List<String> listSupplierNames() {
        return jdbcTemplate.queryForList(
                "SELECT name FROM suppliers WHERE active = TRUE ORDER BY lower(name)",
                String.class
        );
    }

    private String resolveActorName(String username) {
        String cleanUser = trimToNull(username);
        if (cleanUser == null) {
            return "System";
        }
        List<String> names = jdbcTemplate.queryForList(
                "SELECT display_name FROM users WHERE lower(username) = lower(?)",
                String.class,
                cleanUser
        );
        return names.isEmpty() || names.getFirst() == null || names.getFirst().isBlank()
                ? cleanUser
                : names.getFirst().trim();
    }

    private String buildReceivingReason(String supplier, String referenceNumber) {
        StringBuilder builder = new StringBuilder("Barcode stock receiving");
        if (supplier != null) {
            builder.append(" from ").append(supplier);
        }
        if (referenceNumber != null) {
            builder.append(" (Ref: ").append(referenceNumber).append(')');
        }
        String text = builder.toString();
        return text.length() > 300 ? text.substring(0, 300) : text;
    }

    private String trimToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private String clean(String value) {
        return value == null || value.isBlank() ? "Manual stock adjustment" : value.trim();
    }

    private record LockedInventory(
            boolean active, int quantityOnHand, BigDecimal averageUnitCost, BigDecimal purchasePrice
    ) {
    }

    private record LockedReceivingProduct(
            Long id, String sku, String barcode, String name, String brandName, String unit,
            boolean active, int quantityOnHand, BigDecimal averageUnitCost
    ) {
    }

    private record InsertedMovement(Long id, OffsetDateTime createdAt) {
    }
}
