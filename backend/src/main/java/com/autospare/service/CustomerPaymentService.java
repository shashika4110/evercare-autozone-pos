package com.autospare.service;

import com.autospare.dto.customers.CustomerPaymentRequest;
import com.autospare.dto.customers.CustomerPaymentResult;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;

@Service
public class CustomerPaymentService {
    private static final ZoneId SHOP_ZONE = ZoneId.of("Asia/Colombo");
    private final JdbcTemplate jdbcTemplate;
    private final CustomerCreditAgingService agingService;
    private final SyncEventService syncEventService;

    public CustomerPaymentService(JdbcTemplate jdbcTemplate) {
        this(jdbcTemplate, null, null);
    }

    public CustomerPaymentService(JdbcTemplate jdbcTemplate, CustomerCreditAgingService agingService) {
        this(jdbcTemplate, agingService, null);
    }

    @Autowired
    public CustomerPaymentService(
            JdbcTemplate jdbcTemplate,
            CustomerCreditAgingService agingService,
            SyncEventService syncEventService
    ) {
        this.jdbcTemplate = jdbcTemplate;
        this.agingService = agingService;
        this.syncEventService = syncEventService;
    }

    @Transactional
    public CustomerPaymentResult record(long customerId, CustomerPaymentRequest request) {
        BigDecimal paymentAmount = request.amount().setScale(2, RoundingMode.HALF_UP);
        if (paymentAmount.signum() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment must be at least LKR 0.01");
        }

        List<CustomerBalance> customers = jdbcTemplate.query("""
                SELECT id, outstanding_balance
                FROM customers
                WHERE id = ?
                FOR UPDATE
                """, (rs, rowNum) -> new CustomerBalance(
                rs.getLong("id"),
                rs.getBigDecimal("outstanding_balance")
        ), customerId);
        if (customers.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer account not found");
        }

        List<OpenInvoice> invoices = jdbcTemplate.query("""
                SELECT id, invoice_no, outstanding_amount
                FROM sales
                WHERE id = ? AND customer_id = ?
                FOR UPDATE
                """, (rs, rowNum) -> new OpenInvoice(
                rs.getLong("id"),
                rs.getString("invoice_no"),
                rs.getBigDecimal("outstanding_amount")
        ), request.saleId(), customerId);
        if (invoices.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Invoice does not belong to this customer");
        }

        OpenInvoice invoice = invoices.getFirst();
        if (invoice.outstandingAmount().signum() <= 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Invoice has no outstanding balance");
        }
        if (paymentAmount.compareTo(invoice.outstandingAmount()) > 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment exceeds this invoice's outstanding balance");
        }
        BigDecimal accountBalance = customers.getFirst().outstandingBalance();
        if (paymentAmount.compareTo(accountBalance) > 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment exceeds the customer's account balance");
        }

        BigDecimal invoiceOutstanding = invoice.outstandingAmount().subtract(paymentAmount);
        jdbcTemplate.update("""
                UPDATE sales
                SET paid_amount = paid_amount + ?, outstanding_amount = ?
                WHERE id = ? AND customer_id = ?
                """, paymentAmount, invoiceOutstanding, invoice.id(), customerId);

        BigDecimal customerOutstanding = accountBalance.subtract(paymentAmount);

        jdbcTemplate.update("""
                UPDATE customers
                SET outstanding_balance = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """, customerOutstanding, customerId);

        Long paymentId = jdbcTemplate.queryForObject("""
                INSERT INTO payments (sale_id, customer_id, amount, method, notes)
                VALUES (?, ?, ?, ?, ?)
                RETURNING id
                """, Long.class, invoice.id(), customerId, paymentAmount,
                request.method(), clean(request.notes()));
        if (paymentId == null) {
            throw new IllegalStateException("Could not save customer payment");
        }

        jdbcTemplate.update("""
                INSERT INTO customer_ledger
                    (customer_id, transaction_type, reference_type, reference_id,
                     debit_amount, credit_amount, balance_after, description)
                VALUES (?, 'PAYMENT', 'SALE', ?, 0, ?, ?, ?)
                """, customerId, invoice.id(), paymentAmount, customerOutstanding,
                "Payment for invoice " + invoice.invoiceNo());

        if (agingService != null) {
            agingService.syncOverdueNotifications();
        }
        if (syncEventService != null) {
            syncEventService.publish("PAYMENT_RECORDED");
        }

        return new CustomerPaymentResult(
                paymentId,
                customerId,
                invoice.id(),
                invoice.invoiceNo(),
                paymentAmount,
                request.method(),
                invoiceOutstanding,
                customerOutstanding,
                OffsetDateTime.now(SHOP_ZONE)
        );
    }

    private String clean(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private record OpenInvoice(Long id, String invoiceNo, BigDecimal outstandingAmount) {
    }

    private record CustomerBalance(Long id, BigDecimal outstandingBalance) {
    }
}
