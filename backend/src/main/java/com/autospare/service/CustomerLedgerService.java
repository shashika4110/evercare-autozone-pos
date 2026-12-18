package com.autospare.service;

import com.autospare.dto.customers.CustomerLedgerAdjustmentRequest;
import com.autospare.dto.customers.CustomerLedgerEntryResponse;
import com.autospare.dto.customers.CustomerStatementResponse;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;

@Service
public class CustomerLedgerService {
    private static final ZoneId SHOP_ZONE = ZoneId.of("Asia/Colombo");
    private final JdbcTemplate jdbcTemplate;

    public CustomerLedgerService(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Transactional
    public BigDecimal adjust(long customerId, CustomerLedgerAdjustmentRequest request) {
        BigDecimal amount = request.amount().setScale(2, RoundingMode.HALF_UP);
        if (amount.signum() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Adjustment amount must be positive");
        }
        List<BigDecimal> balances = jdbcTemplate.query("""
                SELECT outstanding_balance FROM customers WHERE id = ? FOR UPDATE
                """, (rs, rowNum) -> rs.getBigDecimal("outstanding_balance"), customerId);
        if (balances.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer account not found");
        }
        BigDecimal previousBalance = balances.getFirst();
        boolean debit = request.direction().equals("DEBIT");
        BigDecimal newBalance = debit ? previousBalance.add(amount) : previousBalance.subtract(amount);
        jdbcTemplate.update("""
                INSERT INTO customer_ledger
                    (customer_id, transaction_type, reference_type, reference_id,
                     debit_amount, credit_amount, balance_after, description)
                VALUES (?, 'ADJUSTMENT', 'CUSTOMER', ?, ?, ?, ?, ?)
                """, customerId, customerId, debit ? amount : BigDecimal.ZERO,
                debit ? BigDecimal.ZERO : amount, newBalance, request.description().trim());
        updateBalance(customerId, newBalance);
        return newBalance;
    }

    @Transactional(readOnly = true)
    public CustomerStatementResponse statement(long customerId, LocalDate fromDate, LocalDate toDate) {
        if (fromDate == null || toDate == null || fromDate.isAfter(toDate)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Statement date range is invalid");
        }
        List<CustomerName> customers = jdbcTemplate.query("""
                SELECT id, name FROM customers WHERE id = ?
                """, (rs, rowNum) -> new CustomerName(rs.getLong("id"), rs.getString("name")), customerId);
        if (customers.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer account not found");
        }

        OffsetDateTime start = fromDate.atStartOfDay(SHOP_ZONE).toOffsetDateTime();
        OffsetDateTime end = toDate.plusDays(1).atStartOfDay(SHOP_ZONE).toOffsetDateTime();
        BigDecimal openingBalance = jdbcTemplate.queryForObject("""
                SELECT COALESCE(SUM(debit_amount - credit_amount), 0)
                FROM customer_ledger
                WHERE customer_id = ? AND created_at < ?
                """, BigDecimal.class, customerId, start);
        if (openingBalance == null) {
            throw new IllegalStateException("Could not calculate statement opening balance");
        }
        List<CustomerLedgerEntryResponse> transactions = jdbcTemplate.query("""
                SELECT id, transaction_type, reference_type, reference_id,
                       debit_amount, credit_amount, balance_after, description, created_at
                FROM customer_ledger
                WHERE customer_id = ? AND created_at >= ? AND created_at < ?
                ORDER BY created_at, id
                """, (rs, rowNum) -> new CustomerLedgerEntryResponse(
                rs.getLong("id"),
                rs.getString("transaction_type"),
                rs.getString("reference_type"),
                rs.getLong("reference_id"),
                rs.getBigDecimal("debit_amount"),
                rs.getBigDecimal("credit_amount"),
                rs.getBigDecimal("balance_after"),
                rs.getString("description"),
                rs.getObject("created_at", OffsetDateTime.class)
        ), customerId, start, end);
        BigDecimal movement = transactions.stream()
                .map(entry -> entry.debitAmount().subtract(entry.creditAmount()))
                .reduce(BigDecimal.ZERO.setScale(2), BigDecimal::add);
        return new CustomerStatementResponse(
                customerId,
                customers.getFirst().name(),
                fromDate,
                toDate,
                openingBalance,
                transactions,
                openingBalance.add(movement)
        );
    }

    private void updateBalance(long customerId, BigDecimal balance) {
        jdbcTemplate.update("""
                UPDATE customers
                SET outstanding_balance = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """, balance, customerId);
    }

    private record CustomerName(Long id, String name) {
    }
}
