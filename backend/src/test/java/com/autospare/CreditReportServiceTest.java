package com.autospare;

import com.autospare.dto.reports.CreditReportDtos.AllDebtorsReportResponse;
import com.autospare.dto.reports.CreditReportDtos.CustomerCreditReportResponse;
import com.autospare.dto.reports.CreditReportDtos.DateRangeCreditReportResponse;
import com.autospare.dto.reports.CreditReportDtos.EmployeeCreditReportResponse;
import com.autospare.dto.reports.CreditReportDtos.MonthlyCreditReportResponse;
import com.autospare.service.CreditReportService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class CreditReportServiceTest {

    private static final ZoneId SHOP_ZONE = ZoneId.of("Asia/Colombo");
    private static final Clock FIXED_CLOCK = Clock.fixed(Instant.parse("2026-12-21T03:00:00Z"), SHOP_ZONE);

    @Mock
    private JdbcTemplate jdbcTemplate;

    @Test
    @SuppressWarnings("unchecked")
    void allDebtorsReportCalculatesOverdueDaysAndTotals() throws Exception {
        CreditReportService service = new CreditReportService(jdbcTemplate, FIXED_CLOCK);
        OffsetDateTime oldest = OffsetDateTime.parse("2026-10-07T10:00:00+05:30");

        doAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            ResultSet r1 = mock(ResultSet.class);
            when(r1.getLong("customer_id")).thenReturn(1L);
            when(r1.getString("customer_name")).thenReturn("Shashika");
            when(r1.getString("phone")).thenReturn("0372289106");
            when(r1.getBigDecimal("total_credit_amount")).thenReturn(new BigDecimal("12600.00"));
            when(r1.getBigDecimal("total_payments")).thenReturn(new BigDecimal("2600.00"));
            when(r1.getBigDecimal("outstanding_balance")).thenReturn(new BigDecimal("10000.00"));
            when(r1.getObject("oldest_unpaid_date", OffsetDateTime.class)).thenReturn(oldest);
            return List.of(mapper.mapRow(r1, 0));
        }).when(jdbcTemplate).query(contains("WITH credit_sales_agg"), any(RowMapper.class), any(), any(), any());

        AllDebtorsReportResponse response = service.getAllDebtorsReport("");
        assertEquals(1, response.rows().size());
        assertEquals(75L, response.rows().getFirst().daysOverdue());
        assertEquals(new BigDecimal("12600.00"), response.totalCreditAmount());
        assertEquals(new BigDecimal("2600.00"), response.totalPayments());
        assertEquals(new BigDecimal("10000.00"), response.totalOutstanding());
    }

    @Test
    @SuppressWarnings("unchecked")
    void monthlyEmployeeAndDateRangeReportsDistinguishPeriodCreditAndHistoricalUnknown() throws Exception {
        CreditReportService service = new CreditReportService(jdbcTemplate, FIXED_CLOCK);
        OffsetDateTime invDate1 = OffsetDateTime.parse("2026-12-10T10:00:00+05:30");
        OffsetDateTime invDate2 = OffsetDateTime.parse("2026-12-15T14:00:00+05:30");

        doAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            ResultSet r1 = mockInvoiceRow(10L, "INV-1", invDate1, "2026-12", 1L, "Vihanga", 1L, "chiran",
                    "11500.00", "10350.00", "5000.00", "5350.00");
            ResultSet r2 = mockInvoiceRow(11L, "INV-2", invDate2, "2026-12", 2L, "Shalika", null, "Unknown",
                    "25000.00", "25000.00", "25000.00", "0.00");
            return List.of(mapper.mapRow(r1, 0), mapper.mapRow(r2, 1));
        }).when(jdbcTemplate).query(contains("FROM sales s"), any(RowMapper.class), any(Object[].class));

        when(jdbcTemplate.queryForObject(contains("SUM(outstanding_balance)"), eq(BigDecimal.class)))
                .thenReturn(new BigDecimal("47950.00"));

        MonthlyCreditReportResponse monthly = service.getMonthlyCreditReport(2026, 12, null, null);
        assertEquals(new BigDecimal("35350.00"), monthly.totalCreditCreated());
        assertEquals(new BigDecimal("30000.00"), monthly.totalPaid());
        assertEquals(new BigDecimal("5350.00"), monthly.totalOutstandingFromPeriod());
        assertEquals(new BigDecimal("47950.00"), monthly.currentTotalCustomerOutstanding());

        EmployeeCreditReportResponse byEmployee = service.getEmployeeCreditReport(null, null, null);
        assertEquals(2, byEmployee.subtotals().size());
        assertEquals("chiran", byEmployee.subtotals().get(0).employeeName());
        assertEquals("Unknown", byEmployee.subtotals().get(1).employeeName());
        assertEquals(new BigDecimal("5350.00"), byEmployee.grandTotalOutstanding());

        DateRangeCreditReportResponse range = service.getDateRangeCreditReport(
                LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 31), null, null
        );
        assertEquals(2, range.rows().size());
        assertEquals(new BigDecimal("35350.00"), range.totalCreditAmount());
    }

    @Test
    @SuppressWarnings("unchecked")
    void customerWiseReportIncludesPartialPaymentsAndValidatesRanges() throws Exception {
        CreditReportService service = new CreditReportService(jdbcTemplate, FIXED_CLOCK);
        OffsetDateTime invDate = OffsetDateTime.parse("2026-12-01T10:00:00+05:30");
        OffsetDateTime payDate = OffsetDateTime.parse("2026-12-10T11:00:00+05:30");

        doAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            ResultSet cust = mock(ResultSet.class);
            when(cust.getLong("id")).thenReturn(3L);
            when(cust.getString("name")).thenReturn("Shashika");
            when(cust.getString("phone")).thenReturn("0372289106");
            when(cust.getBigDecimal("credit_limit")).thenReturn(new BigDecimal("50000.00"));
            when(cust.getBigDecimal("outstanding_balance")).thenReturn(new BigDecimal("8600.00"));
            return List.of(mapper.mapRow(cust, 0));
        }).when(jdbcTemplate).query(contains("FROM customers"), any(RowMapper.class), eq(3L));

        doAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            ResultSet r1 = mockInvoiceRow(12L, "INV-3", invDate, "2026-12", 3L, "Shashika", 1L, "chiran",
                    "12600.00", "12600.00", "4000.00", "8600.00");
            return List.of(mapper.mapRow(r1, 0));
        }).when(jdbcTemplate).query(contains("FROM sales s"), any(RowMapper.class), any(Object[].class));

        doAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            ResultSet p1 = mock(ResultSet.class);
            when(p1.getLong("sale_id")).thenReturn(12L);
            when(p1.getLong("id")).thenReturn(91L);
            when(p1.getObject("created_at", OffsetDateTime.class)).thenReturn(payDate);
            when(p1.getBigDecimal("amount")).thenReturn(new BigDecimal("4000.00"));
            when(p1.getString("method")).thenReturn("CASH");
            when(p1.getString("notes")).thenReturn("Partial payment");
            return List.of(mapper.mapRow(p1, 0));
        }).when(jdbcTemplate).query(contains("FROM payments"), any(RowMapper.class), eq(12L));

        CustomerCreditReportResponse report = service.getCustomerCreditReport(3L, null, null);
        assertEquals("PARTIAL", report.invoices().getFirst().status());
        assertEquals(1, report.invoices().getFirst().payments().size());
        assertEquals(new BigDecimal("8600.00"), report.currentTotalOutstanding());

        assertThrows(ResponseStatusException.class, () ->
                service.getDateRangeCreditReport(LocalDate.of(2026, 12, 20), LocalDate.of(2026, 12, 1), null, null)
        );
    }

    private ResultSet mockInvoiceRow(
            long saleId, String invoiceNo, OffsetDateTime date, String monthLabel,
            long customerId, String customerName, Long empId, String empName,
            String origAmt, String creditAmt, String paidAmt, String outAmt
    ) throws Exception {
        ResultSet rs = mock(ResultSet.class);
        when(rs.getLong("sale_id")).thenReturn(saleId);
        when(rs.getString("invoice_no")).thenReturn(invoiceNo);
        when(rs.getObject("invoice_date", OffsetDateTime.class)).thenReturn(date);
        when(rs.getString("month_label")).thenReturn(monthLabel);
        when(rs.getObject("customer_id", Long.class)).thenReturn(customerId);
        when(rs.getString("customer_name")).thenReturn(customerName);
        when(rs.getObject("employee_id", Long.class)).thenReturn(empId);
        when(rs.getString("employee_name")).thenReturn(empName);
        when(rs.getBigDecimal("original_invoice_amount")).thenReturn(new BigDecimal(origAmt));
        when(rs.getBigDecimal("credit_amount")).thenReturn(new BigDecimal(creditAmt));
        when(rs.getBigDecimal("amount_paid")).thenReturn(new BigDecimal(paidAmt));
        when(rs.getBigDecimal("outstanding_amount")).thenReturn(new BigDecimal(outAmt));
        return rs;
    }
}
