package com.autospare;

import com.autospare.dto.sales.CheckoutRequest;
import com.autospare.dto.sales.SaleItemRequest;
import com.autospare.dto.sales.SalePaymentRequest;
import com.autospare.service.SalesService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class GuestCreditSaleTest {
    private static final long PRODUCT_ID = 12L;
    private static final BigDecimal PRODUCT_PRICE = new BigDecimal("500.00");

    private JdbcTemplate jdbcTemplate;
    private SalesService service;

    @BeforeEach
    void setUp() throws Exception {
        jdbcTemplate = mock(JdbcTemplate.class);
        service = new SalesService(jdbcTemplate);
        stubProduct();
        stubNoOpenGuestInvoices();
        when(jdbcTemplate.queryForObject(contains("nextval"), eq(Long.class))).thenReturn(1L);
        when(jdbcTemplate.queryForObject(
                contains("INSERT INTO sales"),
                eq(Long.class),
                any(Object[].class)
        )).thenReturn(2L);
    }

    @Test
    void recordsUnregisteredGuestCreditAgainstTheGuestIdentity() {
        var sale = service.checkout(new CheckoutRequest(
                null,
                "0772739110",
                "RETAIL",
                BigDecimal.ZERO,
                List.of(new SaleItemRequest(PRODUCT_ID, 1)),
                List.of()
        ));

        assertEquals("0772739110", sale.customerName());
        assertEquals(new BigDecimal("500.00"), sale.outstandingAmount());
        verify(jdbcTemplate).queryForObject(contains("INSERT INTO sales"), eq(Long.class), any(Object[].class));
    }

    @Test
    void requiresAnIdentityForGuestCredit() {
        assertThrows(ResponseStatusException.class, () -> service.checkout(new CheckoutRequest(
                null,
                "Guest Customer",
                "RETAIL",
                BigDecimal.ZERO,
                List.of(new SaleItemRequest(PRODUCT_ID, 1)),
                List.of()
        )));

        verify(jdbcTemplate, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void appliesOneCheckoutPaymentToGuestArrearsThenTheCurrentSale() throws Exception {
        stubOpenGuestInvoices();

        var sale = service.checkout(new CheckoutRequest(
                null,
                "0772739110",
                "RETAIL",
                BigDecimal.ZERO,
                List.of(new SaleItemRequest(PRODUCT_ID, 15)),
                List.of(new SalePaymentRequest("CASH", new BigDecimal("11500.00")))
        ));

        assertEquals(new BigDecimal("7500.00"), sale.paidAmount());
        assertEquals(BigDecimal.ZERO.setScale(2), sale.outstandingAmount());
        assertEquals(new BigDecimal("4000.00"), sale.previousBalance());
        assertEquals(new BigDecimal("4000.00"), sale.previousArrearsPaid());
        assertEquals(new BigDecimal("11500.00"), sale.totalPaymentReceived());
        assertEquals(BigDecimal.ZERO.setScale(2), sale.totalBalanceAfter());
        verify(jdbcTemplate, times(2)).update(contains("UPDATE sales"), any(Object[].class));
        verify(jdbcTemplate, times(3)).update(contains("INSERT INTO payments"), any(Object[].class));
    }

    @Test
    void rejectsCheckoutPaymentAboveSalePlusGuestArrears() throws Exception {
        stubOpenGuestInvoices();

        assertThrows(ResponseStatusException.class, () -> service.checkout(new CheckoutRequest(
                null,
                "0772739110",
                "RETAIL",
                BigDecimal.ZERO,
                List.of(new SaleItemRequest(PRODUCT_ID, 1)),
                List.of(new SalePaymentRequest("CASH", new BigDecimal("4500.01")))
        )));

        verify(jdbcTemplate, never()).update(anyString(), any(Object[].class));
    }

    private void stubProduct() throws Exception {
        doAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            ResultSet row = mock(ResultSet.class);
            when(row.getLong("id")).thenReturn(PRODUCT_ID);
            when(row.getString("name")).thenReturn("Test product");
            when(row.getString("sku")).thenReturn("TEST-12");
            when(row.getBoolean("active")).thenReturn(true);
            when(row.getBigDecimal("purchase_price")).thenReturn(new BigDecimal("300.00"));
            when(row.getBigDecimal("average_unit_cost")).thenReturn(new BigDecimal("300.000000"));
            when(row.getBigDecimal("retail_price")).thenReturn(PRODUCT_PRICE);
            when(row.getBigDecimal("wholesale_price")).thenReturn(new BigDecimal("450.00"));
            when(row.getInt("quantity_on_hand")).thenReturn(50);
            return List.of(mapper.mapRow(row, 0));
        }).when(jdbcTemplate).query(contains("FROM products p"), any(RowMapper.class), eq(PRODUCT_ID));
    }

    private void stubNoOpenGuestInvoices() {
        doAnswer(invocation -> List.of()).when(jdbcTemplate).query(
                contains("ORDER BY s.created_at ASC"),
                any(RowMapper.class),
                any(Object.class)
        );
    }

    private void stubOpenGuestInvoices() throws Exception {
        doAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            ResultSet first = mock(ResultSet.class);
            when(first.getLong("id")).thenReturn(31L);
            when(first.getString("invoice_no")).thenReturn("INV-OLD");
            when(first.getBigDecimal("outstanding_amount")).thenReturn(new BigDecimal("2500.00"));
            ResultSet second = mock(ResultSet.class);
            when(second.getLong("id")).thenReturn(32L);
            when(second.getString("invoice_no")).thenReturn("INV-NEW");
            when(second.getBigDecimal("outstanding_amount")).thenReturn(new BigDecimal("1500.00"));
            return List.of(mapper.mapRow(first, 0), mapper.mapRow(second, 1));
        }).when(jdbcTemplate).query(
                contains("ORDER BY s.created_at ASC"),
                any(RowMapper.class),
                eq("0772739110")
        );
    }
}
