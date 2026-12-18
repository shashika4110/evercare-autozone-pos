package com.autospare.service;

import com.autospare.dto.customers.CustomerRequest;
import com.autospare.dto.customers.CustomerResponse;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;

@Service
public class CustomerService {
    private static final RowMapper<CustomerResponse> CUSTOMER_MAPPER = (rs, rowNum) ->
            new CustomerResponse(
                    rs.getLong("id"),
                    rs.getString("name"),
                    rs.getString("phone"),
                    rs.getString("address"),
                    rs.getString("email"),
                    rs.getString("customer_type"),
                    rs.getBigDecimal("credit_limit"),
                    rs.getBigDecimal("outstanding_balance"),
                    rs.getString("notes"),
                    rs.getBoolean("active")
            );

    private final JdbcTemplate jdbcTemplate;

    public CustomerService(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Transactional(readOnly = true)
    public List<CustomerResponse> list(String search, boolean includeInactive) {
        String normalized = search == null ? "" : search.trim();
        String normalizedPhone = normalized.replaceAll("[^0-9]+", "");
        return jdbcTemplate.query("""
                SELECT id, name, phone, address, email, customer_type, credit_limit,
                       outstanding_balance, notes, active
                FROM customers
                WHERE (? OR active = TRUE)
                  AND (? = '' OR lower(name) LIKE lower('%' || ? || '%')
                       OR lower(COALESCE(phone, '')) LIKE lower('%' || ? || '%')
                       OR lower(COALESCE(email, '')) LIKE lower('%' || ? || '%')
                       OR CAST(id AS TEXT) LIKE '%' || ? || '%'
                       OR (? <> '' AND regexp_replace(COALESCE(phone, ''), '[^0-9]+', '', 'g')
                           LIKE '%' || ? || '%'))
                ORDER BY name
                """, CUSTOMER_MAPPER, includeInactive, normalized, normalized, normalized,
                normalized, normalized, normalizedPhone, normalizedPhone);
    }

    @Transactional(readOnly = true)
    public CustomerResponse get(long id) {
        return jdbcTemplate.query("""
                SELECT id, name, phone, address, email, customer_type, credit_limit,
                       outstanding_balance, notes, active
                FROM customers WHERE id = ?
                """, CUSTOMER_MAPPER, id).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer not found"));
    }

    @Transactional
    public CustomerResponse create(CustomerRequest request) {
        String phone = clean(request.phone());
        BigDecimal openingBalance = request.openingBalance().setScale(2, java.math.RoundingMode.HALF_UP);
        if (openingBalance.compareTo(request.creditLimit()) > 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Opening balance cannot exceed the customer's credit limit"
            );
        }
        ensurePhoneAvailable(phone, null);
        try {
            Long id = jdbcTemplate.queryForObject("""
                    INSERT INTO customers
                        (name, phone, address, email, customer_type, credit_limit, opening_balance,
                         outstanding_balance, notes)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    RETURNING id
                    """, Long.class,
                    request.name().trim(), phone, clean(request.address()),
                    clean(request.email()), request.customerType(), request.creditLimit(),
                    openingBalance, openingBalance, clean(request.notes()));
            if (id == null) {
                throw new IllegalStateException("Could not save customer account");
            }
            if (openingBalance.signum() > 0) {
                jdbcTemplate.update("""
                        INSERT INTO customer_ledger
                            (customer_id, transaction_type, reference_type, reference_id,
                             debit_amount, credit_amount, balance_after, description)
                        VALUES (?, 'OPENING_BALANCE', 'CUSTOMER', ?, ?, 0, ?, ?)
                        """, id, id, openingBalance, openingBalance, "Opening balance");
            }
            return get(id);
        } catch (DuplicateKeyException exception) {
            throw phoneConflict(exception);
        }
    }

    @Transactional
    public CustomerResponse update(long id, CustomerRequest request) {
        CustomerResponse current = get(id);
        if (request.creditLimit().compareTo(current.outstandingBalance()) < 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Credit limit cannot be lower than the current outstanding balance"
            );
        }
        String phone = clean(request.phone());
        ensurePhoneAvailable(phone, id);
        try {
            jdbcTemplate.update("""
                    UPDATE customers
                    SET name = ?, phone = ?, address = ?, email = ?, customer_type = ?,
                        credit_limit = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """,
                    request.name().trim(), phone, clean(request.address()),
                    clean(request.email()), request.customerType(), request.creditLimit(),
                    clean(request.notes()), id);
            return get(id);
        } catch (DuplicateKeyException exception) {
            throw phoneConflict(exception);
        }
    }

    @Transactional
    public void deactivate(long id) {
        int updated = jdbcTemplate.update(
                "UPDATE customers SET active = FALSE, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                id
        );
        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer not found");
        }
    }

    private String clean(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private void ensurePhoneAvailable(String phone, Long excludedCustomerId) {
        if (phone == null || phone.replaceAll("[^0-9]+", "").isEmpty()) {
            return;
        }
        String query = excludedCustomerId == null
                ? """
                  SELECT EXISTS (
                      SELECT 1 FROM customers
                      WHERE regexp_replace(phone, '[^0-9]+', '', 'g')
                          = regexp_replace(?, '[^0-9]+', '', 'g')
                  )
                  """
                : """
                  SELECT EXISTS (
                      SELECT 1 FROM customers
                      WHERE id <> ?
                        AND regexp_replace(phone, '[^0-9]+', '', 'g')
                            = regexp_replace(?, '[^0-9]+', '', 'g')
                  )
                  """;
        Boolean exists = excludedCustomerId == null
                ? jdbcTemplate.queryForObject(query, Boolean.class, phone)
                : jdbcTemplate.queryForObject(query, Boolean.class, excludedCustomerId, phone);
        if (Boolean.TRUE.equals(exists)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Phone number already belongs to another customer");
        }
    }

    private ResponseStatusException phoneConflict(DuplicateKeyException exception) {
        return new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Phone number already belongs to another customer",
                exception
        );
    }
}
