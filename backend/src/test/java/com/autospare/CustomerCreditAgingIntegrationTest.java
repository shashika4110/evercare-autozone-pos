package com.autospare;

import com.autospare.dto.customers.CreditAgingCategory;
import com.autospare.dto.customers.CreditAgingSummaryResponse;
import com.autospare.dto.customers.CustomerCreditAgingRowResponse;
import com.autospare.dto.customers.CustomerPaymentRequest;
import com.autospare.dto.customers.OverdueNotificationListResponse;
import com.autospare.service.CustomerAccountService;
import com.autospare.service.CustomerCreditAgingService;
import com.autospare.service.CustomerPaymentService;
import com.autospare.service.CustomerService;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import javax.sql.DataSource;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

@EnabledIfSystemProperty(named = "aging.integration", matches = "true")
class CustomerCreditAgingIntegrationTest {
    private static final ZoneId SHOP_ZONE = ZoneId.of("Asia/Colombo");
    private static final LocalDate BASE_TODAY = LocalDate.of(2026, 12, 18);
    private static final Clock FIXED_CLOCK = Clock.fixed(
            BASE_TODAY.atTime(10, 0).atZone(SHOP_ZONE).toInstant(),
            SHOP_ZONE
    );

    private static DataSource dataSource;
    private static JdbcTemplate jdbcTemplate;

    private CustomerCreditAgingService agingService;
    private CustomerPaymentService paymentService;

    @BeforeAll
    static void initDb() {
        String dbUrl = System.getProperty("aging.db.url", "jdbc:postgresql://localhost:5432/autospare_pos_test_aging");
        if (dbUrl.endsWith("/autospare_pos")) {
            throw new IllegalStateException("Refusing to run integration tests against production database autospare_pos!");
        }
        String user = System.getProperty("aging.db.user", "postgres");
        String pass = System.getProperty("aging.db.password", "postgres");

        DriverManagerDataSource ds = new DriverManagerDataSource(dbUrl, user, pass);
        ds.setDriverClassName("org.postgresql.Driver");
        dataSource = ds;
        jdbcTemplate = new JdbcTemplate(dataSource);

        Flyway flyway = Flyway.configure()
                .dataSource(dataSource)
                .locations("classpath:db/migration")
                .load();
        flyway.migrate();
    }

    @AfterAll
    static void tearDown() {
        if (jdbcTemplate != null) {
            jdbcTemplate.execute("TRUNCATE TABLE overdue_credit_notifications, customer_ledger, payments, sales_return_items, sales_returns, sale_items, sales, customers RESTART IDENTITY CASCADE");
        }
    }

    @BeforeEach
    void cleanTables() {
        jdbcTemplate.execute("TRUNCATE TABLE overdue_credit_notifications, customer_ledger, payments, sales_return_items, sales_returns, sale_items, sales, customers RESTART IDENTITY CASCADE");
        agingService = new CustomerCreditAgingService(jdbcTemplate, FIXED_CLOCK);
        paymentService = new CustomerPaymentService(jdbcTemplate, agingService);
    }

    private long insertCustomer(String name, String phone) {
        return jdbcTemplate.queryForObject("""
                INSERT INTO customers (name, phone, customer_type, credit_limit, outstanding_balance)
                VALUES (?, ?, 'RETAIL', 500000.00, 0.00)
                RETURNING id
                """, Long.class, name, phone);
    }

    private long insertCreditSale(long customerId, String invoiceNo, BigDecimal total, BigDecimal paid, int daysAgo) {
        BigDecimal outstanding = total.subtract(paid);
        OffsetDateTime createdAt = BASE_TODAY.minusDays(daysAgo).atTime(11, 0).atZone(SHOP_ZONE).toOffsetDateTime();
        long saleId = jdbcTemplate.queryForObject("""
                INSERT INTO sales
                    (invoice_no, customer_id, customer_name, sale_type, subtotal, discount_amount,
                     total_amount, paid_amount, outstanding_amount, credit_amount, created_at)
                SELECT ?, id, name, 'RETAIL', ?, 0, ?, ?, ?, ?, ?
                FROM customers WHERE id = ?
                RETURNING id
                """, Long.class, invoiceNo, total, total, paid, outstanding, outstanding, createdAt, customerId);
        jdbcTemplate.update("""
                UPDATE customers
                SET outstanding_balance = outstanding_balance + ?
                WHERE id = ?
                """, outstanding, customerId);
        return saleId;
    }

    @Test
    void scenarios1To6_agingThresholdsAndCategories() {
        long c10 = insertCustomer("Customer 10d", "0770000010");
        long c29 = insertCustomer("Customer 29d", "0770000029");
        long c30 = insertCustomer("Customer 30d", "0770000030");
        long c59 = insertCustomer("Customer 59d", "0770000059");
        long c60 = insertCustomer("Customer 60d", "0770000060");
        long c95 = insertCustomer("Customer 95d", "0770000095");

        insertCreditSale(c10, "INV-10", new BigDecimal("1000.00"), BigDecimal.ZERO, 10);
        insertCreditSale(c29, "INV-29", new BigDecimal("2000.00"), BigDecimal.ZERO, 29);
        insertCreditSale(c30, "INV-30", new BigDecimal("3000.00"), BigDecimal.ZERO, 30);
        insertCreditSale(c59, "INV-59", new BigDecimal("4000.00"), BigDecimal.ZERO, 59);
        long s60 = insertCreditSale(c60, "INV-60", new BigDecimal("5000.00"), BigDecimal.ZERO, 60);
        long s95 = insertCreditSale(c95, "INV-95", new BigDecimal("6000.00"), BigDecimal.ZERO, 95);

        assertEquals(CreditAgingCategory.NORMAL, agingService.getCustomerAging(c10).agingCategory());
        assertEquals(CreditAgingCategory.NORMAL, agingService.getCustomerAging(c29).agingCategory());
        assertEquals(CreditAgingCategory.WARNING, agingService.getCustomerAging(c30).agingCategory());
        assertEquals(CreditAgingCategory.WARNING, agingService.getCustomerAging(c59).agingCategory());
        assertEquals(CreditAgingCategory.OVERDUE, agingService.getCustomerAging(c60).agingCategory());
        assertEquals(CreditAgingCategory.OVERDUE, agingService.getCustomerAging(c95).agingCategory());

        OverdueNotificationListResponse notifications = agingService.listActiveNotifications();
        assertEquals(2, notifications.activeCount());
        assertTrue(notifications.notifications().stream().anyMatch(n -> n.saleId().equals(s60) && n.overdueDays() == 60));
        assertTrue(notifications.notifications().stream().anyMatch(n -> n.saleId().equals(s95) && n.overdueDays() == 95));
    }

    @Test
    void scenarios7To13_multipleInvoicesPartialAndFullPaymentAndNotifications() {
        long multiCustomer = insertCustomer("Multi Invoice Co", "0771112222");
        insertCreditSale(multiCustomer, "INV-M-10", new BigDecimal("1000.00"), BigDecimal.ZERO, 10);
        insertCreditSale(multiCustomer, "INV-M-35", new BigDecimal("2500.00"), BigDecimal.ZERO, 35);
        long oldOverdueSale = insertCreditSale(multiCustomer, "INV-M-75", new BigDecimal("4000.00"), BigDecimal.ZERO, 75);
        long secondOverdueSale = insertCreditSale(multiCustomer, "INV-M-80", new BigDecimal("1500.00"), BigDecimal.ZERO, 80);

        CustomerCreditAgingRowResponse aging = agingService.getCustomerAging(multiCustomer);
        assertEquals(4, aging.unpaidInvoiceCount());
        assertEquals(80, aging.overdueDays());
        assertEquals(CreditAgingCategory.OVERDUE, aging.agingCategory());
        assertEquals(new BigDecimal("9000.00"), aging.totalOutstanding());

        // Scenario 11 & 12: Notification generation & duplicate prevention
        OverdueNotificationListResponse firstSync = agingService.listActiveNotifications();
        assertEquals(2, firstSync.activeCount());
        OverdueNotificationListResponse secondSync = agingService.listActiveNotifications();
        assertEquals(2, secondSync.activeCount());
        Integer activeRows = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM overdue_credit_notifications WHERE status = 'ACTIVE'", Integer.class);
        assertEquals(2, activeRows);

        // Scenario 8: Partial payment preserves original credit date and updates notification amount
        paymentService.record(multiCustomer, new CustomerPaymentRequest(
                oldOverdueSale, new BigDecimal("1500.00"), "CASH", "Partial payment"
        ));
        CustomerCreditAgingRowResponse afterPartial = agingService.getCustomerAging(multiCustomer);
        var updatedInv = afterPartial.unpaidInvoices().stream()
                .filter(i -> i.saleId().equals(oldOverdueSale)).findFirst().orElseThrow();
        assertEquals(new BigDecimal("2500.00"), updatedInv.outstandingAmount());
        assertEquals(75, updatedInv.daysOverdue());
        assertEquals(CreditAgingCategory.OVERDUE, updatedInv.agingCategory());

        OverdueNotificationListResponse afterPartialNotifs = agingService.listActiveNotifications();
        assertEquals(2, afterPartialNotifs.activeCount());
        var notifForOld = afterPartialNotifs.notifications().stream()
                .filter(n -> n.saleId().equals(oldOverdueSale)).findFirst().orElseThrow();
        assertEquals(new BigDecimal("2500.00"), notifForOld.outstandingAmount());

        // Scenario 9 & 13: Full payment resolves notification and removes from overdue
        paymentService.record(multiCustomer, new CustomerPaymentRequest(
                oldOverdueSale, new BigDecimal("2500.00"), "BANK_TRANSFER", "Final settlement"
        ));
        paymentService.record(multiCustomer, new CustomerPaymentRequest(
                secondOverdueSale, new BigDecimal("1500.00"), "CASH", "Settled"
        ));

        OverdueNotificationListResponse afterFull = agingService.listActiveNotifications();
        assertEquals(0, afterFull.activeCount());
        Integer resolvedCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM overdue_credit_notifications WHERE status = 'RESOLVED'", Integer.class);
        assertEquals(2, resolvedCount);

        CustomerCreditAgingRowResponse remaining = agingService.getCustomerAging(multiCustomer);
        assertEquals(2, remaining.unpaidInvoiceCount());
        assertEquals(CreditAgingCategory.WARNING, remaining.agingCategory());
        assertEquals(35, remaining.overdueDays());

        // Scenario 13b: Resolved invoice becomes unpaid again -> re-activates cleanly without duplicates
        jdbcTemplate.update("UPDATE sales SET outstanding_amount = 500.00, paid_amount = paid_amount - 500.00 WHERE id = ?", oldOverdueSale);
        OverdueNotificationListResponse reactivated = agingService.listActiveNotifications();
        assertEquals(1, reactivated.activeCount());
        assertEquals(new BigDecimal("500.00"), reactivated.notifications().getFirst().outstandingAmount());
    }

    @Test
    void scenarios14To16_dashboardTotalsSearchFilterAndRestartRecalculation() {
        long c1 = insertCustomer("Alpha Motors", "0771001001");
        long c2 = insertCustomer("Beta Garage", "0772002002");
        long c3 = insertCustomer("Gamma Spares", "0773003003");
        long cPaid = insertCustomer("Paid Customer", "0774004004");

        insertCreditSale(c1, "INV-A1", new BigDecimal("1000.00"), BigDecimal.ZERO, 15);
        insertCreditSale(c2, "INV-B1", new BigDecimal("2000.00"), BigDecimal.ZERO, 45);
        insertCreditSale(c3, "INV-C1", new BigDecimal("3500.00"), BigDecimal.ZERO, 59);
        insertCreditSale(c3, "INV-C2", new BigDecimal("4500.00"), BigDecimal.ZERO, 70);
        insertCreditSale(cPaid, "INV-P1", new BigDecimal("5000.00"), new BigDecimal("5000.00"), 90);

        // Scenario 14: Dashboard totals
        CreditAgingSummaryResponse summary = agingService.summary();
        assertEquals(new BigDecimal("11000.00"), summary.totalOutstandingCredit());
        assertEquals(new BigDecimal("1000.00"), summary.normalCreditAmount());
        assertEquals(new BigDecimal("5500.00"), summary.warningCreditAmount());
        assertEquals(new BigDecimal("4500.00"), summary.overdueCreditAmount());
        assertEquals(1, summary.overdueCustomerCount());
        assertEquals(1, summary.overdueTransactionCount());

        // Scenario 15: Filters & search & sort
        assertEquals(3, agingService.listCustomers("ALL", "", "overdueDays", "desc").size());
        assertEquals(1, agingService.listCustomers("NORMAL", "", "overdueDays", "desc").size());
        assertEquals(1, agingService.listCustomers("OVERDUE", "", "overdueDays", "desc").size());
        assertEquals("Beta Garage", agingService.listCustomers("ALL", "0772002", "overdueDays", "desc").getFirst().customerName());
        assertEquals("Gamma Spares", agingService.listCustomers("ALL", "INV-C1", "overdueDays", "desc").getFirst().customerName());
        assertTrue(agingService.listCustomers("ALL", "Paid", "overdueDays", "desc").isEmpty());

        // Scenario 16: Simulate POS restart next day (59d invoice becomes 60d -> automatic notification!)
        Clock nextDayClock = Clock.fixed(
                BASE_TODAY.plusDays(1).atTime(9, 0).atZone(SHOP_ZONE).toInstant(),
                SHOP_ZONE
        );
        CustomerCreditAgingService restartedService = new CustomerCreditAgingService(jdbcTemplate, nextDayClock);
        OverdueNotificationListResponse nextDayNotifs = restartedService.listActiveNotifications();
        assertEquals(2, nextDayNotifs.activeCount());
        CreditAgingSummaryResponse nextDaySummary = restartedService.summary();
        assertEquals(new BigDecimal("8000.00"), nextDaySummary.overdueCreditAmount());
        assertEquals(2, nextDaySummary.overdueTransactionCount());
    }
}
