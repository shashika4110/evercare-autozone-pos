package com.autospare.service;

import com.autospare.dto.customers.CustomerPaymentResponse;
import com.autospare.dto.customers.CustomerPaymentResult;
import com.autospare.dto.sales.GuestAccountPaymentRequest;
import com.autospare.dto.sales.GuestAccountResponse;
import com.autospare.dto.sales.GuestPaymentAllocationResponse;
import com.autospare.dto.sales.GuestPaymentRequest;
import com.autospare.dto.sales.SaleLineResponse;
import com.autospare.dto.sales.SaleResponse;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Service
public class GuestAccountService {
    private static final ZoneId SHOP_ZONE = ZoneId.of("Asia/Colombo");
    private static final RowMapper<SaleResponse> SALE_MAPPER = (rs, rowNum) -> new SaleResponse(
            rs.getLong("id"),
            rs.getString("invoice_no"),
            null,
            rs.getString("customer_name"),
            rs.getString("sale_type"),
            rs.getBigDecimal("subtotal"),
            rs.getBigDecimal("discount_amount"),
            rs.getBigDecimal("total_amount"),
            rs.getBigDecimal("paid_amount"),
            rs.getBigDecimal("outstanding_amount"),
            rs.getObject("created_at", OffsetDateTime.class),
            List.of()
    );

    private final JdbcTemplate jdbcTemplate;

    public GuestAccountService(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Transactional(readOnly = true)
    public GuestAccountResponse get(String value) {
        GuestCustomerIdentity identity = GuestCustomerIdentity.from(value);
        String predicate = identity.predicate("s.customer_name");
        GuestTotals totals = jdbcTemplate.queryForObject("""
                SELECT COALESCE(SUM(s.total_amount - s.returned_amount), 0) AS total_purchases,
                       COALESCE(SUM(GREATEST(s.credit_amount - LEAST(s.credit_amount, s.returned_amount), 0)), 0)
                           AS total_credit_sales,
                       COALESCE(SUM(s.paid_amount), 0) AS total_paid,
                       COALESCE(SUM(s.outstanding_amount), 0) AS outstanding_balance
                FROM sales s
                WHERE s.customer_id IS NULL AND %s
                """.formatted(predicate), (rs, rowNum) -> new GuestTotals(
                rs.getBigDecimal("total_purchases"),
                rs.getBigDecimal("total_credit_sales"),
                rs.getBigDecimal("total_paid"),
                rs.getBigDecimal("outstanding_balance")
        ), identity.value());

        List<SaleResponse> summaries = jdbcTemplate.query("""
                SELECT s.id, s.invoice_no, s.customer_name, s.sale_type, s.subtotal,
                       s.discount_amount, s.total_amount, s.paid_amount,
                       s.outstanding_amount, s.created_at
                FROM sales s
                WHERE s.customer_id IS NULL AND %s
                ORDER BY s.created_at DESC, s.id DESC
                """.formatted(predicate), SALE_MAPPER, identity.value());

        Map<Long, List<SaleLineResponse>> linesBySale = loadLines(summaries);
        List<SaleResponse> invoices = summaries.stream()
                .map(sale -> new SaleResponse(
                        sale.id(), sale.invoiceNo(), null, sale.customerName(), sale.saleType(),
                        sale.subtotal(), sale.discountAmount(), sale.totalAmount(), sale.paidAmount(),
                        sale.outstandingAmount(), sale.createdAt(),
                        linesBySale.getOrDefault(sale.id(), List.of())
                ))
                .toList();

        List<CustomerPaymentResponse> payments = jdbcTemplate.query("""
                SELECT p.id, p.sale_id, s.invoice_no, p.amount, p.method, p.notes, p.created_at
                FROM payments p
                JOIN sales s ON s.id = p.sale_id
                WHERE p.customer_id IS NULL AND s.customer_id IS NULL AND %s
                ORDER BY p.created_at DESC, p.id DESC
                """.formatted(predicate), (rs, rowNum) -> new CustomerPaymentResponse(
                rs.getLong("id"),
                null,
                rs.getObject("sale_id", Long.class),
                rs.getString("invoice_no"),
                rs.getBigDecimal("amount"),
                rs.getString("method"),
                rs.getString("notes"),
                rs.getObject("created_at", OffsetDateTime.class)
        ), identity.value());

        return new GuestAccountResponse(
                value.trim(),
                totals.totalPurchases(),
                totals.totalCreditSales(),
                totals.totalPaid(),
                totals.outstandingBalance(),
                invoices,
                payments
        );
    }

    @Transactional
    public CustomerPaymentResult recordPayment(GuestPaymentRequest request) {
        GuestCustomerIdentity identity = GuestCustomerIdentity.from(request.identity());
        BigDecimal amount = request.amount().setScale(2, RoundingMode.HALF_UP);
        if (amount.signum() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment must be at least LKR 0.01");
        }

        List<OpenInvoice> invoices = jdbcTemplate.query("""
                SELECT s.id, s.invoice_no, s.outstanding_amount
                FROM sales s
                WHERE s.id = ? AND s.customer_id IS NULL AND %s
                FOR UPDATE
                """.formatted(identity.predicate("s.customer_name")), (rs, rowNum) -> new OpenInvoice(
                rs.getLong("id"),
                rs.getString("invoice_no"),
                rs.getBigDecimal("outstanding_amount")
        ), request.saleId(), identity.value());
        if (invoices.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Guest invoice not found for this name or phone");
        }

        OpenInvoice invoice = invoices.getFirst();
        if (invoice.outstandingAmount().signum() <= 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Invoice has no outstanding balance");
        }
        if (amount.compareTo(invoice.outstandingAmount()) > 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment exceeds this invoice's outstanding balance");
        }

        BigDecimal invoiceOutstanding = invoice.outstandingAmount().subtract(amount);
        jdbcTemplate.update("""
                UPDATE sales
                SET paid_amount = paid_amount + ?, outstanding_amount = ?
                WHERE id = ? AND customer_id IS NULL
                """, amount, invoiceOutstanding, invoice.id());

        Long paymentId = jdbcTemplate.queryForObject("""
                INSERT INTO payments (sale_id, customer_id, amount, method, notes)
                VALUES (?, NULL, ?, ?, ?)
                RETURNING id
                """, Long.class, invoice.id(), amount, request.method(), clean(request.notes()));
        if (paymentId == null) {
            throw new IllegalStateException("Could not save guest payment");
        }

        BigDecimal customerOutstanding = jdbcTemplate.queryForObject("""
                SELECT COALESCE(SUM(s.outstanding_amount), 0)
                FROM sales s
                WHERE s.customer_id IS NULL AND %s
                """.formatted(identity.predicate("s.customer_name")), BigDecimal.class, identity.value());
        if (customerOutstanding == null) {
            throw new IllegalStateException("Could not calculate guest outstanding balance");
        }

        return new CustomerPaymentResult(
                paymentId,
                null,
                invoice.id(),
                invoice.invoiceNo(),
                amount,
                request.method(),
                invoiceOutstanding,
                customerOutstanding,
                OffsetDateTime.now(SHOP_ZONE)
        );
    }

    @Transactional
    public GuestPaymentAllocationResponse recordAccountPayment(GuestAccountPaymentRequest request) {
        GuestCustomerIdentity identity = GuestCustomerIdentity.from(request.identity());
        BigDecimal amount = request.amount().setScale(2, RoundingMode.HALF_UP);
        if (amount.signum() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment must be at least LKR 0.01");
        }

        List<OpenInvoice> invoices = jdbcTemplate.query("""
                SELECT s.id, s.invoice_no, s.outstanding_amount
                FROM sales s
                WHERE s.customer_id IS NULL
                  AND s.outstanding_amount > 0
                  AND %s
                ORDER BY s.created_at ASC, s.id ASC
                FOR UPDATE
                """.formatted(identity.predicate("s.customer_name")), (rs, rowNum) -> new OpenInvoice(
                rs.getLong("id"),
                rs.getString("invoice_no"),
                rs.getBigDecimal("outstanding_amount")
        ), identity.value());
        if (invoices.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "No outstanding guest invoices were found");
        }

        BigDecimal totalDue = invoices.stream()
                .map(OpenInvoice::outstandingAmount)
                .reduce(BigDecimal.ZERO.setScale(2), BigDecimal::add);
        if (amount.compareTo(totalDue) > 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment exceeds the guest's total outstanding balance");
        }

        BigDecimal paymentRemaining = amount;
        List<GuestPaymentAllocationResponse.InvoicePaymentAllocation> allocations = new ArrayList<>();
        for (OpenInvoice invoice : invoices) {
            if (paymentRemaining.signum() == 0) {
                break;
            }

            BigDecimal applied = paymentRemaining.min(invoice.outstandingAmount());
            BigDecimal invoiceOutstanding = invoice.outstandingAmount().subtract(applied);
            jdbcTemplate.update("""
                    UPDATE sales
                    SET paid_amount = paid_amount + ?, outstanding_amount = ?
                    WHERE id = ? AND customer_id IS NULL
                    """, applied, invoiceOutstanding, invoice.id());

            Long paymentId = jdbcTemplate.queryForObject("""
                    INSERT INTO payments (sale_id, customer_id, amount, method, notes)
                    VALUES (?, NULL, ?, ?, ?)
                    RETURNING id
                    """, Long.class, invoice.id(), applied, request.method(), clean(request.notes()));
            if (paymentId == null) {
                throw new IllegalStateException("Could not save guest arrears payment");
            }

            allocations.add(new GuestPaymentAllocationResponse.InvoicePaymentAllocation(
                    invoice.id(), invoice.invoiceNo(), applied, invoiceOutstanding
            ));
            paymentRemaining = paymentRemaining.subtract(applied);
        }

        BigDecimal guestOutstanding = jdbcTemplate.queryForObject("""
                SELECT COALESCE(SUM(s.outstanding_amount), 0)
                FROM sales s
                WHERE s.customer_id IS NULL AND %s
                """.formatted(identity.predicate("s.customer_name")), BigDecimal.class, identity.value());
        if (guestOutstanding == null) {
            throw new IllegalStateException("Could not calculate guest outstanding balance");
        }

        return new GuestPaymentAllocationResponse(amount, request.method(), guestOutstanding, allocations);
    }

    private Map<Long, List<SaleLineResponse>> loadLines(List<SaleResponse> sales) {
        if (sales.isEmpty()) {
            return Map.of();
        }

        String placeholders = String.join(",", java.util.Collections.nCopies(sales.size(), "?"));
        Object[] saleIds = sales.stream().map(SaleResponse::id).toArray();
        Map<Long, List<SaleLineResponse>> linesBySale = new HashMap<>();
        jdbcTemplate.query("""
                SELECT sale_id, product_id, sku, product_name, quantity, unit_price,
                       discount_type, discount_value, discount_percentage,
                       unit_discount_amount, final_unit_price, discount_amount, net_sales_amount
                FROM sale_items
                WHERE sale_id IN (%s)
                ORDER BY id
                """.formatted(placeholders), (rs, rowNum) -> {
            long saleId = rs.getLong("sale_id");
            SaleLineResponse item = new SaleLineResponse(
                    rs.getLong("product_id"),
                    rs.getString("sku"),
                    rs.getString("product_name"),
                    rs.getInt("quantity"),
                    rs.getBigDecimal("unit_price"),
                    rs.getString("discount_type"),
                    rs.getBigDecimal("discount_value"),
                    rs.getBigDecimal("discount_percentage"),
                    rs.getBigDecimal("unit_discount_amount"),
                    rs.getBigDecimal("final_unit_price"),
                    rs.getBigDecimal("discount_amount"),
                    rs.getBigDecimal("net_sales_amount"),
                    null,
                    0
            );
            linesBySale.computeIfAbsent(saleId, ignored -> new ArrayList<>()).add(item);
            return saleId;
        }, saleIds);
        return linesBySale;
    }

    private String clean(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private record GuestTotals(
            BigDecimal totalPurchases,
            BigDecimal totalCreditSales,
            BigDecimal totalPaid,
            BigDecimal outstandingBalance
    ) {
    }

    private record OpenInvoice(Long id, String invoiceNo, BigDecimal outstandingAmount) {
    }
}
