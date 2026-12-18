package com.autospare;

import com.autospare.dto.customers.CustomerPaymentRequest;
import com.autospare.dto.customers.CustomerPaymentResult;
import com.autospare.service.CustomerPaymentService;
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
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CustomerPaymentServiceTest {
    private static final long CUSTOMER_ID = 7L;
    private static final long SALE_ID = 21L;
    private static final BigDecimal INVOICE_DUE = new BigDecimal("4000.00");

    private JdbcTemplate jdbcTemplate;
    private CustomerPaymentService service;

    @BeforeEach
    void setUp() throws Exception {
        jdbcTemplate = mock(JdbcTemplate.class);
        service = new CustomerPaymentService(jdbcTemplate);
        stubCustomer();
        stubInvoice();
    }

    @Test
    void recordsPartialPaymentAgainstInvoiceAndReturnsUpdatedBalances() {
        BigDecimal paymentAmount = new BigDecimal("2000.00");
        when(jdbcTemplate.queryForObject(
                contains("INSERT INTO payments"),
                eq(Long.class),
                any(Object[].class)
        )).thenReturn(90L);

        CustomerPaymentResult result = service.record(
                CUSTOMER_ID,
                new CustomerPaymentRequest(SALE_ID, paymentAmount, "CASH", "Part payment")
        );

        assertEquals(new BigDecimal("2000.00"), result.invoiceOutstanding());
        assertEquals(new BigDecimal("2000.00"), result.customerOutstanding());
        assertEquals(SALE_ID, result.saleId());
        verify(jdbcTemplate).update(contains("UPDATE sales"), any(Object[].class));
        verify(jdbcTemplate).update(contains("UPDATE customers"), any(Object[].class));
        verify(jdbcTemplate).update(contains("INSERT INTO customer_ledger"), any(Object[].class));
    }

    @Test
    void rejectsPaymentLargerThanInvoiceBalanceBeforeWriting() {
        assertThrows(ResponseStatusException.class, () -> service.record(
                CUSTOMER_ID,
                new CustomerPaymentRequest(SALE_ID, new BigDecimal("4000.01"), "CASH", null)
        ));

        verify(jdbcTemplate, never()).update(anyString(), any(Object[].class));
    }

    private void stubCustomer() throws Exception {
        doAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            ResultSet row = mock(ResultSet.class);
            when(row.getLong("id")).thenReturn(CUSTOMER_ID);
            when(row.getBigDecimal("outstanding_balance")).thenReturn(INVOICE_DUE);
            return List.of(mapper.mapRow(row, 0));
        }).when(jdbcTemplate).query(contains("FROM customers"), any(RowMapper.class), eq(CUSTOMER_ID));
    }

    private void stubInvoice() throws Exception {
        doAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            ResultSet row = mock(ResultSet.class);
            when(row.getLong("id")).thenReturn(SALE_ID);
            when(row.getString("invoice_no")).thenReturn("INV-TEST");
            when(row.getBigDecimal("outstanding_amount")).thenReturn(INVOICE_DUE);
            return List.of(mapper.mapRow(row, 0));
        }).when(jdbcTemplate).query(
                contains("FROM sales"),
                any(RowMapper.class),
                eq(SALE_ID),
                eq(CUSTOMER_ID)
        );
    }
}
