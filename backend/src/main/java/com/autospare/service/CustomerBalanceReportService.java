package com.autospare.service;

import com.autospare.dto.customers.CustomerBalanceReportResponse;
import com.autospare.dto.customers.CustomerBalanceReportRow;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.List;

@Service
public class CustomerBalanceReportService {
    private final JdbcTemplate jdbcTemplate;

    public CustomerBalanceReportService(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Transactional(readOnly = true)
    public CustomerBalanceReportResponse getReport() {
        List<CustomerBalanceReportRow> customers = jdbcTemplate.query("""
                SELECT c.id, c.name, c.phone,
                       COALESCE(SUM(s.total_amount - s.returned_amount), 0) AS total_purchases,
                       COALESCE(SUM(GREATEST(s.credit_amount - LEAST(s.credit_amount, s.returned_amount), 0)), 0)
                           AS total_credit_sales,
                       COALESCE((
                           SELECT SUM(p.amount) FROM payments p WHERE p.customer_id = c.id
                       ), 0) AS total_paid,
                       c.outstanding_balance AS outstanding_balance
                FROM customers c
                LEFT JOIN sales s ON s.customer_id = c.id
                GROUP BY c.id, c.name, c.phone
                ORDER BY outstanding_balance DESC, c.name
                """, (rs, rowNum) -> new CustomerBalanceReportRow(
                rs.getLong("id"),
                rs.getString("name"),
                rs.getString("phone"),
                rs.getBigDecimal("total_purchases"),
                rs.getBigDecimal("total_credit_sales"),
                rs.getBigDecimal("total_paid"),
                rs.getBigDecimal("outstanding_balance")
        ));

        BigDecimal totalCreditSales = sum(customers, CustomerBalanceReportRow::totalCreditSales);
        BigDecimal totalPaymentsReceived = sum(customers, CustomerBalanceReportRow::totalPaid);
        BigDecimal currentOutstandingBalance = sum(customers, CustomerBalanceReportRow::outstandingBalance);
        return new CustomerBalanceReportResponse(
                customers, totalCreditSales, totalPaymentsReceived, currentOutstandingBalance
        );
    }

    private BigDecimal sum(
            List<CustomerBalanceReportRow> customers,
            java.util.function.Function<CustomerBalanceReportRow, BigDecimal> amount
    ) {
        return customers.stream()
                .map(amount)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
    }
}
