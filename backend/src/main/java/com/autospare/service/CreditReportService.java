package com.autospare.service;

import com.autospare.dto.reports.CreditReportDtos.AllDebtorsReportResponse;
import com.autospare.dto.reports.CreditReportDtos.CreditInvoiceRow;
import com.autospare.dto.reports.CreditReportDtos.CreditPaymentDetail;
import com.autospare.dto.reports.CreditReportDtos.CreditReportFiltersResponse;
import com.autospare.dto.reports.CreditReportDtos.CustomerCreditInvoiceDetail;
import com.autospare.dto.reports.CreditReportDtos.CustomerCreditReportResponse;
import com.autospare.dto.reports.CreditReportDtos.CustomerOption;
import com.autospare.dto.reports.CreditReportDtos.DateRangeCreditReportResponse;
import com.autospare.dto.reports.CreditReportDtos.DebtorRow;
import com.autospare.dto.reports.CreditReportDtos.EmployeeCreditReportResponse;
import com.autospare.dto.reports.CreditReportDtos.EmployeeCreditSubtotal;
import com.autospare.dto.reports.CreditReportDtos.EmployeeOption;
import com.autospare.dto.reports.CreditReportDtos.MonthlyCreditReportResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

@Service
public class CreditReportService {
    private static final ZoneId SHOP_ZONE = ZoneId.of("Asia/Colombo");
    private static final BigDecimal ZERO = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);

    private final JdbcTemplate jdbcTemplate;
    private final Clock clock;

    @Autowired
    public CreditReportService(JdbcTemplate jdbcTemplate) {
        this(jdbcTemplate, Clock.system(SHOP_ZONE));
    }

    public CreditReportService(JdbcTemplate jdbcTemplate, Clock clock) {
        this.jdbcTemplate = jdbcTemplate;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public CreditReportFiltersResponse getFilters() {
        List<EmployeeOption> employees = jdbcTemplate.query("""
                SELECT id, username, display_name
                FROM users
                ORDER BY LOWER(COALESCE(NULLIF(TRIM(display_name), ''), username)), id
                """, (rs, rowNum) -> new EmployeeOption(
                rs.getLong("id"),
                rs.getString("username"),
                rs.getString("display_name")
        ));
        List<CustomerOption> customers = jdbcTemplate.query("""
                SELECT id, name, phone, outstanding_balance
                FROM customers
                ORDER BY LOWER(name), id
                """, (rs, rowNum) -> new CustomerOption(
                rs.getLong("id"),
                rs.getString("name"),
                rs.getString("phone"),
                money(rs.getBigDecimal("outstanding_balance"))
        ));
        return new CreditReportFiltersResponse(employees, customers);
    }

    @Transactional(readOnly = true)
    public AllDebtorsReportResponse getAllDebtorsReport(String search) {
        LocalDate today = LocalDate.now(clock.withZone(SHOP_ZONE));
        String queryText = search == null ? "" : search.trim().toLowerCase();

        List<DebtorRow> rows = jdbcTemplate.query("""
                WITH credit_sales_agg AS (
                    SELECT s.customer_id,
                           COALESCE(SUM(GREATEST(s.credit_amount - LEAST(s.credit_amount, s.returned_amount), 0)), 0)
                               AS total_credit_amount,
                           COALESCE(SUM(
                               GREATEST(
                                   GREATEST(s.credit_amount - LEAST(s.credit_amount, s.returned_amount), 0)
                                   - s.outstanding_amount,
                                   0
                               )
                           ), 0) AS total_credit_payments,
                           MIN(s.created_at) FILTER (WHERE s.outstanding_amount > 0) AS oldest_unpaid_date
                    FROM sales s
                    WHERE s.customer_id IS NOT NULL
                      AND s.credit_amount > 0
                    GROUP BY s.customer_id
                )
                SELECT c.id AS customer_id,
                       c.name AS customer_name,
                       c.phone,
                       COALESCE(csa.total_credit_amount, c.outstanding_balance) AS total_credit_amount,
                       COALESCE(csa.total_credit_payments, 0) AS total_payments,
                       c.outstanding_balance,
                       csa.oldest_unpaid_date
                FROM customers c
                LEFT JOIN credit_sales_agg csa ON csa.customer_id = c.id
                WHERE c.outstanding_balance > 0
                  AND (? = '' OR LOWER(c.name) LIKE ? OR LOWER(COALESCE(c.phone, '')) LIKE ?)
                ORDER BY c.outstanding_balance DESC, csa.oldest_unpaid_date ASC NULLS LAST, c.name
                """,
                (rs, rowNum) -> {
                    OffsetDateTime oldestDate = rs.getObject("oldest_unpaid_date", OffsetDateTime.class);
                    long daysOverdue = oldestDate == null
                            ? 0L
                            : Math.max(0L, ChronoUnit.DAYS.between(
                            oldestDate.atZoneSameInstant(SHOP_ZONE).toLocalDate(),
                            today
                    ));
                    return new DebtorRow(
                            rs.getLong("customer_id"),
                            rs.getString("customer_name"),
                            rs.getString("phone"),
                            money(rs.getBigDecimal("total_credit_amount")),
                            money(rs.getBigDecimal("total_payments")),
                            money(rs.getBigDecimal("outstanding_balance")),
                            oldestDate,
                            daysOverdue
                    );
                },
                queryText,
                "%" + queryText + "%",
                "%" + queryText + "%"
        );

        return new AllDebtorsReportResponse(
                rows,
                sum(rows, DebtorRow::totalCreditAmount),
                sum(rows, DebtorRow::totalPayments),
                sum(rows, DebtorRow::outstandingBalance)
        );
    }

    @Transactional(readOnly = true)
    public MonthlyCreditReportResponse getMonthlyCreditReport(
            Integer year,
            Integer month,
            LocalDate fromDate,
            LocalDate toDate
    ) {
        LocalDate today = LocalDate.now(clock.withZone(SHOP_ZONE));
        int resolvedYear = year == null ? today.getYear() : year;
        int resolvedMonth = month == null ? today.getMonthValue() : month;
        if (resolvedMonth < 1 || resolvedMonth > 12) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Month must be between 1 and 12");
        }
        YearMonth ym = YearMonth.of(resolvedYear, resolvedMonth);
        LocalDate start = ym.atDay(1);
        LocalDate end = ym.atEndOfMonth();
        if (fromDate != null && fromDate.isAfter(start)) {
            start = fromDate;
        }
        if (toDate != null && toDate.isBefore(end)) {
            end = toDate;
        }
        if (start.isAfter(end)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "From date cannot be after To date");
        }

        List<CreditInvoiceRow> rows = queryCreditInvoices(start, end, null, null);
        return new MonthlyCreditReportResponse(
                resolvedYear,
                resolvedMonth,
                rows,
                sum(rows, CreditInvoiceRow::creditAmount),
                sum(rows, CreditInvoiceRow::amountPaid),
                sum(rows, CreditInvoiceRow::outstandingAmount),
                currentTotalCustomerOutstanding()
        );
    }

    @Transactional(readOnly = true)
    public EmployeeCreditReportResponse getEmployeeCreditReport(
            Long employeeId,
            LocalDate fromDate,
            LocalDate toDate
    ) {
        validateDateRange(fromDate, toDate);
        List<CreditInvoiceRow> rows = queryCreditInvoices(fromDate, toDate, employeeId, null);

        Map<String, EmployeeAccumulator> grouped = new LinkedHashMap<>();
        for (CreditInvoiceRow row : rows) {
            String key = row.employeeId() == null ? "UNKNOWN" : String.valueOf(row.employeeId());
            grouped.computeIfAbsent(key, ignored -> new EmployeeAccumulator(row.employeeId(), row.employeeName()))
                    .add(row);
        }
        List<EmployeeCreditSubtotal> subtotals = grouped.values().stream()
                .map(EmployeeAccumulator::toSubtotal)
                .toList();

        return new EmployeeCreditReportResponse(
                rows,
                subtotals,
                sum(rows, CreditInvoiceRow::creditAmount),
                sum(rows, CreditInvoiceRow::amountPaid),
                sum(rows, CreditInvoiceRow::outstandingAmount)
        );
    }

    @Transactional(readOnly = true)
    public CustomerCreditReportResponse getCustomerCreditReport(
            long customerId,
            LocalDate fromDate,
            LocalDate toDate
    ) {
        validateDateRange(fromDate, toDate);
        List<CustomerInfo> customers = jdbcTemplate.query("""
                SELECT id, name, phone, credit_limit, outstanding_balance
                FROM customers
                WHERE id = ?
                """, (rs, rowNum) -> new CustomerInfo(
                rs.getLong("id"),
                rs.getString("name"),
                rs.getString("phone"),
                money(rs.getBigDecimal("credit_limit")),
                money(rs.getBigDecimal("outstanding_balance"))
        ), customerId);
        if (customers.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer not found");
        }
        CustomerInfo customer = customers.getFirst();

        List<CreditInvoiceRow> invoiceRows = queryCreditInvoices(fromDate, toDate, null, customerId);
        Map<Long, List<CreditPaymentDetail>> paymentsBySale = loadPaymentsForSales(
                invoiceRows.stream().map(CreditInvoiceRow::saleId).toList()
        );

        List<CustomerCreditInvoiceDetail> details = invoiceRows.stream()
                .map(row -> {
                    String status;
                    if (row.outstandingAmount().signum() <= 0) {
                        status = "PAID";
                    } else if (row.amountPaid().signum() > 0) {
                        status = "PARTIAL";
                    } else {
                        status = "UNPAID";
                    }
                    return new CustomerCreditInvoiceDetail(
                            row.saleId(),
                            row.invoiceNo(),
                            row.invoiceDate(),
                            row.employeeName(),
                            row.originalInvoiceAmount(),
                            row.creditAmount(),
                            row.amountPaid(),
                            row.outstandingAmount(),
                            status,
                            paymentsBySale.getOrDefault(row.saleId(), List.of())
                    );
                })
                .toList();

        return new CustomerCreditReportResponse(
                customer.id(),
                customer.name(),
                customer.phone(),
                customer.creditLimit(),
                customer.outstandingBalance(),
                details,
                sum(details, CustomerCreditInvoiceDetail::originalInvoiceAmount),
                sum(details, CustomerCreditInvoiceDetail::creditAmount),
                sum(details, CustomerCreditInvoiceDetail::amountPaid),
                sum(details, CustomerCreditInvoiceDetail::outstandingBalance)
        );
    }

    @Transactional(readOnly = true)
    public DateRangeCreditReportResponse getDateRangeCreditReport(
            LocalDate fromDate,
            LocalDate toDate,
            Long employeeId,
            Long customerId
    ) {
        validateDateRange(fromDate, toDate);
        List<CreditInvoiceRow> rows = queryCreditInvoices(fromDate, toDate, employeeId, customerId);
        return new DateRangeCreditReportResponse(
                rows,
                sum(rows, CreditInvoiceRow::creditAmount),
                sum(rows, CreditInvoiceRow::amountPaid),
                sum(rows, CreditInvoiceRow::outstandingAmount),
                currentTotalCustomerOutstanding()
        );
    }

    private List<CreditInvoiceRow> queryCreditInvoices(
            LocalDate fromDate,
            LocalDate toDate,
            Long employeeId,
            Long customerId
    ) {
        StringBuilder sql = new StringBuilder("""
                SELECT s.id AS sale_id,
                       s.invoice_no,
                       s.created_at AS invoice_date,
                       to_char(s.created_at AT TIME ZONE 'Asia/Colombo', 'YYYY-MM') AS month_label,
                       s.customer_id,
                       COALESCE(c.name, s.customer_name, 'Walk-in customer') AS customer_name,
                       s.created_by_user_id AS employee_id,
                       COALESCE(NULLIF(TRIM(u.display_name), ''), u.username, 'Unknown') AS employee_name,
                       s.total_amount AS original_invoice_amount,
                       GREATEST(s.credit_amount - LEAST(s.credit_amount, s.returned_amount), 0) AS credit_amount,
                       GREATEST(
                           GREATEST(s.credit_amount - LEAST(s.credit_amount, s.returned_amount), 0)
                           - s.outstanding_amount,
                           0
                       ) AS amount_paid,
                       s.outstanding_amount
                FROM sales s
                LEFT JOIN customers c ON c.id = s.customer_id
                LEFT JOIN users u ON u.id = s.created_by_user_id
                WHERE s.credit_amount > 0
                """);

        List<Object> params = new ArrayList<>();
        if (fromDate != null) {
            OffsetDateTime start = fromDate.atStartOfDay(SHOP_ZONE).toOffsetDateTime();
            sql.append(" AND s.created_at >= ?");
            params.add(start);
        }
        if (toDate != null) {
            OffsetDateTime endExclusive = toDate.plusDays(1).atStartOfDay(SHOP_ZONE).toOffsetDateTime();
            sql.append(" AND s.created_at < ?");
            params.add(endExclusive);
        }
        if (employeeId != null) {
            if (employeeId <= 0) {
                sql.append(" AND s.created_by_user_id IS NULL");
            } else {
                sql.append(" AND s.created_by_user_id = ?");
                params.add(employeeId);
            }
        }
        if (customerId != null) {
            sql.append(" AND s.customer_id = ?");
            params.add(customerId);
        }
        sql.append(" ORDER BY s.created_at DESC, s.id DESC");

        return jdbcTemplate.query(
                sql.toString(),
                (rs, rowNum) -> new CreditInvoiceRow(
                        rs.getLong("sale_id"),
                        rs.getString("invoice_no"),
                        rs.getObject("invoice_date", OffsetDateTime.class),
                        rs.getString("month_label"),
                        rs.getObject("customer_id", Long.class),
                        rs.getString("customer_name"),
                        rs.getObject("employee_id", Long.class),
                        rs.getString("employee_name"),
                        money(rs.getBigDecimal("original_invoice_amount")),
                        money(rs.getBigDecimal("credit_amount")),
                        money(rs.getBigDecimal("amount_paid")),
                        money(rs.getBigDecimal("outstanding_amount"))
                ),
                params.toArray()
        );
    }

    private Map<Long, List<CreditPaymentDetail>> loadPaymentsForSales(List<Long> saleIds) {
        if (saleIds.isEmpty()) {
            return Map.of();
        }
        String placeholders = String.join(",", java.util.Collections.nCopies(saleIds.size(), "?"));
        Map<Long, List<CreditPaymentDetail>> result = new HashMap<>();
        jdbcTemplate.query(
                """
                SELECT id, sale_id, created_at, amount, method, notes
                FROM payments
                WHERE sale_id IN (%s)
                ORDER BY created_at ASC, id ASC
                """.formatted(placeholders),
                (rs, rowNum) -> {
                    long saleId = rs.getLong("sale_id");
                    CreditPaymentDetail detail = new CreditPaymentDetail(
                            rs.getLong("id"),
                            rs.getObject("created_at", OffsetDateTime.class),
                            money(rs.getBigDecimal("amount")),
                            rs.getString("method"),
                            rs.getString("notes")
                    );
                    result.computeIfAbsent(saleId, ignored -> new ArrayList<>()).add(detail);
                    return saleId;
                },
                saleIds.toArray()
        );
        return result;
    }

    private BigDecimal currentTotalCustomerOutstanding() {
        BigDecimal total = jdbcTemplate.queryForObject(
                "SELECT COALESCE(SUM(outstanding_balance), 0) FROM customers",
                BigDecimal.class
        );
        return money(total);
    }

    private void validateDateRange(LocalDate fromDate, LocalDate toDate) {
        if (fromDate != null && toDate != null && fromDate.isAfter(toDate)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "From date cannot be after To date");
        }
    }

    private BigDecimal money(BigDecimal value) {
        return value == null ? ZERO : value.setScale(2, RoundingMode.HALF_UP);
    }

    private <T> BigDecimal sum(List<T> items, Function<T, BigDecimal> getter) {
        return items.stream()
                .map(getter)
                .reduce(ZERO, BigDecimal::add)
                .setScale(2, RoundingMode.HALF_UP);
    }

    private record CustomerInfo(
            Long id,
            String name,
            String phone,
            BigDecimal creditLimit,
            BigDecimal outstandingBalance
    ) {
    }

    private static final class EmployeeAccumulator {
        private final Long employeeId;
        private final String employeeName;
        private int count;
        private BigDecimal credit = ZERO;
        private BigDecimal paid = ZERO;
        private BigDecimal outstanding = ZERO;

        private EmployeeAccumulator(Long employeeId, String employeeName) {
            this.employeeId = employeeId;
            this.employeeName = employeeName;
        }

        private void add(CreditInvoiceRow row) {
            count++;
            credit = credit.add(row.creditAmount());
            paid = paid.add(row.amountPaid());
            outstanding = outstanding.add(row.outstandingAmount());
        }

        private EmployeeCreditSubtotal toSubtotal() {
            return new EmployeeCreditSubtotal(
                    employeeId,
                    employeeName,
                    count,
                    credit.setScale(2, RoundingMode.HALF_UP),
                    paid.setScale(2, RoundingMode.HALF_UP),
                    outstanding.setScale(2, RoundingMode.HALF_UP)
            );
        }
    }
}
