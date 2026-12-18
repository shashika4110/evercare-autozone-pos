package com.autospare;

import com.autospare.dto.catalog.ProductRequest;
import com.autospare.dto.catalog.ProductResponse;
import com.autospare.dto.inventory.BarcodeStockReceiveRequest;
import com.autospare.dto.inventory.InventoryItemResponse;
import com.autospare.dto.inventory.StockReceivingHistoryResponse;
import com.autospare.dto.sales.CheckoutRequest;
import com.autospare.dto.sales.SaleItemRequest;
import com.autospare.dto.sales.SalePaymentRequest;
import com.autospare.service.InventoryService;
import com.autospare.service.ProductService;
import com.autospare.service.SalesService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

@SpringBootTest
@Transactional
class BarcodeStockReceivingTest {
    @Autowired
    private ProductService productService;

    @Autowired
    private InventoryService inventoryService;

    @Autowired
    private SalesService salesService;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void receivesStockByBarcodeRecordsHistoryAndPreservesSalesDeduction() {
        long categoryId = createCategory();
        String barcode = productService.generateBarcode();
        ProductResponse created = productService.create(new ProductRequest(
                "SKU-RCV-" + UUID.randomUUID(),
                barcode,
                "Hydraulic Oil Filter",
                categoryId,
                null,
                "PN-100",
                null,
                new BigDecimal("500.00"),
                new BigDecimal("850.00"),
                new BigDecimal("700.00"),
                5,
                "piece",
                20
        ));

        // 1. Scan existing product barcode
        ProductResponse scanned = productService.findByBarcode(barcode);
        assertEquals(created.id(), scanned.id());
        assertEquals(20, scanned.currentStock());

        // 2. Add stock (20 + 50 = 70)
        String requestId = UUID.randomUUID().toString();
        StockReceivingHistoryResponse receipt = inventoryService.receiveByBarcode(
                new BarcodeStockReceiveRequest(
                        barcode,
                        50,
                        new BigDecimal("540.00"),
                        "Lanka Auto Traders",
                        "GRN-2026-001",
                        requestId
                ),
                "owner"
        );

        assertEquals(created.id(), receipt.productId());
        assertEquals(barcode, receipt.barcode());
        assertEquals(50, receipt.quantityReceived());
        assertEquals(20, receipt.previousStock());
        assertEquals(70, receipt.newStock());
        assertEquals(new BigDecimal("540.00"), receipt.purchasePrice());
        assertEquals("Lanka Auto Traders", receipt.supplier());
        assertEquals("GRN-2026-001", receipt.referenceNumber());
        assertNotNull(receipt.createdAt());
        assertNotNull(receipt.performedBy());

        // 3. Verify updated stock quantity in inventory
        List<InventoryItemResponse> items = inventoryService.list(barcode, false);
        assertEquals(1, items.size());
        assertEquals(70, items.getFirst().quantityOnHand());

        // 4. Verify stock history (both filtered and unfiltered)
        List<StockReceivingHistoryResponse> history = inventoryService.listReceivingHistory(barcode, created.id());
        assertEquals(1, history.size());
        assertEquals(70, history.getFirst().newStock());
        assertEquals("GRN-2026-001", history.getFirst().referenceNumber());
        List<StockReceivingHistoryResponse> unfilteredHistory = inventoryService.listReceivingHistory(null, null);
        assertEquals(created.id(), unfilteredHistory.getFirst().productId());

        // 8. Confirm duplicate product was not created
        Integer productCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM products WHERE lower(barcode) = lower(?)",
                Integer.class,
                barcode
        );
        assertEquals(1, productCount);

        // 6. Prevent duplicate clientRequestId and duplicate referenceNumber
        ResponseStatusException dupClient = assertThrows(ResponseStatusException.class, () ->
                inventoryService.receiveByBarcode(
                        new BarcodeStockReceiveRequest(
                                barcode, 5, new BigDecimal("540.00"), "Lanka Auto Traders", null, requestId
                        ),
                        "owner"
                ));
        assertEquals(HttpStatus.CONFLICT, dupClient.getStatusCode());

        ResponseStatusException dupRef = assertThrows(ResponseStatusException.class, () ->
                inventoryService.receiveByBarcode(
                        new BarcodeStockReceiveRequest(
                                barcode, 5, new BigDecimal("540.00"), "Lanka Auto Traders", "GRN-2026-001", UUID.randomUUID().toString()
                        ),
                        "owner"
                ));
        assertEquals(HttpStatus.CONFLICT, dupRef.getStatusCode());

        // 7. Confirm sales still deduct stock correctly (70 - 3 = 67)
        salesService.checkout(new CheckoutRequest(
                null,
                "Walk-in customer",
                "RETAIL",
                BigDecimal.ZERO,
                List.of(new SaleItemRequest(created.id(), 3)),
                List.of(new SalePaymentRequest("CASH", new BigDecimal("2550.00")))
        ));
        assertEquals(67, inventoryService.list(barcode, false).getFirst().quantityOnHand());
    }

    @Test
    void rejectsUnknownBarcodeAndInvalidReceivingValues() {
        long categoryId = createCategory();
        String barcode = productService.generateBarcode();
        productService.create(new ProductRequest(
                "SKU-INV-" + UUID.randomUUID(),
                barcode,
                "Air Filter",
                categoryId,
                null,
                null,
                null,
                new BigDecimal("300.00"),
                new BigDecimal("450.00"),
                new BigDecimal("380.00"),
                2,
                "piece",
                10
        ));

        // 5. Unknown barcode returns 404
        ResponseStatusException unknown = assertThrows(ResponseStatusException.class, () ->
                inventoryService.receiveByBarcode(
                        new BarcodeStockReceiveRequest(
                                "0000000000000", 5, new BigDecimal("300.00"), null, null, UUID.randomUUID().toString()
                        ),
                        "owner"
                ));
        assertEquals(HttpStatus.NOT_FOUND, unknown.getStatusCode());

        // 6. Invalid quantity & negative purchase price rejected
        ResponseStatusException zeroQty = assertThrows(ResponseStatusException.class, () ->
                inventoryService.receiveByBarcode(
                        new BarcodeStockReceiveRequest(
                                barcode, 0, new BigDecimal("300.00"), null, null, UUID.randomUUID().toString()
                        ),
                        "owner"
                ));
        assertEquals(HttpStatus.BAD_REQUEST, zeroQty.getStatusCode());

        ResponseStatusException negativePrice = assertThrows(ResponseStatusException.class, () ->
                inventoryService.receiveByBarcode(
                        new BarcodeStockReceiveRequest(
                                barcode, 5, new BigDecimal("-1.00"), null, null, UUID.randomUUID().toString()
                        ),
                        "owner"
                ));
        assertEquals(HttpStatus.BAD_REQUEST, negativePrice.getStatusCode());
    }

    private long createCategory() {
        return jdbcTemplate.queryForObject(
                "INSERT INTO categories (name) VALUES (?) RETURNING id",
                Long.class,
                "Receiving test " + UUID.randomUUID()
        );
    }
}
