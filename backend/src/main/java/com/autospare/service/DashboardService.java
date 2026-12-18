package com.autospare.service;

import com.autospare.dto.dashboard.DashboardSummaryResponse;
import com.autospare.dto.dashboard.LowStockAlertResponse;
import com.autospare.dto.dashboard.MonthlyPerformanceResponse;
import com.autospare.dto.dashboard.PaymentMethodSummaryResponse;
import com.autospare.dto.dashboard.TopSellingProductResponse;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Date;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Locale;

@Service
public class DashboardService {
    private static final ZoneId SHOP_ZONE = ZoneId.of("Asia/Colombo");
    private static final DateTimeFormatter MONTH_LABEL_FORMAT =
            DateTimeFormatter.ofPattern("MMM yyyy", Locale.ENGLISH);

    private final JdbcTemplate jdbcTemplate;

    public DashboardService(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Transactional(readOnly = true)
    public DashboardSummaryResponse summary() {
        return summary(null);
    }

    @Transactional(readOnly = true)
    public DashboardSummaryResponse summary(String monthParam) {
        YearMonth selectedMonth = parseMonth(monthParam);
        OffsetDateTime monthStart = selectedMonth.atDay(1).atStartOfDay(SHOP_ZONE).toOffsetDateTime();
        OffsetDateTime monthEnd = selectedMonth.plusMonths(1).atDay(1).atStartOfDay(SHOP_ZONE).toOffsetDateTime();

        SummaryTotals totals = jdbcTemplate.queryForObject("""
                SELECT
                    COALESCE((
                        SELECT SUM(s.total_amount)
                        FROM sales s
                        WHERE (s.created_at AT TIME ZONE 'Asia/Colombo')::date
                            = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Colombo')::date
                    ), 0) - COALESCE((
                        SELECT SUM(sr.total_amount)
                        FROM sales_returns sr
                        WHERE (sr.created_at AT TIME ZONE 'Asia/Colombo')::date
                            = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Colombo')::date
                    ), 0) AS sales_today,
                    COALESCE((
                        SELECT SUM(si.net_sales_amount - si.cogs_amount)
                        FROM sale_items si
                        JOIN sales s ON s.id = si.sale_id
                        WHERE (s.created_at AT TIME ZONE 'Asia/Colombo')::date
                            = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Colombo')::date
                    ), 0) + COALESCE((
                        SELECT SUM(sri.cogs_reversed - sri.refund_amount)
                        FROM sales_return_items sri
                        JOIN sales_returns sr ON sr.id = sri.return_id
                        WHERE (sr.created_at AT TIME ZONE 'Asia/Colombo')::date
                            = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Colombo')::date
                    ), 0) AS profit_today,
                    (SELECT COUNT(*) FROM products WHERE active = TRUE) AS total_products,
                    COALESCE((
                        SELECT SUM(GREATEST(s.credit_amount - LEAST(s.credit_amount, s.returned_amount), 0))
                        FROM sales s
                    ), 0) AS total_credit_sales,
                    COALESCE((SELECT SUM(amount) FROM payments), 0) AS payments_received,
                    COALESCE((SELECT SUM(outstanding_balance) FROM customers), 0)
                    + COALESCE((
                        SELECT SUM(outstanding_amount) FROM sales WHERE customer_id IS NULL
                    ), 0) AS outstanding_balance,
                    COALESCE((
                        SELECT SUM(s.total_amount)
                        FROM sales s
                        WHERE s.created_at >= ? AND s.created_at < ?
                    ), 0) - COALESCE((
                        SELECT SUM(sr.total_amount)
                        FROM sales_returns sr
                        WHERE sr.created_at >= ? AND sr.created_at < ?
                    ), 0) AS sales_this_month,
                    COALESCE((
                        SELECT SUM(si.net_sales_amount - si.cogs_amount)
                        FROM sale_items si
                        JOIN sales s ON s.id = si.sale_id
                        WHERE s.created_at >= ? AND s.created_at < ?
                    ), 0) + COALESCE((
                        SELECT SUM(sri.cogs_reversed - sri.refund_amount)
                        FROM sales_return_items sri
                        JOIN sales_returns sr ON sr.id = sri.return_id
                        WHERE sr.created_at >= ? AND sr.created_at < ?
                    ), 0) AS profit_this_month,
                    (
                        SELECT COUNT(*)
                        FROM sales s
                        WHERE s.created_at >= ? AND s.created_at < ?
                    ) AS invoices_this_month,
                    COALESCE((
                        SELECT SUM(pr.total_amount)
                        FROM purchase_receipts pr
                        WHERE pr.created_at >= ? AND pr.created_at < ?
                    ), 0) - COALESCE((
                        SELECT SUM(prt.total_amount)
                        FROM purchase_returns prt
                        WHERE prt.created_at >= ? AND prt.created_at < ?
                    ), 0) + COALESCE((
                        SELECT SUM(ROUND(sm.quantity_change * COALESCE(sm.unit_cost, 0), 2))
                        FROM stock_movements sm
                        WHERE sm.movement_type = 'STOCK_RECEIVING'
                          AND sm.created_at >= ? AND sm.created_at < ?
                    ), 0) AS purchases_this_month,
                    COALESCE((
                        SELECT SUM(p.amount)
                        FROM payments p
                        WHERE p.created_at >= ? AND p.created_at < ?
                    ), 0) AS payments_this_month,
                    (
                        SELECT COUNT(*)
                        FROM products p
                        JOIN inventory i ON i.product_id = p.id
                        WHERE p.active = TRUE AND i.quantity_on_hand <= p.minimum_stock
                    ) AS low_stock_count,
                    COALESCE((
                        SELECT SUM(i.quantity_on_hand * i.average_unit_cost)
                        FROM products p
                        JOIN inventory i ON i.product_id = p.id
                        WHERE p.active = TRUE
                    ), 0) AS total_inventory_value
                """,
                (rs, rowNum) -> new SummaryTotals(
                        money(rs.getBigDecimal("sales_today")),
                        money(rs.getBigDecimal("profit_today")),
                        rs.getLong("total_products"),
                        money(rs.getBigDecimal("total_credit_sales")),
                        money(rs.getBigDecimal("payments_received")),
                        money(rs.getBigDecimal("outstanding_balance")),
                        money(rs.getBigDecimal("sales_this_month")),
                        money(rs.getBigDecimal("profit_this_month")),
                        rs.getLong("invoices_this_month"),
                        money(rs.getBigDecimal("purchases_this_month")),
                        money(rs.getBigDecimal("payments_this_month")),
                        rs.getLong("low_stock_count"),
                        money(rs.getBigDecimal("total_inventory_value"))
                ),
                monthStart, monthEnd,
                monthStart, monthEnd,
                monthStart, monthEnd,
                monthStart, monthEnd,
                monthStart, monthEnd,
                monthStart, monthEnd,
                monthStart, monthEnd,
                monthStart, monthEnd,
                monthStart, monthEnd
        );

        List<MonthlyPerformanceResponse> monthlyTrend = loadMonthlyTrend(selectedMonth);
        List<TopSellingProductResponse> topProducts = loadTopProducts(monthStart, monthEnd);
        List<LowStockAlertResponse> lowStockItems = loadLowStockAlerts();
        List<PaymentMethodSummaryResponse> paymentBreakdown = loadPaymentBreakdown(monthStart, monthEnd);

        return new DashboardSummaryResponse(
                totals.salesToday(),
                totals.profitToday(),
                totals.totalProducts(),
                totals.totalCreditSales(),
                totals.paymentsReceived(),
                totals.outstandingBalance(),
                selectedMonth.toString(),
                totals.salesThisMonth(),
                totals.profitThisMonth(),
                totals.invoicesThisMonth(),
                totals.purchasesThisMonth(),
                totals.paymentsThisMonth(),
                totals.lowStockCount(),
                totals.totalInventoryValue(),
                monthlyTrend,
                topProducts,
                lowStockItems,
                paymentBreakdown
        );
    }

    private List<MonthlyPerformanceResponse> loadMonthlyTrend(YearMonth selectedMonth) {
        LocalDate firstMonth = selectedMonth.minusMonths(5).atDay(1);
        LocalDate lastMonth = selectedMonth.atDay(1);

        return jdbcTemplate.query("""
                WITH months AS (
                    SELECT gs::date AS month_start,
                           (gs::date + INTERVAL '1 month')::date AS month_end
                    FROM generate_series(?::date, ?::date, INTERVAL '1 month') AS gs
                ),
                sales_agg AS (
                    SELECT date_trunc('month', s.created_at AT TIME ZONE 'Asia/Colombo')::date AS m,
                           COUNT(*) AS invoice_count,
                           COALESCE(SUM(s.total_amount), 0) AS gross_sales
                    FROM sales s
                    WHERE (s.created_at AT TIME ZONE 'Asia/Colombo')::date >= ?::date
                      AND (s.created_at AT TIME ZONE 'Asia/Colombo')::date < (?::date + INTERVAL '1 month')::date
                    GROUP BY 1
                ),
                returns_agg AS (
                    SELECT date_trunc('month', sr.created_at AT TIME ZONE 'Asia/Colombo')::date AS m,
                           COALESCE(SUM(sr.total_amount), 0) AS total_returns
                    FROM sales_returns sr
                    WHERE (sr.created_at AT TIME ZONE 'Asia/Colombo')::date >= ?::date
                      AND (sr.created_at AT TIME ZONE 'Asia/Colombo')::date < (?::date + INTERVAL '1 month')::date
                    GROUP BY 1
                ),
                profit_sales_agg AS (
                    SELECT date_trunc('month', s.created_at AT TIME ZONE 'Asia/Colombo')::date AS m,
                           COALESCE(SUM(si.net_sales_amount - si.cogs_amount), 0) AS gross_profit
                    FROM sale_items si
                    JOIN sales s ON s.id = si.sale_id
                    WHERE (s.created_at AT TIME ZONE 'Asia/Colombo')::date >= ?::date
                      AND (s.created_at AT TIME ZONE 'Asia/Colombo')::date < (?::date + INTERVAL '1 month')::date
                    GROUP BY 1
                ),
                profit_returns_agg AS (
                    SELECT date_trunc('month', sr.created_at AT TIME ZONE 'Asia/Colombo')::date AS m,
                           COALESCE(SUM(sri.cogs_reversed - sri.refund_amount), 0) AS return_profit_adj
                    FROM sales_return_items sri
                    JOIN sales_returns sr ON sr.id = sri.return_id
                    WHERE (sr.created_at AT TIME ZONE 'Asia/Colombo')::date >= ?::date
                      AND (sr.created_at AT TIME ZONE 'Asia/Colombo')::date < (?::date + INTERVAL '1 month')::date
                    GROUP BY 1
                ),
                purchases_agg AS (
                    SELECT m, SUM(amount) AS total_purchases
                    FROM (
                        SELECT date_trunc('month', pr.created_at AT TIME ZONE 'Asia/Colombo')::date AS m,
                               pr.total_amount AS amount
                        FROM purchase_receipts pr
                        WHERE (pr.created_at AT TIME ZONE 'Asia/Colombo')::date >= ?::date
                          AND (pr.created_at AT TIME ZONE 'Asia/Colombo')::date < (?::date + INTERVAL '1 month')::date
                        UNION ALL
                        SELECT date_trunc('month', prt.created_at AT TIME ZONE 'Asia/Colombo')::date AS m,
                               -prt.total_amount AS amount
                        FROM purchase_returns prt
                        WHERE (prt.created_at AT TIME ZONE 'Asia/Colombo')::date >= ?::date
                          AND (prt.created_at AT TIME ZONE 'Asia/Colombo')::date < (?::date + INTERVAL '1 month')::date
                        UNION ALL
                        SELECT date_trunc('month', sm.created_at AT TIME ZONE 'Asia/Colombo')::date AS m,
                               ROUND(sm.quantity_change * COALESCE(sm.unit_cost, 0), 2) AS amount
                        FROM stock_movements sm
                        WHERE sm.movement_type = 'STOCK_RECEIVING'
                          AND (sm.created_at AT TIME ZONE 'Asia/Colombo')::date >= ?::date
                          AND (sm.created_at AT TIME ZONE 'Asia/Colombo')::date < (?::date + INTERVAL '1 month')::date
                    ) p_rows
                    GROUP BY 1
                ),
                payments_agg AS (
                    SELECT date_trunc('month', p.created_at AT TIME ZONE 'Asia/Colombo')::date AS m,
                           COALESCE(SUM(p.amount), 0) AS total_payments
                    FROM payments p
                    WHERE (p.created_at AT TIME ZONE 'Asia/Colombo')::date >= ?::date
                      AND (p.created_at AT TIME ZONE 'Asia/Colombo')::date < (?::date + INTERVAL '1 month')::date
                    GROUP BY 1
                )
                SELECT months.month_start,
                       COALESCE(sa.invoice_count, 0) AS invoice_count,
                       COALESCE(sa.gross_sales, 0) - COALESCE(ra.total_returns, 0) AS net_sales,
                       COALESCE(psa.gross_profit, 0) + COALESCE(pra.return_profit_adj, 0) AS net_profit,
                       COALESCE(pua.total_purchases, 0) AS net_purchases,
                       COALESCE(pya.total_payments, 0) AS total_payments
                FROM months
                LEFT JOIN sales_agg sa ON sa.m = months.month_start
                LEFT JOIN returns_agg ra ON ra.m = months.month_start
                LEFT JOIN profit_sales_agg psa ON psa.m = months.month_start
                LEFT JOIN profit_returns_agg pra ON pra.m = months.month_start
                LEFT JOIN purchases_agg pua ON pua.m = months.month_start
                LEFT JOIN payments_agg pya ON pya.m = months.month_start
                ORDER BY months.month_start ASC
                """,
                (rs, rowNum) -> {
                    YearMonth ym = YearMonth.from(rs.getDate("month_start").toLocalDate());
                    return new MonthlyPerformanceResponse(
                            ym.toString(),
                            ym.format(MONTH_LABEL_FORMAT),
                            rs.getLong("invoice_count"),
                            money(rs.getBigDecimal("net_sales")),
                            money(rs.getBigDecimal("net_profit")),
                            money(rs.getBigDecimal("net_purchases")),
                            money(rs.getBigDecimal("total_payments"))
                    );
                },
                Date.valueOf(firstMonth), Date.valueOf(lastMonth),
                Date.valueOf(firstMonth), Date.valueOf(lastMonth),
                Date.valueOf(firstMonth), Date.valueOf(lastMonth),
                Date.valueOf(firstMonth), Date.valueOf(lastMonth),
                Date.valueOf(firstMonth), Date.valueOf(lastMonth),
                Date.valueOf(firstMonth), Date.valueOf(lastMonth),
                Date.valueOf(firstMonth), Date.valueOf(lastMonth),
                Date.valueOf(firstMonth), Date.valueOf(lastMonth),
                Date.valueOf(firstMonth), Date.valueOf(lastMonth)
        );
    }

    private List<TopSellingProductResponse> loadTopProducts(OffsetDateTime monthStart, OffsetDateTime monthEnd) {
        return jdbcTemplate.query("""
                WITH combined AS (
                    SELECT si.product_id,
                           si.quantity AS qty,
                           si.net_sales_amount AS revenue,
                           (si.net_sales_amount - si.cogs_amount) AS profit
                    FROM sale_items si
                    JOIN sales s ON s.id = si.sale_id
                    WHERE s.created_at >= ? AND s.created_at < ?
                    UNION ALL
                    SELECT sri.product_id,
                           -sri.quantity AS qty,
                           -sri.refund_amount AS revenue,
                           (sri.cogs_reversed - sri.refund_amount) AS profit
                    FROM sales_return_items sri
                    JOIN sales_returns sr ON sr.id = sri.return_id
                    WHERE sr.created_at >= ? AND sr.created_at < ?
                )
                SELECT c.product_id,
                       p.name AS product_name,
                       p.sku,
                       COALESCE(SUM(c.qty), 0) AS units_sold,
                       COALESCE(SUM(c.revenue), 0) AS revenue,
                       COALESCE(SUM(c.profit), 0) AS profit
                FROM combined c
                JOIN products p ON p.id = c.product_id
                GROUP BY c.product_id, p.name, p.sku
                HAVING COALESCE(SUM(c.qty), 0) > 0 OR COALESCE(SUM(c.revenue), 0) > 0
                ORDER BY revenue DESC, units_sold DESC
                LIMIT 5
                """,
                (rs, rowNum) -> new TopSellingProductResponse(
                        rs.getLong("product_id"),
                        rs.getString("product_name"),
                        rs.getString("sku"),
                        rs.getLong("units_sold"),
                        money(rs.getBigDecimal("revenue")),
                        money(rs.getBigDecimal("profit"))
                ),
                monthStart, monthEnd,
                monthStart, monthEnd
        );
    }

    private List<LowStockAlertResponse> loadLowStockAlerts() {
        return jdbcTemplate.query("""
                SELECT p.id, p.name, p.sku, i.quantity_on_hand, p.minimum_stock, p.unit
                FROM products p
                JOIN inventory i ON i.product_id = p.id
                WHERE p.active = TRUE
                  AND i.quantity_on_hand <= p.minimum_stock
                ORDER BY (p.minimum_stock - i.quantity_on_hand) DESC, i.quantity_on_hand ASC, p.name ASC
                LIMIT 6
                """,
                (rs, rowNum) -> new LowStockAlertResponse(
                        rs.getLong("id"),
                        rs.getString("name"),
                        rs.getString("sku"),
                        rs.getInt("quantity_on_hand"),
                        rs.getInt("minimum_stock"),
                        rs.getString("unit")
                )
        );
    }

    private List<PaymentMethodSummaryResponse> loadPaymentBreakdown(OffsetDateTime monthStart, OffsetDateTime monthEnd) {
        return jdbcTemplate.query("""
                SELECT p.method, COALESCE(SUM(p.amount), 0) AS total_amount
                FROM payments p
                WHERE p.created_at >= ? AND p.created_at < ?
                GROUP BY p.method
                ORDER BY total_amount DESC, p.method ASC
                """,
                (rs, rowNum) -> new PaymentMethodSummaryResponse(
                        rs.getString("method"),
                        money(rs.getBigDecimal("total_amount"))
                ),
                monthStart, monthEnd
        );
    }

    private YearMonth parseMonth(String monthParam) {
        if (monthParam == null || monthParam.isBlank()) {
            return YearMonth.now(SHOP_ZONE);
        }
        try {
            return YearMonth.parse(monthParam.trim());
        } catch (DateTimeParseException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid month format. Use YYYY-MM.");
        }
    }

    private BigDecimal money(BigDecimal value) {
        return value == null ? BigDecimal.ZERO.setScale(2) : value.setScale(2, RoundingMode.HALF_UP);
    }

    private record SummaryTotals(
            BigDecimal salesToday,
            BigDecimal profitToday,
            long totalProducts,
            BigDecimal totalCreditSales,
            BigDecimal paymentsReceived,
            BigDecimal outstandingBalance,
            BigDecimal salesThisMonth,
            BigDecimal profitThisMonth,
            long invoicesThisMonth,
            BigDecimal purchasesThisMonth,
            BigDecimal paymentsThisMonth,
            long lowStockCount,
            BigDecimal totalInventoryValue
    ) {
    }
}
