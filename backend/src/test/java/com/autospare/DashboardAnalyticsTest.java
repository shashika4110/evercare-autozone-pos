package com.autospare;

import com.autospare.dto.catalog.ProductRequest;
import com.autospare.dto.catalog.ProductResponse;
import com.autospare.dto.dashboard.DashboardSummaryResponse;
import com.autospare.dto.inventory.BarcodeStockReceiveRequest;
import com.autospare.dto.sales.CheckoutRequest;
import com.autospare.dto.sales.SaleItemRequest;
import com.autospare.dto.sales.SalePaymentRequest;
import com.autospare.service.DashboardService;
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
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest
@Transactional
class DashboardAnalyticsTest {
    @Autowired
    private DashboardService dashboardService;

    @Autowired
    private ProductService productService;

    @Autowired
    private InventoryService inventoryService;

    @Autowired
    private SalesService salesService;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void computesMonthlySalesProfitPurchasesAndLowStockAlerts() {
        DashboardSummaryResponse before = dashboardService.summary(null);

        long categoryId = jdbcTemplate.queryForObject(
                "INSERT INTO categories (name) VALUES (?) RETURNING id",
                Long.class,
                "Dashboard test " + UUID.randomUUID()
        );
        String barcode = productService.generateBarcode();
        ProductResponse product = productService.create(new ProductRequest(
                "SKU-DASH-" + UUID.randomUUID(),
                barcode,
                "Dashboard Brake Disc",
                categoryId,
                null,
                null,
                null,
                new BigDecimal("1000.00"),
                new BigDecimal("1500.00"),
                new BigDecimal("1300.00"),
                8,
                "piece",
                5
        ));

        inventoryService.receiveByBarcode(
                new BarcodeStockReceiveRequest(
                        barcode,
                        5,
                        new BigDecimal("1000.00"),
                        "Test Supplier",
                        "DASH-GRN-" + UUID.randomUUID(),
                        UUID.randomUUID().toString()
                ),
                "owner"
        );

        salesService.checkout(new CheckoutRequest(
                null,
                "Walk-in customer",
                "RETAIL",
                BigDecimal.ZERO,
                List.of(new SaleItemRequest(product.id(), 3)),
                List.of(new SalePaymentRequest("CARD", new BigDecimal("4500.00")))
        ));

        String currentMonth = YearMonth.now(ZoneId.of("Asia/Colombo")).toString();
        DashboardSummaryResponse after = dashboardService.summary(currentMonth);

        assertEquals(currentMonth, after.selectedMonth());
        assertEquals(0, before.salesThisMonth().add(new BigDecimal("4500.00")).compareTo(after.salesThisMonth()));
        assertEquals(0, before.profitThisMonth().add(new BigDecimal("1500.00")).compareTo(after.profitThisMonth()));
        assertEquals(0, before.purchasesThisMonth().add(new BigDecimal("5000.00")).compareTo(after.purchasesThisMonth()));
        assertEquals(0, before.paymentsThisMonth().add(new BigDecimal("4500.00")).compareTo(after.paymentsThisMonth()));
        assertEquals(before.invoicesThisMonth() + 1, after.invoicesThisMonth());
        assertEquals(6, after.monthlyTrend().size());
        assertEquals(currentMonth, after.monthlyTrend().getLast().monthKey());
        assertTrue(after.lowStockItems().stream().anyMatch(item -> item.productId().equals(product.id())));
        assertTrue(after.paymentBreakdown().stream().anyMatch(entry -> entry.method().equals("CARD")));
    }

    @Test
    void rejectsInvalidMonthFormat() {
        ResponseStatusException exception = assertThrows(ResponseStatusException.class, () ->
                dashboardService.summary("12-2026"));
        assertEquals(HttpStatus.BAD_REQUEST, exception.getStatusCode());
    }
}
