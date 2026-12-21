package com.autospare;

import com.autospare.dto.sales.CheckoutRequest;
import com.autospare.dto.sales.SaleItemRequest;
import com.autospare.dto.sales.SalePaymentRequest;
import com.autospare.dto.sales.SaleResponse;
import com.autospare.service.SalesService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class AutoRegisterCreditCustomerTest {

    @Mock
    private JdbcTemplate jdbcTemplate;

    @Test
    @SuppressWarnings("unchecked")
    void autoRegistersNewCreditCustomerWithNameAndPhoneAndUpdatesLedger() throws Exception {
        SalesService service = new SalesService(jdbcTemplate);
        stubLockedProduct(11L);
        when(jdbcTemplate.query(contains("FROM customers"), any(RowMapper.class), eq("0779988776")))
                .thenReturn(List.of());
        when(jdbcTemplate.queryForObject(
                contains("INSERT INTO customers"),
                eq(Long.class),
                eq("Nimal Silva"),
                eq("0779988776"),
                eq("RETAIL"),
                any(BigDecimal.class)
        )).thenReturn(55L);
        when(jdbcTemplate.queryForObject(contains("nextval('invoice_number_seq')"), eq(Long.class)))
                .thenReturn(1L);
        when(jdbcTemplate.queryForObject(contains("INSERT INTO sales"), eq(Long.class), any(Object[].class)))
                .thenReturn(201L);

        SaleResponse sale = service.checkout(new CheckoutRequest(
                null,
                "Nimal Silva",
                "0779988776",
                "RETAIL",
                BigDecimal.ZERO,
                List.of(new SaleItemRequest(11L, 1)),
                List.of(new SalePaymentRequest("CASH", new BigDecimal("2000.00")))
        ));

        assertEquals(55L, sale.customerId());
        assertEquals("Nimal Silva", sale.customerName());
        assertEquals("0779988776", sale.customerPhone());
        assertEquals(new BigDecimal("7000.00"), sale.outstandingAmount());
        verify(jdbcTemplate).update(contains("INSERT INTO customer_ledger"),
                eq(55L), eq(201L), eq(new BigDecimal("9000.00")), eq(new BigDecimal("9000.00")), any());
        verify(jdbcTemplate).update(contains("UPDATE customers"), eq(new BigDecimal("7000.00")), eq(55L));
    }

    @Test
    @SuppressWarnings("unchecked")
    void reusesExistingCustomerByPhoneWithoutCreatingDuplicate() throws Exception {
        SalesService service = new SalesService(jdbcTemplate);
        stubLockedProduct(11L);
        doAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            ResultSet row = mock(ResultSet.class);
            when(row.getLong("id")).thenReturn(1L);
            when(row.getString("name")).thenReturn("Vihanga");
            when(row.getString("phone")).thenReturn("0715468325");
            when(row.getBoolean("active")).thenReturn(true);
            when(row.getBigDecimal("credit_limit")).thenReturn(new BigDecimal("50000.00"));
            when(row.getBigDecimal("outstanding_balance")).thenReturn(new BigDecimal("10350.00"));
            return List.of(mapper.mapRow(row, 0));
        }).when(jdbcTemplate).query(contains("FROM customers"), any(RowMapper.class), eq("0715468325"));

        when(jdbcTemplate.queryForObject(contains("nextval('invoice_number_seq')"), eq(Long.class)))
                .thenReturn(2L);
        when(jdbcTemplate.queryForObject(contains("INSERT INTO sales"), eq(Long.class), any(Object[].class)))
                .thenReturn(202L);

        SaleResponse sale = service.checkout(new CheckoutRequest(
                null,
                "Vihanga",
                "0715468325",
                "RETAIL",
                BigDecimal.ZERO,
                List.of(new SaleItemRequest(11L, 1)),
                List.of()
        ));

        assertEquals(1L, sale.customerId());
        assertEquals("Vihanga", sale.customerName());
        verify(jdbcTemplate, never()).queryForObject(contains("INSERT INTO customers"), eq(Long.class), any(Object[].class));
    }

    @SuppressWarnings("unchecked")
    private void stubLockedProduct(long id) throws Exception {
        doAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            ResultSet row = mock(ResultSet.class);
            when(row.getLong("id")).thenReturn(id);
            when(row.getString("name")).thenReturn("Engine Oil");
            when(row.getString("sku")).thenReturn("OIL-01");
            when(row.getBoolean("active")).thenReturn(true);
            when(row.getBigDecimal("purchase_price")).thenReturn(new BigDecimal("8000.00"));
            when(row.getBigDecimal("average_unit_cost")).thenReturn(new BigDecimal("8000.00"));
            when(row.getBigDecimal("retail_price")).thenReturn(new BigDecimal("10000.00"));
            when(row.getString("retail_discount_type")).thenReturn("PERCENTAGE");
            when(row.getBigDecimal("retail_discount_value")).thenReturn(new BigDecimal("10.00"));
            when(row.getBigDecimal("wholesale_price")).thenReturn(new BigDecimal("9000.00"));
            when(row.getString("wholesale_discount_type")).thenReturn("FIXED_AMOUNT");
            when(row.getBigDecimal("wholesale_discount_value")).thenReturn(new BigDecimal("500.00"));
            when(row.getInt("quantity_on_hand")).thenReturn(20);
            return List.of(mapper.mapRow(row, 0));
        }).when(jdbcTemplate).query(contains("FROM products p"), any(RowMapper.class), eq(id));
    }
}
