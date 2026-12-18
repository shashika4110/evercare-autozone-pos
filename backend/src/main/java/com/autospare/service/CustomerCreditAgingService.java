package com.autospare.service;

import com.autospare.dto.customers.CreditAgingCategory;
import com.autospare.dto.customers.CreditAgingInvoiceResponse;
import com.autospare.dto.customers.CreditAgingSummaryResponse;
import com.autospare.dto.customers.CustomerCreditAgingRowResponse;
import com.autospare.dto.customers.OverdueNotificationListResponse;
import com.autospare.dto.customers.OverdueNotificationResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

@Service
public class CustomerCreditAgingService {
    private static final ZoneId SHOP_ZONE = ZoneId.of("Asia/Colombo");
    private static final int OVERDUE_THRESHOLD_DAYS = 60;

    private final JdbcTemplate jdbcTemplate;
    private final Clock clock;

    @Autowired
    public CustomerCreditAgingService(JdbcTemplate jdbcTemplate) {
        this(jdbcTemplate, Clock.system(SHOP_ZONE));
    }

    public CustomerCreditAgingService(JdbcTemplate jdbcTemplate, Clock clock) {
        this.jdbcTemplate = jdbcTemplate;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public CreditAgingSummaryResponse summary() {
        List<UnpaidInvoiceRow> rows = fetchUnpaidInvoices(null);
        LocalDate today = currentShopDate();

        BigDecimal normal = BigDecimal.ZERO;
        BigDecimal warning = BigDecimal.ZERO;
        BigDecimal overdue = BigDecimal.ZERO;
        Set<Long> overdueCustomerIds = new HashSet<>();
        long overdueTransactionCount = 0;

        for (UnpaidInvoiceRow row : rows) {
            long days = computeDaysOverdue(row.createdAt(), today);
            CreditAgingCategory category = CreditAgingCategory.fromDays(days);
            BigDecimal amount = row.outstandingAmount();
            switch (category) {
                case NORMAL -> normal = normal.add(amount);
                case WARNING -> warning = warning.add(amount);
                case OVERDUE -> {
                    overdue = overdue.add(amount);
                    overdueCustomerIds.add(row.customerId());
                    overdueTransactionCount++;
                }
            }
        }

        BigDecimal total = normal.add(warning).add(overdue).setScale(2, RoundingMode.HALF_UP);
        return new CreditAgingSummaryResponse(
                total,
                normal.setScale(2, RoundingMode.HALF_UP),
                warning.setScale(2, RoundingMode.HALF_UP),
                overdue.setScale(2, RoundingMode.HALF_UP),
                overdueCustomerIds.size(),
                overdueTransactionCount
        );
    }

    @Transactional(readOnly = true)
    public List<CustomerCreditAgingRowResponse> listCustomers(
            String filter,
            String search,
            String sortBy,
            String sortDir
    ) {
        List<UnpaidInvoiceRow> rows = fetchUnpaidInvoices(null);
        LocalDate today = currentShopDate();

        Map<Long, CustomerAccumulator> grouped = new LinkedHashMap<>();
        for (UnpaidInvoiceRow row : rows) {
            long days = computeDaysOverdue(row.createdAt(), today);
            CreditAgingCategory category = CreditAgingCategory.fromDays(days);
            CreditAgingInvoiceResponse invoice = new CreditAgingInvoiceResponse(
                    row.saleId(),
                    row.invoiceNo(),
                    row.createdAt(),
                    row.totalAmount(),
                    row.paidAmount(),
                    row.outstandingAmount(),
                    days,
                    category
            );
            grouped.computeIfAbsent(row.customerId(), ignored -> new CustomerAccumulator(
                    row.customerId(),
                    row.customerName(),
                    row.customerPhone()
            )).addInvoice(invoice);
        }

        String normalizedFilter = filter == null ? "ALL" : filter.trim().toUpperCase(Locale.ROOT);
        String normalizedSearch = search == null ? "" : search.trim().toLowerCase(Locale.ROOT);
        boolean ascending = "ASC".equalsIgnoreCase(sortDir);

        List<CustomerCreditAgingRowResponse> result = grouped.values().stream()
                .map(CustomerAccumulator::toResponse)
                .filter(row -> matchesFilter(row, normalizedFilter))
                .filter(row -> matchesSearch(row, normalizedSearch))
                .sorted(buildComparator(sortBy, ascending))
                .toList();

        return result;
    }

    @Transactional(readOnly = true)
    public CustomerCreditAgingRowResponse getCustomerAging(long customerId) {
        List<UnpaidInvoiceRow> rows = fetchUnpaidInvoices(customerId);
        if (rows.isEmpty()) {
            return null;
        }
        LocalDate today = currentShopDate();
        CustomerAccumulator acc = new CustomerAccumulator(
                rows.getFirst().customerId(),
                rows.getFirst().customerName(),
                rows.getFirst().customerPhone()
        );
        for (UnpaidInvoiceRow row : rows) {
            long days = computeDaysOverdue(row.createdAt(), today);
            acc.addInvoice(new CreditAgingInvoiceResponse(
                    row.saleId(),
                    row.invoiceNo(),
                    row.createdAt(),
                    row.totalAmount(),
                    row.paidAmount(),
                    row.outstandingAmount(),
                    days,
                    CreditAgingCategory.fromDays(days)
            ));
        }
        return acc.toResponse();
    }

    @Transactional
    @Scheduled(fixedDelay = 3_600_000L, initialDelay = 15_000L)
    public void syncOverdueNotifications() {
        List<UnpaidInvoiceRow> unpaidRows = fetchUnpaidInvoices(null);
        LocalDate today = currentShopDate();

        Map<Long, ActiveNotificationRow> activeBySaleId = new HashMap<>();
        jdbcTemplate.query("""
                SELECT id, sale_id, outstanding_amount, overdue_days
                FROM overdue_credit_notifications
                WHERE status = 'ACTIVE'
                """, (rs) -> {
            long saleId = rs.getLong("sale_id");
            activeBySaleId.put(saleId, new ActiveNotificationRow(
                    rs.getLong("id"),
                    saleId,
                    rs.getBigDecimal("outstanding_amount"),
                    rs.getInt("overdue_days")
            ));
        });

        Set<Long> activeOverdueSaleIds = new HashSet<>();
        for (UnpaidInvoiceRow row : unpaidRows) {
            int days = (int) computeDaysOverdue(row.createdAt(), today);
            if (days < OVERDUE_THRESHOLD_DAYS) {
                continue;
            }
            activeOverdueSaleIds.add(row.saleId());
            ActiveNotificationRow existing = activeBySaleId.get(row.saleId());
            if (existing == null) {
                jdbcTemplate.update("""
                        INSERT INTO overdue_credit_notifications
                            (customer_id, sale_id, invoice_no, customer_name, customer_phone,
                             original_credit_date, outstanding_amount, overdue_days, status)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')
                        """,
                        row.customerId(),
                        row.saleId(),
                        row.invoiceNo(),
                        row.customerName(),
                        row.customerPhone(),
                        row.createdAt(),
                        row.outstandingAmount(),
                        days
                );
            } else if (existing.outstandingAmount().compareTo(row.outstandingAmount()) != 0
                    || existing.overdueDays() != days) {
                jdbcTemplate.update("""
                        UPDATE overdue_credit_notifications
                        SET customer_name = ?,
                            customer_phone = ?,
                            invoice_no = ?,
                            outstanding_amount = ?,
                            overdue_days = ?,
                            updated_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                        """,
                        row.customerName(),
                        row.customerPhone(),
                        row.invoiceNo(),
                        row.outstandingAmount(),
                        days,
                        existing.id()
                );
            }
        }

        for (ActiveNotificationRow active : activeBySaleId.values()) {
            if (!activeOverdueSaleIds.contains(active.saleId())) {
                jdbcTemplate.update("""
                        UPDATE overdue_credit_notifications
                        SET status = 'RESOLVED',
                            outstanding_amount = 0,
                            resolved_at = CURRENT_TIMESTAMP,
                            updated_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                        """, active.id());
            }
        }
    }

    @Transactional
    public OverdueNotificationListResponse listActiveNotifications() {
        syncOverdueNotifications();
        List<OverdueNotificationResponse> notifications = jdbcTemplate.query("""
                SELECT id, customer_id, customer_name, customer_phone, sale_id, invoice_no,
                       original_credit_date, outstanding_amount, overdue_days, status,
                       created_at, updated_at
                FROM overdue_credit_notifications
                WHERE status = 'ACTIVE'
                ORDER BY overdue_days DESC, original_credit_date ASC, id ASC
                """, (rs, rowNum) -> new OverdueNotificationResponse(
                rs.getLong("id"),
                rs.getLong("customer_id"),
                rs.getString("customer_name"),
                rs.getString("customer_phone"),
                rs.getLong("sale_id"),
                rs.getString("invoice_no"),
                rs.getObject("original_credit_date", OffsetDateTime.class),
                rs.getBigDecimal("outstanding_amount"),
                rs.getInt("overdue_days"),
                rs.getString("status"),
                rs.getObject("created_at", OffsetDateTime.class),
                rs.getObject("updated_at", OffsetDateTime.class)
        ));
        return new OverdueNotificationListResponse(notifications.size(), notifications);
    }

    private LocalDate currentShopDate() {
        return LocalDate.now(clock.withZone(SHOP_ZONE));
    }

    private long computeDaysOverdue(OffsetDateTime createdAt, LocalDate today) {
        LocalDate creditDate = createdAt.atZoneSameInstant(SHOP_ZONE).toLocalDate();
        return Math.max(0L, ChronoUnit.DAYS.between(creditDate, today));
    }

    private boolean matchesFilter(CustomerCreditAgingRowResponse row, String filter) {
        return switch (filter) {
            case "NORMAL" -> row.agingCategory() == CreditAgingCategory.NORMAL;
            case "WARNING" -> row.agingCategory() == CreditAgingCategory.WARNING;
            case "OVERDUE" -> row.unpaidInvoices().stream()
                    .anyMatch(inv -> inv.agingCategory() == CreditAgingCategory.OVERDUE);
            default -> true;
        };
    }

    private boolean matchesSearch(CustomerCreditAgingRowResponse row, String query) {
        if (query.isEmpty()) {
            return true;
        }
        if (row.customerName().toLowerCase(Locale.ROOT).contains(query)) {
            return true;
        }
        if (row.phone() != null && row.phone().toLowerCase(Locale.ROOT).contains(query)) {
            return true;
        }
        return row.unpaidInvoices().stream()
                .anyMatch(inv -> inv.invoiceNo().toLowerCase(Locale.ROOT).contains(query));
    }

    private Comparator<CustomerCreditAgingRowResponse> buildComparator(String sortBy, boolean ascending) {
        Comparator<CustomerCreditAgingRowResponse> base;
        if ("balance".equalsIgnoreCase(sortBy)) {
            base = Comparator.comparing(CustomerCreditAgingRowResponse::totalOutstanding)
                    .thenComparing(CustomerCreditAgingRowResponse::overdueDays);
        } else if ("oldestDate".equalsIgnoreCase(sortBy)) {
            base = Comparator.comparing(CustomerCreditAgingRowResponse::oldestUnpaidDate);
            if (!ascending && sortBy != null) {
                base = base.reversed();
            }
            return base.thenComparing(CustomerCreditAgingRowResponse::customerName, String.CASE_INSENSITIVE_ORDER);
        } else {
            base = Comparator.comparingLong(CustomerCreditAgingRowResponse::overdueDays)
                    .thenComparing(CustomerCreditAgingRowResponse::totalOutstanding);
        }
        Comparator<CustomerCreditAgingRowResponse> ordered = ascending ? base : base.reversed();
        return ordered.thenComparing(CustomerCreditAgingRowResponse::customerName, String.CASE_INSENSITIVE_ORDER);
    }

    private List<UnpaidInvoiceRow> fetchUnpaidInvoices(Long customerId) {
        String sql = """
                SELECT s.id AS sale_id,
                       s.invoice_no,
                       s.customer_id,
                       c.name AS customer_name,
                       c.phone AS customer_phone,
                       s.created_at,
                       s.total_amount,
                       s.paid_amount,
                       s.outstanding_amount
                FROM sales s
                JOIN customers c ON c.id = s.customer_id
                WHERE s.customer_id IS NOT NULL
                  AND s.outstanding_amount > 0
                """ + (customerId != null ? " AND s.customer_id = ? " : "") + """
                ORDER BY s.created_at ASC, s.id ASC
                """;
        if (customerId != null) {
            return jdbcTemplate.query(sql, this::mapUnpaidInvoice, customerId);
        }
        return jdbcTemplate.query(sql, this::mapUnpaidInvoice);
    }

    private UnpaidInvoiceRow mapUnpaidInvoice(java.sql.ResultSet rs, int rowNum) throws java.sql.SQLException {
        return new UnpaidInvoiceRow(
                rs.getLong("sale_id"),
                rs.getString("invoice_no"),
                rs.getLong("customer_id"),
                rs.getString("customer_name"),
                rs.getString("customer_phone"),
                rs.getObject("created_at", OffsetDateTime.class),
                rs.getBigDecimal("total_amount"),
                rs.getBigDecimal("paid_amount"),
                rs.getBigDecimal("outstanding_amount")
        );
    }

    private record UnpaidInvoiceRow(
            Long saleId,
            String invoiceNo,
            Long customerId,
            String customerName,
            String customerPhone,
            OffsetDateTime createdAt,
            BigDecimal totalAmount,
            BigDecimal paidAmount,
            BigDecimal outstandingAmount
    ) {
    }

    private record ActiveNotificationRow(
            Long id,
            Long saleId,
            BigDecimal outstandingAmount,
            int overdueDays
    ) {
    }

    private static final class CustomerAccumulator {
        private final Long customerId;
        private final String customerName;
        private final String phone;
        private final List<CreditAgingInvoiceResponse> invoices = new ArrayList<>();
        private BigDecimal totalOutstanding = BigDecimal.ZERO;
        private OffsetDateTime oldestUnpaidDate;
        private long maxOverdueDays = 0;

        private CustomerAccumulator(Long customerId, String customerName, String phone) {
            this.customerId = customerId;
            this.customerName = customerName;
            this.phone = phone;
        }

        private void addInvoice(CreditAgingInvoiceResponse invoice) {
            invoices.add(invoice);
            totalOutstanding = totalOutstanding.add(invoice.outstandingAmount());
            if (oldestUnpaidDate == null || invoice.originalCreditDate().isBefore(oldestUnpaidDate)) {
                oldestUnpaidDate = invoice.originalCreditDate();
            }
            if (invoice.daysOverdue() > maxOverdueDays) {
                maxOverdueDays = invoice.daysOverdue();
            }
        }

        private CustomerCreditAgingRowResponse toResponse() {
            return new CustomerCreditAgingRowResponse(
                    customerId,
                    customerName,
                    phone,
                    totalOutstanding.setScale(2, RoundingMode.HALF_UP),
                    oldestUnpaidDate,
                    maxOverdueDays,
                    CreditAgingCategory.fromDays(maxOverdueDays),
                    invoices.size(),
                    List.copyOf(invoices)
            );
        }
    }
}
