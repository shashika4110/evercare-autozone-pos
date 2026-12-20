package com.autospare;

import com.autospare.dto.catalog.ProductRequest;
import com.autospare.dto.catalog.ProductResponse;
import com.autospare.dto.sales.CheckoutRequest;
import com.autospare.dto.sales.SaleItemRequest;
import com.autospare.dto.sales.SaleLineResponse;
import com.autospare.dto.sales.SalePaymentRequest;
import com.autospare.dto.sales.SaleResponse;
import com.autospare.entity.Category;
import com.autospare.entity.Product;
import com.autospare.repository.BrandRepository;
import com.autospare.repository.CategoryRepository;
import com.autospare.repository.ProductRepository;
import com.autospare.service.DiscountCalculator;
import com.autospare.service.ProductService;
import com.autospare.service.SalesService;
import com.autospare.service.VehicleCompatibilityService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ProductAndBillingDiscountTest {

    @Mock
    private JdbcTemplate jdbcTemplate;
    @Mock
    private ProductRepository productRepository;
    @Mock
    private CategoryRepository categoryRepository;
    @Mock
    private BrandRepository brandRepository;
    @Mock
    private VehicleCompatibilityService vehicleCompatibilityService;

    @Test
    void calculatesPercentageAndFixedDiscountsWithEquivalentPercentage() {
        var retailPct = DiscountCalculator.calculate(
                new BigDecimal("10000.00"), "PERCENTAGE", new BigDecimal("10"), new BigDecimal("8000.00")
        );
        assertEquals(new BigDecimal("1000.00"), retailPct.discountAmount());
        assertEquals(new BigDecimal("10.00"), retailPct.equivalentPercentage());
        assertEquals(new BigDecimal("9000.00"), retailPct.finalPrice());

        var fixed = DiscountCalculator.calculate(
                new BigDecimal("10000.00"), "FIXED_AMOUNT", new BigDecimal("500.00"), new BigDecimal("8000.00")
        );
        assertEquals(new BigDecimal("500.00"), fixed.discountAmount());
        assertEquals(new BigDecimal("5.00"), fixed.equivalentPercentage());
        assertEquals(new BigDecimal("9500.00"), fixed.finalPrice());

        var wholesaleFixed = DiscountCalculator.calculate(
                new BigDecimal("9000.00"), "FIXED_AMOUNT", new BigDecimal("500.00"), new BigDecimal("8000.00")
        );
        assertEquals(new BigDecimal("500.00"), wholesaleFixed.discountAmount());
        assertEquals(new BigDecimal("5.56"), wholesaleFixed.equivalentPercentage());
        assertEquals(new BigDecimal("8500.00"), wholesaleFixed.finalPrice());

        var noDiscount = DiscountCalculator.calculate(
                new BigDecimal("10000.00"), null, null, new BigDecimal("8000.00")
        );
        assertEquals(new BigDecimal("0.00"), noDiscount.discountAmount());
        assertEquals(new BigDecimal("0.00"), noDiscount.equivalentPercentage());
        assertEquals(new BigDecimal("10000.00"), noDiscount.finalPrice());
    }

    @Test
    void blocksDiscountEqualToOrBelowPurchasePrice() {
        ResponseStatusException equalError = assertThrows(ResponseStatusException.class, () ->
                DiscountCalculator.calculate(
                        new BigDecimal("10000.00"), "FIXED_AMOUNT", new BigDecimal("2000.00"), new BigDecimal("8000.00")
                )
        );
        assertTrue(equalError.getReason().contains("Rs. 8,000.00"));

        ResponseStatusException belowError = assertThrows(ResponseStatusException.class, () ->
                DiscountCalculator.calculate(
                        new BigDecimal("10000.00"), "FIXED_AMOUNT", new BigDecimal("2500.00"), new BigDecimal("8000.00")
                )
        );
        assertTrue(belowError.getReason().contains("Discount cannot be applied!"));
        assertTrue(belowError.getReason().contains("Rs. 7,500.00"));
        assertTrue(belowError.getReason().contains("Rs. 8,000.00"));
    }

    @Test
    void productServiceValidatesRetailAndWholesalePurchasePriceProtection() {
        ProductService productService = new ProductService(
                productRepository, categoryRepository, brandRepository, jdbcTemplate, vehicleCompatibilityService
        );
        Category category = new Category();
        category.setName("Lubricants");
        category.setActive(true);
        when(categoryRepository.findById(1L)).thenReturn(Optional.of(category));
        when(productRepository.existsBySkuIgnoreCase(anyString())).thenReturn(false);

        ProductRequest invalidWholesale = new ProductRequest(
                "OIL-01", null, "Engine Oil", 1L, null, null, null,
                new BigDecimal("8000.00"),
                new BigDecimal("10000.00"),
                new BigDecimal("9000.00"),
                2, "bottle", 5, List.of(),
                "PERCENTAGE", new BigDecimal("10"),
                "FIXED_AMOUNT", new BigDecimal("1000.00")
        );
        assertThrows(ResponseStatusException.class, () -> productService.create(invalidWholesale));
        verify(productRepository, never()).saveAndFlush(any());

        when(productRepository.saveAndFlush(any(Product.class))).thenAnswer(inv -> {
            Product saved = inv.getArgument(0);
            ReflectionTestUtils.setField(saved, "id", 10L);
            return saved;
        });
        when(jdbcTemplate.query(contains("FROM inventory"), any(ResultSetExtractor.class), any()))
                .thenReturn(5);

        ProductRequest valid = new ProductRequest(
                "OIL-01", null, "Engine Oil", 1L, null, null, null,
                new BigDecimal("8000.00"),
                new BigDecimal("10000.00"),
                new BigDecimal("9000.00"),
                2, "bottle", 5, List.of(),
                "PERCENTAGE", new BigDecimal("10"),
                "FIXED_AMOUNT", new BigDecimal("500.00")
        );
        ProductResponse created = productService.create(valid);
        assertEquals(new BigDecimal("1000.00"), created.retailDiscountAmount());
        assertEquals(new BigDecimal("9000.00"), created.finalRetailPrice());
        assertEquals(new BigDecimal("500.00"), created.wholesaleDiscountAmount());
        assertEquals(new BigDecimal("8500.00"), created.finalWholesalePrice());
    }

    @Test
    void salesServiceAppliesSavedRetailAndWholesaleDiscountsAndSupportsLineOverride() throws Exception {
        SalesService salesService = new SalesService(jdbcTemplate);
        stubLockedProduct(11L, new BigDecimal("8000.00"),
                new BigDecimal("10000.00"), "PERCENTAGE", new BigDecimal("10.00"),
                new BigDecimal("9000.00"), "FIXED_AMOUNT", new BigDecimal("500.00"));
        when(jdbcTemplate.queryForObject(contains("nextval('invoice_number_seq')"), eq(Long.class)))
                .thenReturn(1L);
        when(jdbcTemplate.queryForObject(contains("INSERT INTO sales"), eq(Long.class), any(Object[].class)))
                .thenReturn(101L);

        // 1. Retail default (10% off 10,000 -> 9,000 * 2 = 18,000)
        SaleResponse retailSale = salesService.checkout(new CheckoutRequest(
                null, "Guest Customer", "RETAIL", BigDecimal.ZERO,
                List.of(new SaleItemRequest(11L, 2)),
                List.of(new SalePaymentRequest("CASH", new BigDecimal("18000.00")))
        ));
        assertEquals(new BigDecimal("20000.00"), retailSale.subtotal());
        assertEquals(new BigDecimal("2000.00"), retailSale.discountAmount());
        assertEquals(new BigDecimal("18000.00"), retailSale.totalAmount());
        SaleLineResponse retailLine = retailSale.items().getFirst();
        assertEquals(new BigDecimal("10.00"), retailLine.discountPercentage());
        assertEquals(new BigDecimal("1000.00"), retailLine.unitDiscountAmount());
        assertEquals(new BigDecimal("9000.00"), retailLine.finalUnitPrice());
        assertEquals(new BigDecimal("18000.00"), retailLine.lineTotal());

        // 2. Wholesale default (Rs. 500 off 9,000 -> 8,500)
        SaleResponse wholesaleSale = salesService.checkout(new CheckoutRequest(
                null, "Guest Customer", "WHOLESALE", BigDecimal.ZERO,
                List.of(new SaleItemRequest(11L, 1)),
                List.of(new SalePaymentRequest("CASH", new BigDecimal("8500.00")))
        ));
        assertEquals(new BigDecimal("9000.00"), wholesaleSale.subtotal());
        assertEquals(new BigDecimal("500.00"), wholesaleSale.discountAmount());
        assertEquals(new BigDecimal("8500.00"), wholesaleSale.totalAmount());
        assertEquals(new BigDecimal("5.56"), wholesaleSale.items().getFirst().discountPercentage());

        // 3. Cashier line override (Rs. 500 off 10,000 -> 5% / 9,500)
        SaleResponse editedSale = salesService.checkout(new CheckoutRequest(
                null, "Guest Customer", "RETAIL", BigDecimal.ZERO,
                List.of(new SaleItemRequest(11L, 1, "FIXED_AMOUNT", new BigDecimal("500.00"))),
                List.of(new SalePaymentRequest("CASH", new BigDecimal("9500.00")))
        ));
        assertEquals(new BigDecimal("5.00"), editedSale.items().getFirst().discountPercentage());
        assertEquals(new BigDecimal("9500.00"), editedSale.totalAmount());
        verify(jdbcTemplate, never()).update(contains("UPDATE products"), any(Object[].class));
    }

    @Test
    void salesServiceRejectsInvalidLineDiscountAndLegacyGeneralDiscount() throws Exception {
        SalesService salesService = new SalesService(jdbcTemplate);
        stubLockedProduct(11L, new BigDecimal("8000.00"),
                new BigDecimal("10000.00"), "PERCENTAGE", new BigDecimal("10.00"),
                new BigDecimal("9000.00"), "FIXED_AMOUNT", new BigDecimal("500.00"));

        // Direct API attempt with discount making final price == purchase price (8,000)
        assertThrows(ResponseStatusException.class, () -> salesService.checkout(new CheckoutRequest(
                null, "Guest Customer", "RETAIL", BigDecimal.ZERO,
                List.of(new SaleItemRequest(11L, 1, "FIXED_AMOUNT", new BigDecimal("2000.00"))),
                List.of(new SalePaymentRequest("CASH", new BigDecimal("8000.00")))
        )));

        // Direct API attempt with general invoice discount
        assertThrows(ResponseStatusException.class, () -> salesService.checkout(new CheckoutRequest(
                null, "Guest Customer", "RETAIL", new BigDecimal("100.00"),
                List.of(new SaleItemRequest(11L, 1)),
                List.of(new SalePaymentRequest("CASH", new BigDecimal("8900.00")))
        )));

        verify(jdbcTemplate, never()).update(anyString(), any(Object[].class));
    }

    @SuppressWarnings("unchecked")
    private void stubLockedProduct(
            long id,
            BigDecimal purchasePrice,
            BigDecimal retailPrice,
            String retailDiscountType,
            BigDecimal retailDiscountValue,
            BigDecimal wholesalePrice,
            String wholesaleDiscountType,
            BigDecimal wholesaleDiscountValue
    ) throws Exception {
        doAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            ResultSet row = mock(ResultSet.class);
            when(row.getLong("id")).thenReturn(id);
            when(row.getString("name")).thenReturn("Engine Oil");
            when(row.getString("sku")).thenReturn("OIL-01");
            when(row.getBoolean("active")).thenReturn(true);
            when(row.getBigDecimal("purchase_price")).thenReturn(purchasePrice);
            when(row.getBigDecimal("average_unit_cost")).thenReturn(purchasePrice);
            when(row.getBigDecimal("retail_price")).thenReturn(retailPrice);
            when(row.getString("retail_discount_type")).thenReturn(retailDiscountType);
            when(row.getBigDecimal("retail_discount_value")).thenReturn(retailDiscountValue);
            when(row.getBigDecimal("wholesale_price")).thenReturn(wholesalePrice);
            when(row.getString("wholesale_discount_type")).thenReturn(wholesaleDiscountType);
            when(row.getBigDecimal("wholesale_discount_value")).thenReturn(wholesaleDiscountValue);
            when(row.getInt("quantity_on_hand")).thenReturn(20);
            return List.of(mapper.mapRow(row, 0));
        }).when(jdbcTemplate).query(contains("FROM products p"), any(RowMapper.class), eq(id));
    }
}
