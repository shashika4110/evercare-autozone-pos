package com.autospare;

import com.autospare.dto.catalog.ProductRequest;
import com.autospare.dto.catalog.ProductResponse;
import com.autospare.dto.inventory.InventoryItemResponse;
import com.autospare.dto.sales.CheckoutRequest;
import com.autospare.dto.sales.SaleItemRequest;
import com.autospare.dto.sales.SalePaymentRequest;
import com.autospare.dto.sales.SaleResponse;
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
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest
@Transactional
class ProductBarcodeServiceTest {
    @Autowired
    private ProductService productService;

    @Autowired
    private InventoryService inventoryService;

    @Autowired
    private SalesService salesService;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void rejectsDuplicateBarcodeOnDifferentProducts() {
        long categoryId = createCategory();
        productService.create(product("SKU-A", "1234567890128", categoryId, 4));

        ResponseStatusException exception = assertThrows(ResponseStatusException.class, () ->
                productService.create(product("SKU-B", "1234567890128", categoryId, 2)));

        assertEquals(HttpStatus.CONFLICT, exception.getStatusCode());
        assertTrue(exception.getReason().toLowerCase().contains("barcode"));
    }

    @Test
    void looksUpProductByBarcodeIgnoringCase() {
        long categoryId = createCategory();
        ProductResponse created = productService.create(product("SKU-LOOKUP", "ea-code-128", categoryId, 3));

        ProductResponse found = productService.findByBarcode("EA-CODE-128");

        assertEquals(created.id(), found.id());
        assertEquals("ea-code-128", found.barcode());
    }

    @Test
    void unknownBarcodeReturnsNotFound() {
        ResponseStatusException exception = assertThrows(ResponseStatusException.class, () ->
                productService.findByBarcode("0000000000000"));
        assertEquals(HttpStatus.NOT_FOUND, exception.getStatusCode());
    }

    @Test
    void generatesUniqueValidEan13() {
        String first = productService.generateBarcode();
        String second = productService.generateBarcode();

        assertEquals(13, first.length());
        assertEquals(13, second.length());
        assertTrue(first.chars().allMatch(Character::isDigit));
        assertTrue(first.startsWith("200"));
        assertEquals(expectedEan13CheckDigit(first.substring(0, 12)), first.substring(12));
        assertEquals(expectedEan13CheckDigit(second.substring(0, 12)), second.substring(12));
        assertNotEquals(first, second);
    }

    @Test
    void allowsProductsWithoutBarcodes() {
        long categoryId = createCategory();
        ProductResponse first = productService.create(product("SKU-NONE-1", "  ", categoryId, 1));
        ProductResponse second = productService.create(product("SKU-NONE-2", null, categoryId, 1));

        assertNull(first.barcode());
        assertNull(second.barcode());
    }

    @Test
    void updatesBarcodeAndRejectsDuplicateAcrossProducts() {
        long categoryId = createCategory();
        ProductResponse first = productService.create(product("SKU-U1", "4901234567893", categoryId, 5));
        ProductResponse second = productService.create(product("SKU-U2", null, categoryId, 5));

        ProductResponse keptSame = productService.update(first.id(), productWithSku(first.sku(), "4901234567893", categoryId, 5));
        assertEquals("4901234567893", keptSame.barcode());

        ProductResponse updatedSecond = productService.update(second.id(), productWithSku(second.sku(), "UPC-012345678905", categoryId, 5));
        assertEquals("UPC-012345678905", updatedSecond.barcode());

        ResponseStatusException conflict = assertThrows(ResponseStatusException.class, () ->
                productService.update(second.id(), productWithSku(second.sku(), "4901234567893", categoryId, 5)));
        assertEquals(HttpStatus.CONFLICT, conflict.getStatusCode());
    }

    @Test
    void searchesCatalogAndInventoryByBarcodeWithFilters() {
        long categoryA = createCategory();
        long categoryB = createCategory();
        ProductResponse target = productService.create(product("SKU-SEARCH", "8901058852429", categoryA, 2));
        productService.create(product("SKU-OTHER", "8901058859992", categoryB, 10));

        List<ProductResponse> byBarcode = productService.list("8901058852429", categoryA, false, null, null, null, null);
        assertEquals(1, byBarcode.size());
        assertEquals(target.id(), byBarcode.getFirst().id());

        List<ProductResponse> wrongCategory = productService.list("8901058852429", categoryB, false, null, null, null, null);
        assertTrue(wrongCategory.isEmpty());

        List<InventoryItemResponse> inventoryMatches = inventoryService.list("8901058852429", false);
        assertEquals(1, inventoryMatches.size());
        assertEquals("8901058852429", inventoryMatches.getFirst().barcode());
    }

    @Test
    void checkoutViaBarcodeLookupEnforcesAvailableStock() {
        long categoryId = createCategory();
        String generated = productService.generateBarcode();
        ProductResponse created = productService.create(product("SKU-POS", generated, categoryId, 2));

        ProductResponse scanned = productService.findByBarcode(generated);
        assertEquals(created.id(), scanned.id());

        SaleResponse sale = salesService.checkout(new CheckoutRequest(
                null,
                "Walk-in customer",
                "RETAIL",
                BigDecimal.ZERO,
                List.of(new SaleItemRequest(scanned.id(), 2)),
                List.of(new SalePaymentRequest("CASH", new BigDecimal("300.00")))
        ));
        assertEquals(new BigDecimal("300.00"), sale.totalAmount());

        ResponseStatusException overStock = assertThrows(ResponseStatusException.class, () ->
                salesService.checkout(new CheckoutRequest(
                        null,
                        "Walk-in customer",
                        "RETAIL",
                        BigDecimal.ZERO,
                        List.of(new SaleItemRequest(scanned.id(), 1)),
                        List.of(new SalePaymentRequest("CASH", new BigDecimal("150.00")))
                )));
        assertEquals(HttpStatus.CONFLICT, overStock.getStatusCode());
    }

    private String expectedEan13CheckDigit(String twelveDigits) {
        int sum = 0;
        for (int i = 0; i < 12; i++) {
            int digit = twelveDigits.charAt(i) - '0';
            sum += digit * (i % 2 == 0 ? 1 : 3);
        }
        return String.valueOf((10 - (sum % 10)) % 10);
    }

    private ProductRequest productWithSku(String exactSku, String barcode, long categoryId, int stock) {
        return new ProductRequest(
                exactSku,
                barcode,
                "Barcode part " + exactSku,
                categoryId,
                null,
                null,
                null,
                new BigDecimal("100.00"),
                new BigDecimal("150.00"),
                new BigDecimal("120.00"),
                0,
                "piece",
                stock
        );
    }

    private long createCategory() {
        return jdbcTemplate.queryForObject(
                "INSERT INTO categories (name) VALUES (?) RETURNING id",
                Long.class,
                "Barcode test " + UUID.randomUUID()
        );
    }

    private ProductRequest product(String sku, String barcode, long categoryId, int stock) {
        return new ProductRequest(
                sku + UUID.randomUUID(),
                barcode,
                "Barcode part " + sku,
                categoryId,
                null,
                null,
                null,
                new BigDecimal("100.00"),
                new BigDecimal("150.00"),
                new BigDecimal("120.00"),
                0,
                "piece",
                stock
        );
    }
}
