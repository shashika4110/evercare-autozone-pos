
package com.autospare.service;

import com.autospare.dto.reports.PerformanceReportDtos.CashFlowClosingRequest;
import com.autospare.dto.reports.PerformanceReportDtos.CashFlowSummary;
import com.autospare.dto.reports.PerformanceReportDtos.ComparisonMetrics;
import com.autospare.dto.reports.PerformanceReportDtos.CustomerSummaryRow;
import com.autospare.dto.reports.PerformanceReportDtos.InvoiceDetailRow;
import com.autospare.dto.reports.PerformanceReportDtos.PaymentBreakdownItem;
import com.autospare.dto.reports.PerformanceReportDtos.PeriodPerformanceReportResponse;
import com.autospare.dto.reports.PerformanceReportDtos.PeriodSeriesRow;
import com.autospare.dto.reports.PerformanceReportDtos.ProductPerformanceRow;
import com.autospare.dto.reports.PerformanceReportDtos.SummaryMetrics;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Date;
import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@Service
public class PerformanceReportService {

    private static final ZoneId SHOP_ZONE = ZoneId.of("Asia/Colombo");
    private static final BigDecimal ZERO = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
    private static final DateTimeFormatter MONTH_LABEL_FMT =
            DateTimeFormatter.ofPattern("MMM yyyy", Locale.ENGLISH);
    private static final DateTimeFormatter SHORT_MONTH_FMT =
            DateTimeFormatter.ofPattern("MMM", Locale.ENGLISH);

    private final JdbcTemplate jdbcTemplate;
    private final Clock clock;

    @Autowired
    public PerformanceReportService(JdbcTemplate jdbcTemplate) {
        this(jdbcTemplate, Clock.system(SHOP_ZONE));
    }

    public PerformanceReportService(JdbcTemplate jdbcTemplate, Clock clock) {
        this.jdbcTemplate = jdbcTemplate;
        this.clock = clock;
    }

    // ========================= DAILY REPORT =========================

    @Transactional(readOnly = true)
    public PeriodPerformanceReportResponse getDailyReport(LocalDate date) {

        LocalDate target = date == null
                ? LocalDate.now(clock.withZone(SHOP_ZONE))
                : date;

        OffsetDateTime start = target.atStartOfDay(SHOP_ZONE).toOffsetDateTime();
        OffsetDateTime end = target.plusDays(1).atStartOfDay(SHOP_ZONE).toOffsetDateTime();

        SummaryMetrics summary = loadSummary(start, end);

        CashFlowSummary cashFlow =
                loadDailyCashFlow(target, start, end, summary.cashCollected());

        List<PaymentBreakdownItem> paymentBreakdown = buildPaymentBreakdown(summary);
        List<InvoiceDetailRow> invoices = loadInvoices(start, end);
        List<CustomerSummaryRow> customers = loadCustomers(start, end, 0);
        List<ProductPerformanceRow> products = loadProducts(start, end, 0);

        return new PeriodPerformanceReportResponse(
                "DAILY",
                target.toString(),
                summary,
                cashFlow,
                null,
                paymentBreakdown,
                List.of(),
                invoices,
                customers,
                customers.stream().limit(5).toList(),
                products,
                products.stream().limit(5).toList()
        );
    }

    // ========================= MONTHLY REPORT =========================

    @Transactional(readOnly = true)
    public PeriodPerformanceReportResponse getMonthlyReport(Integer year, Integer month) {

        LocalDate today = LocalDate.now(clock.withZone(SHOP_ZONE));

        int resolvedYear = year == null ? today.getYear() : year;
        int resolvedMonth = month == null ? today.getMonthValue() : month;

        if (resolvedMonth < 1 || resolvedMonth > 12) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Month must be between 1 and 12"
            );
        }

        YearMonth ym = YearMonth.of(resolvedYear, resolvedMonth);
        YearMonth prevYm = ym.minusMonths(1);

        OffsetDateTime start =
                ym.atDay(1).atStartOfDay(SHOP_ZONE).toOffsetDateTime();

        OffsetDateTime end =
                ym.plusMonths(1).atDay(1).atStartOfDay(SHOP_ZONE).toOffsetDateTime();

        OffsetDateTime prevStart =
                prevYm.atDay(1).atStartOfDay(SHOP_ZONE).toOffsetDateTime();

        OffsetDateTime prevEnd =
                ym.atDay(1).atStartOfDay(SHOP_ZONE).toOffsetDateTime();

        SummaryMetrics summary = loadSummary(start, end);
        SummaryMetrics prevSummary = loadSummary(prevStart, prevEnd);

        ComparisonMetrics comparison = buildComparison(
                prevYm.format(MONTH_LABEL_FMT),
                prevSummary.totalSales(),
                summary.totalSales(),
                prevSummary.grossProfit(),
                summary.grossProfit()
        );

        List<PaymentBreakdownItem> paymentBreakdown = buildPaymentBreakdown(summary);
        List<PeriodSeriesRow> dailySeries = loadDailySeriesForMonth(ym);
        List<CustomerSummaryRow> customers = loadCustomers(start, end, 0);
        List<ProductPerformanceRow> products = loadProducts(start, end, 0);

        return new PeriodPerformanceReportResponse(
                "MONTHLY",
                ym.format(MONTH_LABEL_FMT),
                summary,
                null,
                comparison,
                paymentBreakdown,
                dailySeries,
                List.of(),
                customers,
                customers.stream().limit(5).toList(),
                products,
                products.stream().limit(5).toList()
        );
    }

    // ========================= YEARLY REPORT =========================

    @Transactional(readOnly = true)
    public PeriodPerformanceReportResponse getYearlyReport(Integer year) {

        LocalDate today = LocalDate.now(clock.withZone(SHOP_ZONE));
        int resolvedYear = year == null ? today.getYear() : year;

        OffsetDateTime start =
                LocalDate.of(resolvedYear, 1, 1)
                        .atStartOfDay(SHOP_ZONE).toOffsetDateTime();

        OffsetDateTime end =
                LocalDate.of(resolvedYear + 1, 1, 1)
                        .atStartOfDay(SHOP_ZONE).toOffsetDateTime();

        OffsetDateTime prevStart =
                LocalDate.of(resolvedYear - 1, 1, 1)
                        .atStartOfDay(SHOP_ZONE).toOffsetDateTime();

        OffsetDateTime prevEnd = start;

        SummaryMetrics summary = loadSummary(start, end);
        SummaryMetrics prevSummary = loadSummary(prevStart, prevEnd);

        ComparisonMetrics comparison = buildComparison(
                String.valueOf(resolvedYear - 1),
                prevSummary.totalSales(),
                summary.totalSales(),
                prevSummary.grossProfit(),
                summary.grossProfit()
        );

        List<PaymentBreakdownItem> paymentBreakdown = buildPaymentBreakdown(summary);
        List<PeriodSeriesRow> monthlySeries = loadMonthlySeriesForYear(resolvedYear);
        List<CustomerSummaryRow> customers = loadCustomers(start, end, 0);
        List<ProductPerformanceRow> products = loadProducts(start, end, 0);

        return new PeriodPerformanceReportResponse(
                "YEARLY",
                String.valueOf(resolvedYear),
                summary,
                null,
                comparison,
                paymentBreakdown,
                monthlySeries,
                List.of(),
                customers,
                customers.stream().limit(5).toList(),
                products,
                products.stream().limit(5).toList()
        );
    }

    // ========================= DAILY CASH FLOW API =========================

    @Transactional(readOnly = true)
    public CashFlowSummary getDailyCashFlow(LocalDate date) {

        LocalDate target = date == null
                ? LocalDate.now(clock.withZone(SHOP_ZONE))
                : date;

        OffsetDateTime start =
                target.atStartOfDay(SHOP_ZONE).toOffsetDateTime();

        OffsetDateTime end =
                target.plusDays(1).atStartOfDay(SHOP_ZONE).toOffsetDateTime();

        BigDecimal cashCollected = jdbcTemplate.queryForObject("""
                SELECT COALESCE(SUM(amount), 0)
                FROM payments
                WHERE method = 'CASH'
                  AND created_at >= ?
                  AND created_at < ?
                """,
                BigDecimal.class,
                start,
                end
        );

        return loadDailyCashFlow(
                target,
                start,
                end,
                money(cashCollected)
        );
    }

    // ========================= SAVE DAILY CASH CLOSING =========================

    @Transactional
    public CashFlowSummary saveDailyCashClosing(CashFlowClosingRequest request) {

        if (request == null || request.businessDate() == null) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Business date is required"
            );
        }

        if (request.openingCashBalance() == null
                || request.openingCashBalance().signum() < 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Opening cash must be zero or greater"
            );
        }

        if (request.actualCashCount() == null
                || request.actualCashCount().signum() < 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Actual cash count must be zero or greater"
            );
        }

        String notes = request.notes() == null
                ? null
                : request.notes().trim();

        if (notes != null && notes.length() > 1000) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Notes cannot exceed 1000 characters"
            );
        }

        jdbcTemplate.update("""
                INSERT INTO daily_cash_closings (
                    business_date,
                    opening_cash_balance,
                    actual_cash_count,
                    notes,
                    updated_at
                )
                VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT (business_date)
                DO UPDATE SET
                    opening_cash_balance = EXCLUDED.opening_cash_balance,
                    actual_cash_count = EXCLUDED.actual_cash_count,
                    notes = EXCLUDED.notes,
                    updated_at = CURRENT_TIMESTAMP
                """,
                Date.valueOf(request.businessDate()),
                money(request.openingCashBalance()),
                money(request.actualCashCount()),
                notes
        );

        return getDailyCashFlow(request.businessDate());
    }

    // ========================= CASH FLOW CALCULATION =========================

    private CashFlowSummary loadDailyCashFlow(
            LocalDate businessDate,
            OffsetDateTime start,
            OffsetDateTime end,
            BigDecimal totalCashCollected
    ) {

        List<Map<String, Object>> closingRows = jdbcTemplate.queryForList("""
                SELECT opening_cash_balance, actual_cash_count, notes
                FROM daily_cash_closings
                WHERE business_date = ?
                """,
                Date.valueOf(businessDate)
        );

        boolean closingSaved = !closingRows.isEmpty();

        BigDecimal opening = closingSaved
                ? money((BigDecimal) closingRows.get(0).get("opening_cash_balance"))
                : ZERO;

        BigDecimal actual = closingSaved && closingRows.get(0).get("actual_cash_count") != null
                ? money((BigDecimal) closingRows.get(0).get("actual_cash_count"))
                : null;

        String notes = closingSaved
                ? (String) closingRows.get(0).get("notes")
                : null;

        // Cash sales made during this business date.
        BigDecimal cashSales = money(jdbcTemplate.queryForObject("""
                SELECT COALESCE(SUM(p.amount), 0)
                FROM payments p
                JOIN sales s ON s.id = p.sale_id
                WHERE p.method = 'CASH'
                  AND p.created_at >= ?
                  AND p.created_at < ?
                  AND s.created_at >= ?
                  AND s.created_at < ?
                """,
                BigDecimal.class,
                start, end, start, end
        ));

        // Actual cash refunds recorded for this date.
        BigDecimal cashRefunds = money(jdbcTemplate.queryForObject("""
                SELECT COALESCE(SUM(amount), 0)
                FROM sale_refunds
                WHERE method = 'CASH'
                  AND created_at >= ?
                  AND created_at < ?
                """,
                BigDecimal.class,
                start, end
        ));

        // Other cash collected, excluding cash sales above.
        BigDecimal cashCustomerPayments = money(totalCashCollected)
                .subtract(cashSales)
                .max(ZERO)
                .setScale(2, RoundingMode.HALF_UP);

        // Cash supplier payments.
        BigDecimal cashPurchasesPaid = money(jdbcTemplate.queryForObject("""
                SELECT COALESCE(SUM(amount), 0)
                FROM purchase_payments
                WHERE payment_method = 'CASH'
                  AND paid_at >= ?
                  AND paid_at < ?
                """,
                BigDecimal.class,
                start, end
        ));

        // Other cash expenses and recorded supplier cash refunds.
        BigDecimal otherCashExpenses = money(jdbcTemplate.queryForObject("""
                SELECT COALESCE(SUM(amount), 0)
                FROM cash_transactions
                WHERE transaction_type IN ('EXPENSE', 'SUPPLIER_REFUND')
                  AND business_date = ?
                """,
                BigDecimal.class,
                Date.valueOf(businessDate)
        ));

        // Cash deposited to bank.
        BigDecimal cashDeposits = money(jdbcTemplate.queryForObject("""
                SELECT COALESCE(SUM(amount), 0)
                FROM cash_transactions
                WHERE transaction_type = 'DEPOSIT'
                  AND business_date = ?
                """,
                BigDecimal.class,
                Date.valueOf(businessDate)
        ));

        // Cash withdrawn and added to drawer.
        BigDecimal cashWithdrawals = money(jdbcTemplate.queryForObject("""
                SELECT COALESCE(SUM(amount), 0)
                FROM cash_transactions
                WHERE transaction_type = 'WITHDRAWAL'
                  AND business_date = ?
                """,
                BigDecimal.class,
                Date.valueOf(businessDate)
        ));

        BigDecimal expected = opening
                .add(cashSales)
                .add(cashCustomerPayments)
                .add(cashWithdrawals)
                .subtract(cashRefunds)
                .subtract(cashPurchasesPaid)
                .subtract(otherCashExpenses)
                .subtract(cashDeposits)
                .setScale(2, RoundingMode.HALF_UP);

        BigDecimal variance = actual == null
                ? null
                : actual.subtract(expected).setScale(2, RoundingMode.HALF_UP);

        return new CashFlowSummary(
                businessDate,
                opening,
                cashSales,
                cashCustomerPayments,
                cashRefunds,
                cashPurchasesPaid,
                otherCashExpenses,
                cashDeposits,
                cashWithdrawals,
                expected,
                actual,
                variance,
                notes,
                closingSaved
        );
    }

    // ========================= SUMMARY =========================

    private SummaryMetrics loadSummary(OffsetDateTime start, OffsetDateTime end) {

        return jdbcTemplate.queryForObject("""
                SELECT
                    COALESCE((SELECT SUM(s.total_amount) FROM sales s WHERE s.created_at >= ? AND s.created_at < ?), 0)
                    - COALESCE((SELECT SUM(sr.total_amount) FROM sales_returns sr WHERE sr.created_at >= ? AND sr.created_at < ?), 0)
                        AS total_sales,

                    (SELECT COUNT(*) FROM sales s WHERE s.created_at >= ? AND s.created_at < ?) AS total_invoices,

                    COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.method = 'CASH' AND p.created_at >= ? AND p.created_at < ?), 0)
                        AS cash_collected,

                    COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.method = 'CARD' AND p.created_at >= ? AND p.created_at < ?), 0)
                        AS card_collected,

                    COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.method = 'BANK_TRANSFER' AND p.created_at >= ? AND p.created_at < ?), 0)
                        AS bank_collected,

                    COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.created_at >= ? AND p.created_at < ?), 0)
                        AS total_customer_payments,

                    COALESCE((
                        SELECT SUM(GREATEST(s.credit_amount - LEAST(s.credit_amount, s.returned_amount), 0))
                        FROM sales s WHERE s.created_at >= ? AND s.created_at < ?
                    ), 0) AS total_credit_sales,

                    COALESCE((SELECT SUM(s.outstanding_amount) FROM sales s WHERE s.created_at >= ? AND s.created_at < ?), 0)
                        AS outstanding_credit_generated,

                    COALESCE((SELECT SUM(pr.total_amount) FROM purchase_receipts pr WHERE pr.created_at >= ? AND pr.created_at < ?), 0)
                    - COALESCE((SELECT SUM(prt.total_amount) FROM purchase_returns prt WHERE prt.created_at >= ? AND prt.created_at < ?), 0)
                    + COALESCE((
                        SELECT SUM(ROUND(sm.quantity_change * COALESCE(sm.unit_cost, 0), 2))
                        FROM stock_movements sm
                        WHERE sm.movement_type = 'STOCK_RECEIVING' AND sm.created_at >= ? AND sm.created_at < ?
                    ), 0) AS total_purchases,

                    COALESCE((
                        SELECT SUM(pri.quantity)
                        FROM purchase_receipt_items pri
                        JOIN purchase_receipts pr ON pr.id = pri.receipt_id
                        WHERE pr.created_at >= ? AND pr.created_at < ?
                    ), 0)
                    - COALESCE((
                        SELECT SUM(prti.quantity)
                        FROM purchase_return_items prti
                        JOIN purchase_returns prt ON prt.id = prti.return_id
                        WHERE prt.created_at >= ? AND prt.created_at < ?
                    ), 0)
                    + COALESCE((
                        SELECT SUM(sm.quantity_change)
                        FROM stock_movements sm
                        WHERE sm.movement_type = 'STOCK_RECEIVING' AND sm.created_at >= ? AND sm.created_at < ?
                    ), 0) AS purchased_quantity,

                    COALESCE((SELECT SUM(sr.total_amount) FROM sales_returns sr WHERE sr.created_at >= ? AND sr.created_at < ?), 0)
                        AS sales_returns,

                    COALESCE((SELECT SUM(prt.total_amount) FROM purchase_returns prt WHERE prt.created_at >= ? AND prt.created_at < ?), 0)
                        AS purchase_returns,

                    COALESCE((
                        SELECT SUM(si.cogs_amount)
                        FROM sale_items si JOIN sales s ON s.id = si.sale_id
                        WHERE s.created_at >= ? AND s.created_at < ?
                    ), 0)
                    - COALESCE((
                        SELECT SUM(sri.cogs_reversed)
                        FROM sales_return_items sri JOIN sales_returns sr ON sr.id = sri.return_id
                        WHERE sr.created_at >= ? AND sr.created_at < ?
                    ), 0) AS cost_of_goods_sold,

                    COALESCE((
                        SELECT SUM(si.net_sales_amount - si.cogs_amount)
                        FROM sale_items si JOIN sales s ON s.id = si.sale_id
                        WHERE s.created_at >= ? AND s.created_at < ?
                    ), 0)
                    + COALESCE((
                        SELECT SUM(sri.cogs_reversed - sri.refund_amount)
                        FROM sales_return_items sri JOIN sales_returns sr ON sr.id = sri.return_id
                        WHERE sr.created_at >= ? AND sr.created_at < ?
                    ), 0) AS gross_profit
                """,
                (rs, rowNum) -> new SummaryMetrics(
                        money(rs.getBigDecimal("total_sales")),
                        rs.getLong("total_invoices"),
                        money(rs.getBigDecimal("cash_collected")),
                        money(rs.getBigDecimal("card_collected")),
                        money(rs.getBigDecimal("bank_collected")),
                        money(rs.getBigDecimal("total_customer_payments")),
                        money(rs.getBigDecimal("total_credit_sales")),
                        money(rs.getBigDecimal("outstanding_credit_generated")),
                        money(rs.getBigDecimal("total_purchases")),
                        rs.getLong("purchased_quantity"),
                        ZERO,
                        money(rs.getBigDecimal("sales_returns")),
                        money(rs.getBigDecimal("purchase_returns")),
                        money(rs.getBigDecimal("cost_of_goods_sold")),
                        money(rs.getBigDecimal("gross_profit"))
                ),
                start, end, start, end, start, end, start, end, start, end,
                start, end, start, end, start, end, start, end, start, end,
                start, end, start, end, start, end, start, end, start, end,
                start, end, start, end, start, end, start, end, start, end,
                start, end
        );
    }

    // ========================= INVOICES =========================

    private List<InvoiceDetailRow> loadInvoices(OffsetDateTime start, OffsetDateTime end) {

        return jdbcTemplate.query("""
                WITH item_profit AS (
                    SELECT si.sale_id,
                           COALESCE(SUM(si.net_sales_amount - si.cogs_amount), 0) AS sale_profit
                    FROM sale_items si
                    JOIN sales s ON s.id = si.sale_id
                    WHERE s.created_at >= ? AND s.created_at < ?
                    GROUP BY si.sale_id
                )
                SELECT s.id AS sale_id,
                       s.invoice_no,
                       s.created_at,
                       COALESCE(c.name, s.customer_name, 'Walk-in customer') AS customer_name,
                       s.sale_type,
                       COALESCE(NULLIF(TRIM(u.display_name), ''), u.username, 'Unknown') AS employee_name,
                       s.total_amount,
                       GREATEST(s.credit_amount - LEAST(s.credit_amount, s.returned_amount), 0) AS credit_amount,
                       s.paid_amount,
                       s.outstanding_amount,
                       COALESCE(ip.sale_profit, 0) AS profit_amount
                FROM sales s
                LEFT JOIN customers c ON c.id = s.customer_id
                LEFT JOIN users u ON u.id = s.created_by_user_id
                LEFT JOIN item_profit ip ON ip.sale_id = s.id
                WHERE s.created_at >= ? AND s.created_at < ?
                ORDER BY s.created_at DESC, s.id DESC
                """,
                (rs, rowNum) -> new InvoiceDetailRow(
                        rs.getLong("sale_id"),
                        rs.getString("invoice_no"),
                        rs.getObject("created_at", OffsetDateTime.class),
                        rs.getString("customer_name"),
                        rs.getString("sale_type"),
                        rs.getString("employee_name"),
                        money(rs.getBigDecimal("total_amount")),
                        money(rs.getBigDecimal("credit_amount")),
                        money(rs.getBigDecimal("paid_amount")),
                        money(rs.getBigDecimal("outstanding_amount")),
                        money(rs.getBigDecimal("profit_amount"))
                ),
                start, end, start, end
        );
    }

    // ========================= CUSTOMERS =========================

    private List<CustomerSummaryRow> loadCustomers(
            OffsetDateTime start,
            OffsetDateTime end,
            int limit
    ) {

        String limitSql = limit > 0 ? " LIMIT " + limit : "";

        return jdbcTemplate.query("""
                WITH sales_by_customer AS (
                    SELECT s.customer_id,
                           COALESCE(c.name, s.customer_name, 'Walk-in customer') AS customer_name,
                           COUNT(*) AS invoice_count,
                           COALESCE(SUM(s.total_amount - s.returned_amount), 0) AS total_sales,
                           COALESCE(SUM(GREATEST(s.credit_amount - LEAST(s.credit_amount, s.returned_amount), 0)), 0)
                               AS credit_sales,
                           COALESCE(SUM(s.outstanding_amount), 0) AS outstanding_generated
                    FROM sales s
                    LEFT JOIN customers c ON c.id = s.customer_id
                    WHERE s.created_at >= ? AND s.created_at < ?
                    GROUP BY s.customer_id, COALESCE(c.name, s.customer_name, 'Walk-in customer')
                ),
                payments_by_customer AS (
                    SELECT p.customer_id,
                           COALESCE(SUM(p.amount), 0) AS payments_collected
                    FROM payments p
                    WHERE p.customer_id IS NOT NULL
                      AND p.created_at >= ? AND p.created_at < ?
                    GROUP BY p.customer_id
                )
                SELECT sbc.customer_id,
                       sbc.customer_name,
                       sbc.invoice_count,
                       sbc.total_sales,
                       sbc.credit_sales,
                       COALESCE(pbc.payments_collected, 0) AS payments_collected,
                       sbc.outstanding_generated
                FROM sales_by_customer sbc
                LEFT JOIN payments_by_customer pbc ON pbc.customer_id = sbc.customer_id
                ORDER BY sbc.total_sales DESC, sbc.customer_name ASC
                """ + limitSql,
                (rs, rowNum) -> new CustomerSummaryRow(
                        rs.getObject("customer_id", Long.class),
                        rs.getString("customer_name"),
                        rs.getLong("invoice_count"),
                        money(rs.getBigDecimal("total_sales")),
                        money(rs.getBigDecimal("credit_sales")),
                        money(rs.getBigDecimal("payments_collected")),
                        money(rs.getBigDecimal("outstanding_generated"))
                ),
                start, end, start, end
        );
    }

    // ========================= PRODUCTS =========================

    private List<ProductPerformanceRow> loadProducts(
            OffsetDateTime start,
            OffsetDateTime end,
            int limit
    ) {

        String limitSql = limit > 0 ? " LIMIT " + limit : "";

        return jdbcTemplate.query("""
                WITH combined AS (
                    SELECT si.product_id,
                           si.quantity AS qty,
                           si.net_sales_amount AS revenue,
                           si.cogs_amount AS cogs,
                           (si.net_sales_amount - si.cogs_amount) AS profit
                    FROM sale_items si
                    JOIN sales s ON s.id = si.sale_id
                    WHERE s.created_at >= ? AND s.created_at < ?

                    UNION ALL

                    SELECT sri.product_id,
                           -sri.quantity AS qty,
                           -sri.refund_amount AS revenue,
                           -sri.cogs_reversed AS cogs,
                           (sri.cogs_reversed - sri.refund_amount) AS profit
                    FROM sales_return_items sri
                    JOIN sales_returns sr ON sr.id = sri.return_id
                    WHERE sr.created_at >= ? AND sr.created_at < ?
                )
                SELECT c.product_id,
                       p.name AS product_name,
                       p.sku,
                       COALESCE(SUM(c.qty), 0) AS quantity_sold,
                       COALESCE(SUM(c.revenue), 0) AS revenue,
                       COALESCE(SUM(c.cogs), 0) AS cogs,
                       COALESCE(SUM(c.profit), 0) AS profit
                FROM combined c
                JOIN products p ON p.id = c.product_id
                GROUP BY c.product_id, p.name, p.sku
                HAVING COALESCE(SUM(c.qty), 0) <> 0
                    OR COALESCE(SUM(c.revenue), 0) <> 0
                ORDER BY revenue DESC, quantity_sold DESC
                """ + limitSql,
                (rs, rowNum) -> new ProductPerformanceRow(
                        rs.getLong("product_id"),
                        rs.getString("product_name"),
                        rs.getString("sku"),
                        rs.getLong("quantity_sold"),
                        money(rs.getBigDecimal("revenue")),
                        money(rs.getBigDecimal("cogs")),
                        money(rs.getBigDecimal("profit"))
                ),
                start, end, start, end
        );
    }

    // ========================= MONTHLY DAILY SERIES =========================

    private List<PeriodSeriesRow> loadDailySeriesForMonth(YearMonth ym) {

        LocalDate firstDay = ym.atDay(1);
        LocalDate lastDay = ym.atEndOfMonth();

        OffsetDateTime start =
                firstDay.atStartOfDay(SHOP_ZONE).toOffsetDateTime();

        OffsetDateTime end =
                lastDay.plusDays(1).atStartOfDay(SHOP_ZONE).toOffsetDateTime();

        return jdbcTemplate.query("""
                WITH days AS (
                    SELECT generate_series(?::date, ?::date, INTERVAL '1 day')::date AS d
                ),
                sales_agg AS (
                    SELECT (s.created_at AT TIME ZONE 'Asia/Colombo')::date AS d,
                           COUNT(*) AS invoice_count,
                           COALESCE(SUM(s.total_amount), 0) AS gross_sales,
                           COALESCE(SUM(GREATEST(s.credit_amount - LEAST(s.credit_amount, s.returned_amount), 0)), 0)
                               AS credit_sales
                    FROM sales s
                    WHERE s.created_at >= ? AND s.created_at < ?
                    GROUP BY 1
                ),
                returns_agg AS (
                    SELECT (sr.created_at AT TIME ZONE 'Asia/Colombo')::date AS d,
                           COALESCE(SUM(sr.total_amount), 0) AS total_returns
                    FROM sales_returns sr
                    WHERE sr.created_at >= ? AND sr.created_at < ?
                    GROUP BY 1
                ),
                profit_sales_agg AS (
                    SELECT (s.created_at AT TIME ZONE 'Asia/Colombo')::date AS d,
                           COALESCE(SUM(si.cogs_amount), 0) AS cogs,
                           COALESCE(SUM(si.net_sales_amount - si.cogs_amount), 0) AS gross_profit
                    FROM sale_items si
                    JOIN sales s ON s.id = si.sale_id
                    WHERE s.created_at >= ? AND s.created_at < ?
                    GROUP BY 1
                ),
                profit_returns_agg AS (
                    SELECT (sr.created_at AT TIME ZONE 'Asia/Colombo')::date AS d,
                           COALESCE(SUM(sri.cogs_reversed), 0) AS cogs_reversed,
                           COALESCE(SUM(sri.cogs_reversed - sri.refund_amount), 0) AS return_profit_adj
                    FROM sales_return_items sri
                    JOIN sales_returns sr ON sr.id = sri.return_id
                    WHERE sr.created_at >= ? AND sr.created_at < ?
                    GROUP BY 1
                ),
                purchases_agg AS (
                    SELECT d, SUM(amount) AS total_purchases
                    FROM (
                        SELECT (pr.created_at AT TIME ZONE 'Asia/Colombo')::date AS d,
                               pr.total_amount AS amount
                        FROM purchase_receipts pr
                        WHERE pr.created_at >= ? AND pr.created_at < ?

                        UNION ALL

                        SELECT (prt.created_at AT TIME ZONE 'Asia/Colombo')::date AS d,
                               -prt.total_amount AS amount
                        FROM purchase_returns prt
                        WHERE prt.created_at >= ? AND prt.created_at < ?

                        UNION ALL

                        SELECT (sm.created_at AT TIME ZONE 'Asia/Colombo')::date AS d,
                               ROUND(sm.quantity_change * COALESCE(sm.unit_cost, 0), 2) AS amount
                        FROM stock_movements sm
                        WHERE sm.movement_type = 'STOCK_RECEIVING'
                          AND sm.created_at >= ? AND sm.created_at < ?
                    ) p_rows
                    GROUP BY 1
                )
                SELECT days.d,
                       COALESCE(sa.invoice_count, 0) AS invoice_count,
                       COALESCE(sa.gross_sales, 0) - COALESCE(ra.total_returns, 0) AS total_sales,
                       COALESCE(sa.credit_sales, 0) AS credit_sales,
                       COALESCE(pa.total_purchases, 0) AS purchases,
                       COALESCE(psa.cogs, 0) - COALESCE(pra.cogs_reversed, 0) AS cogs,
                       COALESCE(psa.gross_profit, 0) + COALESCE(pra.return_profit_adj, 0) AS gross_profit
                FROM days
                LEFT JOIN sales_agg sa ON sa.d = days.d
                LEFT JOIN returns_agg ra ON ra.d = days.d
                LEFT JOIN profit_sales_agg psa ON psa.d = days.d
                LEFT JOIN profit_returns_agg pra ON pra.d = days.d
                LEFT JOIN purchases_agg pa ON pa.d = days.d
                ORDER BY days.d ASC
                """,
                (rs, rowNum) -> {
                    LocalDate d = rs.getDate("d").toLocalDate();

                    BigDecimal totalSales = money(rs.getBigDecimal("total_sales"));
                    BigDecimal creditSales = money(rs.getBigDecimal("credit_sales"));

                    BigDecimal cashSales = totalSales
                            .subtract(creditSales)
                            .max(ZERO)
                            .setScale(2, RoundingMode.HALF_UP);

                    return new PeriodSeriesRow(
                            d.toString(),
                            String.valueOf(d.getDayOfMonth()),
                            rs.getLong("invoice_count"),
                            totalSales,
                            cashSales,
                            creditSales,
                            money(rs.getBigDecimal("purchases")),
                            money(rs.getBigDecimal("cogs")),
                            money(rs.getBigDecimal("gross_profit"))
                    );
                },
                Date.valueOf(firstDay), Date.valueOf(lastDay),
                start, end, start, end, start, end, start, end,
                start, end, start, end, start, end
        );
    }

    // ========================= YEARLY MONTHLY SERIES =========================

    private List<PeriodSeriesRow> loadMonthlySeriesForYear(int year) {

        LocalDate firstMonth = LocalDate.of(year, 1, 1);
        LocalDate lastMonth = LocalDate.of(year, 12, 1);

        OffsetDateTime start =
                firstMonth.atStartOfDay(SHOP_ZONE).toOffsetDateTime();

        OffsetDateTime end =
                LocalDate.of(year + 1, 1, 1)
                        .atStartOfDay(SHOP_ZONE).toOffsetDateTime();

        return jdbcTemplate.query("""
                WITH months AS (
                    SELECT generate_series(?::date, ?::date, INTERVAL '1 month')::date AS m
                ),
                sales_agg AS (
                    SELECT date_trunc('month', s.created_at AT TIME ZONE 'Asia/Colombo')::date AS m,
                           COUNT(*) AS invoice_count,
                           COALESCE(SUM(s.total_amount), 0) AS gross_sales,
                           COALESCE(SUM(GREATEST(s.credit_amount - LEAST(s.credit_amount, s.returned_amount), 0)), 0)
                               AS credit_sales
                    FROM sales s
                    WHERE s.created_at >= ? AND s.created_at < ?
                    GROUP BY 1
                ),
                returns_agg AS (
                    SELECT date_trunc('month', sr.created_at AT TIME ZONE 'Asia/Colombo')::date AS m,
                           COALESCE(SUM(sr.total_amount), 0) AS total_returns
                    FROM sales_returns sr
                    WHERE sr.created_at >= ? AND sr.created_at < ?
                    GROUP BY 1
                ),
                profit_sales_agg AS (
                    SELECT date_trunc('month', s.created_at AT TIME ZONE 'Asia/Colombo')::date AS m,
                           COALESCE(SUM(si.cogs_amount), 0) AS cogs,
                           COALESCE(SUM(si.net_sales_amount - si.cogs_amount), 0) AS gross_profit
                    FROM sale_items si
                    JOIN sales s ON s.id = si.sale_id
                    WHERE s.created_at >= ? AND s.created_at < ?
                    GROUP BY 1
                ),
                profit_returns_agg AS (
                    SELECT date_trunc('month', sr.created_at AT TIME ZONE 'Asia/Colombo')::date AS m,
                           COALESCE(SUM(sri.cogs_reversed), 0) AS cogs_reversed,
                           COALESCE(SUM(sri.cogs_reversed - sri.refund_amount), 0) AS return_profit_adj
                    FROM sales_return_items sri
                    JOIN sales_returns sr ON sr.id = sri.return_id
                    WHERE sr.created_at >= ? AND sr.created_at < ?
                    GROUP BY 1
                ),
                purchases_agg AS (
                    SELECT m, SUM(amount) AS total_purchases
                    FROM (
                        SELECT date_trunc('month', pr.created_at AT TIME ZONE 'Asia/Colombo')::date AS m,
                               pr.total_amount AS amount
                        FROM purchase_receipts pr
                        WHERE pr.created_at >= ? AND pr.created_at < ?

                        UNION ALL

                        SELECT date_trunc('month', prt.created_at AT TIME ZONE 'Asia/Colombo')::date AS m,
                               -prt.total_amount AS amount
                        FROM purchase_returns prt
                        WHERE prt.created_at >= ? AND prt.created_at < ?

                        UNION ALL

                        SELECT date_trunc('month', sm.created_at AT TIME ZONE 'Asia/Colombo')::date AS m,
                               ROUND(sm.quantity_change * COALESCE(sm.unit_cost, 0), 2) AS amount
                        FROM stock_movements sm
                        WHERE sm.movement_type = 'STOCK_RECEIVING'
                          AND sm.created_at >= ? AND sm.created_at < ?
                    ) p_rows
                    GROUP BY 1
                )
                SELECT months.m,
                       COALESCE(sa.invoice_count, 0) AS invoice_count,
                       COALESCE(sa.gross_sales, 0) - COALESCE(ra.total_returns, 0) AS total_sales,
                       COALESCE(sa.credit_sales, 0) AS credit_sales,
                       COALESCE(pa.total_purchases, 0) AS purchases,
                       COALESCE(psa.cogs, 0) - COALESCE(pra.cogs_reversed, 0) AS cogs,
                       COALESCE(psa.gross_profit, 0) + COALESCE(pra.return_profit_adj, 0) AS gross_profit
                FROM months
                LEFT JOIN sales_agg sa ON sa.m = months.m
                LEFT JOIN returns_agg ra ON ra.m = months.m
                LEFT JOIN profit_sales_agg psa ON psa.m = months.m
                LEFT JOIN profit_returns_agg pra ON pra.m = months.m
                LEFT JOIN purchases_agg pa ON pa.m = months.m
                ORDER BY months.m ASC
                """,
                (rs, rowNum) -> {
                    YearMonth ym = YearMonth.from(rs.getDate("m").toLocalDate());

                    BigDecimal totalSales = money(rs.getBigDecimal("total_sales"));
                    BigDecimal creditSales = money(rs.getBigDecimal("credit_sales"));

                    BigDecimal cashSales = totalSales
                            .subtract(creditSales)
                            .max(ZERO)
                            .setScale(2, RoundingMode.HALF_UP);

                    return new PeriodSeriesRow(
                            ym.toString(),
                            ym.format(SHORT_MONTH_FMT),
                            rs.getLong("invoice_count"),
                            totalSales,
                            cashSales,
                            creditSales,
                            money(rs.getBigDecimal("purchases")),
                            money(rs.getBigDecimal("cogs")),
                            money(rs.getBigDecimal("gross_profit"))
                    );
                },
                Date.valueOf(firstMonth), Date.valueOf(lastMonth),
                start, end, start, end, start, end, start, end,
                start, end, start, end, start, end
        );
    }

    // ========================= COMPARISON =========================

    private ComparisonMetrics buildComparison(
            String previousPeriodLabel,
            BigDecimal prevSales,
            BigDecimal currSales,
            BigDecimal prevProfit,
            BigDecimal currProfit
    ) {

        BigDecimal salesDelta =
                currSales.subtract(prevSales).setScale(2, RoundingMode.HALF_UP);

        BigDecimal profitDelta =
                currProfit.subtract(prevProfit).setScale(2, RoundingMode.HALF_UP);

        return new ComparisonMetrics(
                previousPeriodLabel,
                prevSales,
                salesDelta,
                deltaPercent(prevSales, salesDelta),
                prevProfit,
                profitDelta,
                deltaPercent(prevProfit, profitDelta)
        );
    }

    private BigDecimal deltaPercent(BigDecimal base, BigDecimal delta) {

        if (base == null || base.signum() == 0) {
            return ZERO;
        }

        return delta.multiply(new BigDecimal("100"))
                .divide(base.abs(), 2, RoundingMode.HALF_UP);
    }

    // ========================= PAYMENT BREAKDOWN =========================

    private List<PaymentBreakdownItem> buildPaymentBreakdown(SummaryMetrics summary) {

        List<PaymentBreakdownItem> list = new ArrayList<>(3);

        list.add(new PaymentBreakdownItem("Cash", summary.cashCollected()));
        list.add(new PaymentBreakdownItem("Card", summary.cardCollected()));
        list.add(new PaymentBreakdownItem("Bank Transfer", summary.bankCollected()));

        return list;
    }

    // ========================= MONEY HELPER =========================

    private BigDecimal money(BigDecimal value) {
        return value == null
                ? ZERO
                : value.setScale(2, RoundingMode.HALF_UP);
    }
}
