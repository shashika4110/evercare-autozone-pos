package com.autospare;

import com.autospare.dto.customers.CustomerPaymentResult;
import com.autospare.dto.sales.GuestAccountPaymentRequest;
import com.autospare.dto.sales.GuestPaymentRequest;
import com.autospare.dto.sales.GuestPaymentAllocationResponse;
import com.autospare.service.GuestAccountService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class GuestAccountServiceTest {
    private static final long SALE_ID = 21L;
    private static final BigDecimal INVOICE_DUE = new BigDecimal("400.00");

    private JdbcTemplate jdbcTemplate;
    private GuestAccountService service;

    @BeforeEach
    void setUp() throws Exception {
        jdbcTemplate = mock(JdbcTemplate.class);
        service = new GuestAccountService(jdbcTemplate);
        stubInvoice();
    }

    @Test
    void recordsPartialPaymentForAnUnregisteredGuestUsingNormalizedPhone() {
        when(jdbcTemplate.queryForObject(
                contains("SUM(s.outstanding_amount)"),
                eq(BigDecimal.class),
                eq("0772739110")
        )).thenReturn(new BigDecimal("300.00"));
        when(jdbcTemplate.queryForObject(
                contains("INSERT INTO payments"),
                eq(Long.class),
                any(Object[].class)
        )).thenReturn(90L);

        CustomerPaymentResult result = service.recordPayment(new GuestPaymentRequest(
                "077 273 9110", SALE_ID, new BigDecimal("100.00"), "CASH", null
        ));

        assertNull(result.customerId());
        assertEquals(new BigDecimal("300.00"), result.invoiceOutstanding());
        assertEquals(new BigDecimal("300.00"), result.customerOutstanding());
        verify(jdbcTemplate).update(contains("UPDATE sales"), any(Object[].class));
        verify(jdbcTemplate).queryForObject(contains("INSERT INTO payments"), eq(Long.class), any(Object[].class));
    }

    @Test
    void rejectsGuestPaymentAboveInvoiceBalanceBeforeWriting() {
        assertThrows(ResponseStatusException.class, () -> service.recordPayment(new GuestPaymentRequest(
                "0772739110", SALE_ID, new BigDecimal("400.01"), "CASH", null
        )));

        verify(jdbcTemplate, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void allocatesAccountPaymentFromOldestInvoiceForward() throws Exception {
        stubOpenInvoices();
        when(jdbcTemplate.queryForObject(
                contains("SUM(s.outstanding_amount)"),
                eq(BigDecimal.class),
                eq("0772739110")
        )).thenReturn(new BigDecimal("50.00"));
        when(jdbcTemplate.queryForObject(
                contains("INSERT INTO payments"),
                eq(Long.class),
                any(Object[].class)
        )).thenReturn(91L, 92L);

        GuestPaymentAllocationResponse result = service.recordAccountPayment(
                new GuestAccountPaymentRequest("0772739110", new BigDecimal("250.00"), "CASH", null)
        );

        assertEquals(new BigDecimal("50.00"), result.outstandingBalance());
        assertEquals(2, result.allocations().size());
        assertEquals(31L, result.allocations().get(0).saleId());
        assertEquals(new BigDecimal("100.00"), result.allocations().get(0).amount());
        assertEquals(32L, result.allocations().get(1).saleId());
        assertEquals(new BigDecimal("150.00"), result.allocations().get(1).amount());
        verify(jdbcTemplate, org.mockito.Mockito.times(2)).update(contains("UPDATE sales"), any(Object[].class));
    }

    private void stubInvoice() throws Exception {
        doAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            ResultSet row = mock(ResultSet.class);
            when(row.getLong("id")).thenReturn(SALE_ID);
            when(row.getString("invoice_no")).thenReturn("INV-GUEST");
            when(row.getBigDecimal("outstanding_amount")).thenReturn(INVOICE_DUE);
            return List.of(mapper.mapRow(row, 0));
        }).when(jdbcTemplate).query(
                contains("FOR UPDATE"),
                any(RowMapper.class),
                eq(SALE_ID),
                eq("0772739110")
        );
    }

    private void stubOpenInvoices() throws Exception {
        doAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            ResultSet first = mock(ResultSet.class);
            when(first.getLong("id")).thenReturn(31L);
            when(first.getString("invoice_no")).thenReturn("INV-OLD");
            when(first.getBigDecimal("outstanding_amount")).thenReturn(new BigDecimal("100.00"));
            ResultSet second = mock(ResultSet.class);
            when(second.getLong("id")).thenReturn(32L);
            when(second.getString("invoice_no")).thenReturn("INV-NEW");
            when(second.getBigDecimal("outstanding_amount")).thenReturn(new BigDecimal("200.00"));
            return List.of(mapper.mapRow(first, 0), mapper.mapRow(second, 1));
        }).when(jdbcTemplate).query(
                contains("ORDER BY s.created_at ASC"),
                any(RowMapper.class),
                eq("0772739110")
        );
    }
}
