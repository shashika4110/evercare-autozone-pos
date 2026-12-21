package com.autospare.service;

import com.autospare.dto.sales.CheckoutRequest;
import com.autospare.dto.sales.SaleItemRequest;
import com.autospare.dto.sales.SaleLineResponse;
import com.autospare.dto.sales.SalePaymentRequest;
import com.autospare.dto.sales.SaleResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;

@Service
public class SalesService {
    private static final ZoneId SHOP_ZONE = ZoneId.of("Asia/Colombo");
    private final JdbcTemplate jdbcTemplate;
    private final SyncEventService syncEventService;

    public SalesService(JdbcTemplate jdbcTemplate) {
        this(jdbcTemplate, null);
    }

    @Autowired
    public SalesService(JdbcTemplate jdbcTemplate, SyncEventService syncEventService) {
        this.jdbcTemplate = jdbcTemplate;
        this.syncEventService = syncEventService;
    }

    @Transactional
    public SaleResponse checkout(CheckoutRequest request) {
        return checkout(request, null);
    }

    @Transactional
    public SaleResponse checkout(CheckoutRequest request, String createdByUsername) {
        if (request.discountAmount() != null && request.discountAmount().signum() > 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "General invoice discount is not supported; configure discounts per product line"
            );
        }
        Map<Long, SaleItemRequest> requestedItems = new HashMap<>();
        for (SaleItemRequest item : request.items()) {
            if (requestedItems.putIfAbsent(item.productId(), item) != null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A product may appear only once in the cart");
            }
        }

        CustomerBalance customer = request.customerId() == null
                ? null
                : lockCustomer(request.customerId());
        Map<Long, LockedProduct> products = new HashMap<>();
        for (Long productId : new TreeSet<>(requestedItems.keySet())) {
            products.put(productId, lockProduct(productId));
        }

        BigDecimal subtotal = BigDecimal.ZERO.setScale(2);
        BigDecimal discount = BigDecimal.ZERO.setScale(2);
        List<PreparedLine> lines = new ArrayList<>();
        boolean isWholesale = "WHOLESALE".equals(request.saleType());
        for (SaleItemRequest item : request.items()) {
            LockedProduct product = products.get(item.productId());
            if (item.quantity() > product.quantityOnHand()) {
                throw new ResponseStatusException(
                        HttpStatus.CONFLICT,
                        "Insufficient stock for " + product.name() + " (available: " + product.quantityOnHand() + ")"
                );
            }
            BigDecimal originalPrice = isWholesale ? product.wholesalePrice() : product.retailPrice();
            boolean useProductDefault = item.discountType() == null && item.discountValue() == null;
            String requestedDiscountType = useProductDefault
                    ? (isWholesale ? product.wholesaleDiscountType() : product.retailDiscountType())
                    : item.discountType();
            BigDecimal requestedDiscountValue = useProductDefault
                    ? (isWholesale ? product.wholesaleDiscountValue() : product.retailDiscountValue())
                    : item.discountValue();

            DiscountCalculator.DiscountResult discountCalc = DiscountCalculator.calculate(
                    originalPrice,
                    requestedDiscountType,
                    requestedDiscountValue,
                    product.purchasePrice()
            );

            BigDecimal qty = BigDecimal.valueOf(item.quantity());
            BigDecimal originalLineTotal = discountCalc.originalPrice().multiply(qty).setScale(2, RoundingMode.HALF_UP);
            BigDecimal lineDiscountAmount = discountCalc.discountAmount().multiply(qty).setScale(2, RoundingMode.HALF_UP);
            BigDecimal netSalesAmount = discountCalc.finalPrice().multiply(qty).setScale(2, RoundingMode.HALF_UP);
            subtotal = subtotal.add(originalLineTotal);
            discount = discount.add(lineDiscountAmount);
            BigDecimal unitCost = product.averageUnitCost();
            BigDecimal cogs = unitCost.multiply(qty).setScale(2, RoundingMode.HALF_UP);
            lines.add(new PreparedLine(
                    item.productId(),
                    item.quantity(),
                    product,
                    discountCalc.originalPrice(),
                    originalLineTotal,
                    unitCost,
                    cogs,
                    discountCalc.discountType(),
                    discountCalc.discountValue(),
                    discountCalc.equivalentPercentage(),
                    discountCalc.discountAmount(),
                    discountCalc.finalPrice(),
                    lineDiscountAmount,
                    netSalesAmount
            ));
        }

        BigDecimal total = subtotal.subtract(discount).setScale(2, RoundingMode.HALF_UP);
        String invoiceCustomerName = customer == null
                ? cleanCustomerName(request.customerName())
                : customer.name();
        GuestCustomerIdentity guestIdentity = customer == null && !isGenericGuestName(invoiceCustomerName)
                ? GuestCustomerIdentity.from(invoiceCustomerName)
                : null;
        List<GuestInvoiceBalance> guestInvoices = guestIdentity == null
                ? new ArrayList<>()
                : new ArrayList<>(lockGuestInvoices(guestIdentity));
        BigDecimal previousGuestBalance = guestInvoices.stream()
                .map(GuestInvoiceBalance::outstandingAmount)
                .reduce(BigDecimal.ZERO.setScale(2), BigDecimal::add);
        BigDecimal enteredPayments = request.payments().stream()
                .map(payment -> money(payment.amount()))
                .reduce(BigDecimal.ZERO.setScale(2), BigDecimal::add);
        BigDecimal allowedPaymentAmount = guestIdentity == null
                ? total
                : total.add(previousGuestBalance);
        if (enteredPayments.compareTo(allowedPaymentAmount) > 0) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    guestIdentity == null
                            ? "Payments cannot exceed the sale total"
                            : "Payments cannot exceed the sale total plus previous guest arrears"
            );
        }

        List<GuestInvoicePayment> previousInvoicePayments = new ArrayList<>();
        List<SalePaymentRequest> salePayments = new ArrayList<>();
        for (SalePaymentRequest payment : request.payments()) {
            BigDecimal remaining = money(payment.amount());
            if (guestIdentity != null) {
                for (int i = 0; i < guestInvoices.size() && remaining.signum() > 0; i++) {
                    GuestInvoiceBalance invoice = guestInvoices.get(i);
                    if (invoice.outstandingAmount().signum() <= 0) {
                        continue;
                    }
                    BigDecimal applied = remaining.min(invoice.outstandingAmount());
                    BigDecimal invoiceOutstanding = invoice.outstandingAmount().subtract(applied);
                    previousInvoicePayments.add(new GuestInvoicePayment(
                            invoice.id(), applied, invoiceOutstanding, payment.method()
                    ));
                    guestInvoices.set(i, new GuestInvoiceBalance(
                            invoice.id(), invoice.invoiceNo(), invoiceOutstanding
                    ));
                    remaining = remaining.subtract(applied);
                }
            }
            if (remaining.signum() > 0) {
                salePayments.add(new SalePaymentRequest(payment.method(), remaining));
            }
        }
        BigDecimal paid = salePayments.stream()
                .map(payment -> money(payment.amount()))
                .reduce(BigDecimal.ZERO.setScale(2), BigDecimal::add);
        BigDecimal outstanding = total.subtract(paid).setScale(2, RoundingMode.HALF_UP);

        if (outstanding.signum() > 0) {
            if (customer == null) {
                if (isGenericGuestName(invoiceCustomerName)) {
                    throw new ResponseStatusException(
                            HttpStatus.BAD_REQUEST,
                            "Enter the guest customer's name or phone number to record a credit balance"
                    );
                }
                customer = findOrCreateCreditCustomer(
                        invoiceCustomerName,
                        request.customerPhone(),
                        request.saleType(),
                        outstanding
                );
                if (customer != null) {
                    invoiceCustomerName = customer.name();
                }
            }
            if (customer != null) {
                BigDecimal newBalance = customer.outstandingBalance().add(outstanding);
                if (newBalance.compareTo(customer.creditLimit()) > 0) {
                    throw new ResponseStatusException(
                            HttpStatus.CONFLICT,
                            "Sale exceeds the customer's available credit limit"
                    );
                }
            }
        }

        Long invoiceSequence = jdbcTemplate.queryForObject("SELECT nextval('invoice_number_seq')", Long.class);
        if (invoiceSequence == null) {
            throw new IllegalStateException("Could not allocate invoice number");
        }
        String invoiceNo = "INV-" + LocalDate.now(SHOP_ZONE).format(DateTimeFormatter.BASIC_ISO_DATE)
                + "-" + String.format("%06d", invoiceSequence);

        BigDecimal previousBalance = customer != null
                ? money(customer.outstandingBalance())
                : money(previousGuestBalance);
        BigDecimal previousArrearsPaid = previousInvoicePayments.stream()
                .map(GuestInvoicePayment::amount)
                .reduce(BigDecimal.ZERO.setScale(2), BigDecimal::add);
        BigDecimal totalPaymentReceived = enteredPayments;
        BigDecimal totalBalanceAfter = previousBalance
                .subtract(previousArrearsPaid)
                .add(outstanding)
                .max(BigDecimal.ZERO)
                .setScale(2, RoundingMode.HALF_UP);

        Long resolvedCustomerId = customer != null ? customer.id() : request.customerId();
        Long createdByUserId = resolveUserId(createdByUsername);
        Long saleId = jdbcTemplate.queryForObject("""
                INSERT INTO sales
                    (invoice_no, customer_id, customer_name, sale_type, subtotal, discount_amount,
                     total_amount, paid_amount, outstanding_amount, credit_amount,
                     previous_balance, previous_arrears_paid, total_payment_received, created_by_user_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                RETURNING id
                """, Long.class,
                invoiceNo, resolvedCustomerId, invoiceCustomerName, request.saleType(),
                subtotal, discount, total, paid, outstanding, outstanding,
                previousBalance, previousArrearsPaid, totalPaymentReceived, createdByUserId);
        if (saleId == null) {
            throw new IllegalStateException("Could not save sale");
        }

        List<SaleLineResponse> responseLines = new ArrayList<>();
        for (PreparedLine line : lines) {
            jdbcTemplate.update("""
                    INSERT INTO sale_items
                        (sale_id, product_id, product_name, sku, quantity, unit_price, unit_cost,
                         line_total, discount_amount, net_sales_amount, cogs_amount,
                         discount_type, discount_value, discount_percentage, unit_discount_amount, final_unit_price)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """, saleId, line.productId(), line.product().name(), line.product().sku(),
                    line.quantity(), line.unitPrice(), line.unitCost(), line.lineTotal(),
                    line.discountAmount(), line.netSalesAmount(), line.cogsAmount(),
                    line.discountType(), line.discountValue(), line.discountPercentage(),
                    line.unitDiscountAmount(), line.finalUnitPrice());

            int after = line.product().quantityOnHand() - line.quantity();
            jdbcTemplate.update("""
                    UPDATE inventory
                    SET quantity_on_hand = ?, updated_at = CURRENT_TIMESTAMP, version = version + 1
                    WHERE product_id = ?
                    """, after, line.productId());
            jdbcTemplate.update("""
                    INSERT INTO stock_movements
                        (product_id, movement_type, quantity_change, quantity_after, reason,
                         unit_cost, inventory_value_change, average_cost_after, reference_type, reference_id)
                    VALUES (?, 'SALE', ?, ?, ?, ?, ?, ?, 'SALE', ?)
                    """, line.productId(), -line.quantity(), after, "Sale " + invoiceNo,
                    line.unitCost(), line.cogsAmount().negate(), line.product().averageUnitCost(), saleId);

            responseLines.add(new SaleLineResponse(
                    line.productId(),
                    line.product().sku(),
                    line.product().name(),
                    line.quantity(),
                    line.unitPrice(),
                    line.discountType(),
                    line.discountValue(),
                    line.discountPercentage(),
                    line.unitDiscountAmount(),
                    line.finalUnitPrice(),
                    line.discountAmount(),
                    line.netSalesAmount(),
                    null,
                    0
            ));
        }

        if (customer != null) {
            BigDecimal updatedBalance = customer.outstandingBalance().add(outstanding);
            BigDecimal runningBalance = customer.outstandingBalance().add(total);
            jdbcTemplate.update("""
                    INSERT INTO customer_ledger
                        (customer_id, transaction_type, reference_type, reference_id,
                         debit_amount, credit_amount, balance_after, description)
                    VALUES (?, 'SALE', 'SALE', ?, ?, 0, ?, ?)
                    """, customer.id(), saleId, total, runningBalance, "Invoice " + invoiceNo);

            for (SalePaymentRequest payment : salePayments) {
                BigDecimal amount = money(payment.amount());
                runningBalance = runningBalance.subtract(amount);
                jdbcTemplate.update("""
                        INSERT INTO customer_ledger
                            (customer_id, transaction_type, reference_type, reference_id,
                             debit_amount, credit_amount, balance_after, description)
                        VALUES (?, 'PAYMENT', 'SALE', ?, 0, ?, ?, ?)
                        """, customer.id(), saleId, amount, runningBalance,
                        "Payment for invoice " + invoiceNo);
            }
            jdbcTemplate.update("""
                    UPDATE customers
                    SET outstanding_balance = ?, updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """, updatedBalance, customer.id());
        }

        for (GuestInvoicePayment payment : previousInvoicePayments) {
            jdbcTemplate.update("""
                    UPDATE sales
                    SET paid_amount = paid_amount + ?, outstanding_amount = ?
                    WHERE id = ? AND customer_id IS NULL
                    """, payment.amount(), payment.invoiceOutstanding(), payment.saleId());
            jdbcTemplate.update("""
                    INSERT INTO payments (sale_id, customer_id, amount, method)
                    VALUES (?, NULL, ?, ?)
                    """, payment.saleId(), payment.amount(), payment.method());
        }

        for (SalePaymentRequest payment : salePayments) {
            jdbcTemplate.update("""
                    INSERT INTO payments (sale_id, customer_id, amount, method)
                    VALUES (?, ?, ?, ?)
                    """, saleId, resolvedCustomerId, money(payment.amount()), payment.method());
        }

        if (syncEventService != null) {
            syncEventService.publish("SALE_CREATED");
        }

        return new SaleResponse(
                saleId, invoiceNo, resolvedCustomerId, invoiceCustomerName, request.saleType(),
                subtotal, discount, total, paid, outstanding, OffsetDateTime.now(SHOP_ZONE), responseLines,
                previousBalance, previousArrearsPaid, totalPaymentReceived, totalBalanceAfter,
                customer == null ? null : customer.phone()
        );
    }

    @Transactional(readOnly = true)
    public List<SaleResponse> list() {
        return jdbcTemplate.query("""
                SELECT s.id, s.invoice_no, s.customer_id,
                       COALESCE(s.customer_name, c.name, 'Walk-in customer') AS customer_name,
                       c.phone AS customer_phone,
                       s.sale_type, s.subtotal, s.discount_amount, s.total_amount,
                       s.paid_amount, s.outstanding_amount, s.created_at,
                       s.previous_balance, s.previous_arrears_paid, s.total_payment_received
                FROM sales s LEFT JOIN customers c ON c.id = s.customer_id
                ORDER BY s.created_at DESC
                """, SALE_SUMMARY_MAPPER);
    }

    @Transactional(readOnly = true)
    public SaleResponse get(long id) {
        List<SaleResponse> sales = jdbcTemplate.query("""
                SELECT s.id, s.invoice_no, s.customer_id,
                       COALESCE(s.customer_name, c.name, 'Walk-in customer') AS customer_name,
                       c.phone AS customer_phone,
                       s.sale_type, s.subtotal, s.discount_amount, s.total_amount,
                       s.paid_amount, s.outstanding_amount, s.created_at,
                       s.previous_balance, s.previous_arrears_paid, s.total_payment_received
                FROM sales s LEFT JOIN customers c ON c.id = s.customer_id
                WHERE s.id = ?
                """, SALE_SUMMARY_MAPPER, id);
        if (sales.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Invoice not found");
        }

        SaleResponse sale = sales.getFirst();
        List<SaleLineResponse> items = jdbcTemplate.query("""
                SELECT si.id AS sale_item_id, si.product_id, si.sku, si.product_name,
                       si.quantity, si.unit_price, si.discount_type, si.discount_value,
                       si.discount_percentage, si.unit_discount_amount, si.final_unit_price,
                       si.discount_amount, si.net_sales_amount,
                       COALESCE(SUM(sri.quantity), 0) AS returned_quantity
                FROM sale_items si
                LEFT JOIN sales_return_items sri ON sri.sale_item_id = si.id
                WHERE si.sale_id = ?
                GROUP BY si.id
                ORDER BY si.id
                """, (rs, rowNum) -> new SaleLineResponse(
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
                rs.getLong("sale_item_id"),
                rs.getInt("returned_quantity")
        ), id);

        BigDecimal previousBalance = sale.previousBalance();
        BigDecimal previousArrearsPaid = sale.previousArrearsPaid();
        BigDecimal totalPaymentReceived = sale.totalPaymentReceived();
        if (previousBalance.signum() == 0 && previousArrearsPaid.signum() == 0) {
            BigDecimal otherOpenBalance = findOtherOpenBalance(sale);
            if (otherOpenBalance.signum() > 0) {
                previousBalance = otherOpenBalance;
            }
        }
        BigDecimal totalBalanceAfter = previousBalance
                .subtract(previousArrearsPaid)
                .add(sale.outstandingAmount())
                .max(BigDecimal.ZERO)
                .setScale(2, RoundingMode.HALF_UP);

        if (syncEventService != null) {
            syncEventService.publish("SALE_CREATED");
        }

        return new SaleResponse(
                sale.id(), sale.invoiceNo(), sale.customerId(), sale.customerName(), sale.saleType(),
                sale.subtotal(), sale.discountAmount(), sale.totalAmount(), sale.paidAmount(),
                sale.outstandingAmount(), sale.createdAt(), items,
                previousBalance, previousArrearsPaid, totalPaymentReceived, totalBalanceAfter,
                sale.customerPhone()
        );
    }

    private BigDecimal findOtherOpenBalance(SaleResponse sale) {
        if (sale.customerId() != null) {
            BigDecimal sum = jdbcTemplate.queryForObject("""
                    SELECT COALESCE(SUM(outstanding_amount), 0)
                    FROM sales
                    WHERE customer_id = ? AND id <> ? AND outstanding_amount > 0
                    """, BigDecimal.class, sale.customerId(), sale.id());
            return sum == null ? BigDecimal.ZERO.setScale(2) : money(sum);
        }
        if (sale.customerName() != null && !isGenericGuestName(sale.customerName()) && sale.customerName().trim().length() >= 3) {
            GuestCustomerIdentity identity = GuestCustomerIdentity.from(sale.customerName().trim());
            BigDecimal sum = jdbcTemplate.queryForObject("""
                    SELECT COALESCE(SUM(s.outstanding_amount), 0)
                    FROM sales s
                    WHERE s.customer_id IS NULL
                      AND s.id <> ?
                      AND s.outstanding_amount > 0
                      AND %s
                    """.formatted(identity.predicate("s.customer_name")), BigDecimal.class, sale.id(), identity.value());
            return sum == null ? BigDecimal.ZERO.setScale(2) : money(sum);
        }
        return BigDecimal.ZERO.setScale(2);
    }

    private String cleanCustomerName(String value) {
        return value == null || value.isBlank() ? "Walk-in customer" : value.trim();
    }

    private boolean isGenericGuestName(String value) {
        return value.equalsIgnoreCase("Guest Customer") || value.equalsIgnoreCase("Walk-in customer");
    }

    private CustomerBalance findOrCreateCreditCustomer(
            String rawName,
            String rawPhone,
            String saleType,
            BigDecimal outstanding
    ) {
        String cleanPhone = rawPhone == null || rawPhone.isBlank() ? null : rawPhone.trim();
        if (cleanPhone == null && GuestCustomerIdentity.from(rawName).phone()) {
            cleanPhone = rawName.trim();
        }
        String phoneDigits = cleanPhone == null ? "" : cleanPhone.replaceAll("[^0-9]+", "");

        List<CustomerBalance> existing = !phoneDigits.isEmpty()
                ? jdbcTemplate.query("""
                        SELECT id, name, phone, active, credit_limit, outstanding_balance
                        FROM customers
                        WHERE regexp_replace(COALESCE(phone, ''), '[^0-9]+', '', 'g') = ?
                        LIMIT 1
                        FOR UPDATE
                        """,
                        (rs, rowNum) -> new CustomerBalance(
                                rs.getLong("id"), rs.getString("name"), rs.getString("phone"),
                                rs.getBoolean("active"), rs.getBigDecimal("credit_limit"),
                                rs.getBigDecimal("outstanding_balance")
                        ), phoneDigits)
                : jdbcTemplate.query("""
                        SELECT id, name, phone, active, credit_limit, outstanding_balance
                        FROM customers
                        WHERE lower(trim(name)) = lower(trim(?))
                        LIMIT 1
                        FOR UPDATE
                        """,
                        (rs, rowNum) -> new CustomerBalance(
                                rs.getLong("id"), rs.getString("name"), rs.getString("phone"),
                                rs.getBoolean("active"), rs.getBigDecimal("credit_limit"),
                                rs.getBigDecimal("outstanding_balance")
                        ), rawName);

        if (!existing.isEmpty()) {
            CustomerBalance found = existing.getFirst();
            if (!found.active()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Active customer not found");
            }
            return found;
        }

        BigDecimal creditLimit = outstanding.max(new BigDecimal("100000.00")).setScale(2, RoundingMode.HALF_UP);
        Long newId = jdbcTemplate.queryForObject("""
                INSERT INTO customers
                    (name, phone, customer_type, credit_limit, opening_balance, outstanding_balance)
                VALUES (?, ?, ?, ?, 0, 0)
                RETURNING id
                """, Long.class, rawName.trim(), cleanPhone, saleType, creditLimit);
        if (newId == null) {
            return null;
        }
        return new CustomerBalance(
                newId,
                rawName.trim(),
                cleanPhone,
                true,
                creditLimit,
                BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP)
        );
    }

    private CustomerBalance lockCustomer(long id) {
        List<CustomerBalance> rows = jdbcTemplate.query("""
                SELECT id, name, phone, active, credit_limit, outstanding_balance
                FROM customers WHERE id = ? FOR UPDATE
                """,
                (rs, rowNum) -> new CustomerBalance(
                        rs.getLong("id"), rs.getString("name"), rs.getString("phone"),
                        rs.getBoolean("active"),
                        rs.getBigDecimal("credit_limit"), rs.getBigDecimal("outstanding_balance")
                ), id);
        if (rows.isEmpty() || !rows.getFirst().active()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Active customer not found");
        }
        return rows.getFirst();
    }

    private List<GuestInvoiceBalance> lockGuestInvoices(GuestCustomerIdentity identity) {
        return jdbcTemplate.query("""
                SELECT s.id, s.invoice_no, s.outstanding_amount
                FROM sales s
                WHERE s.customer_id IS NULL
                  AND s.outstanding_amount > 0
                  AND %s
                ORDER BY s.created_at ASC, s.id ASC
                FOR UPDATE
                """.formatted(identity.predicate("s.customer_name")), (rs, rowNum) -> new GuestInvoiceBalance(
                rs.getLong("id"),
                rs.getString("invoice_no"),
                rs.getBigDecimal("outstanding_amount")
        ), identity.value());
    }

    private LockedProduct lockProduct(long id) {
        List<LockedProduct> rows = jdbcTemplate.query("""
                SELECT p.id, p.name, p.sku, p.active, p.purchase_price, i.average_unit_cost,
                       p.retail_price, p.retail_discount_type, p.retail_discount_value,
                       p.wholesale_price, p.wholesale_discount_type, p.wholesale_discount_value,
                       i.quantity_on_hand
                FROM products p
                JOIN inventory i ON i.product_id = p.id
                WHERE p.id = ?
                FOR UPDATE OF p, i
                """,
                (rs, rowNum) -> new LockedProduct(
                        rs.getLong("id"), rs.getString("name"), rs.getString("sku"),
                        rs.getBoolean("active"),
                        rs.getBigDecimal("purchase_price"),
                        rs.getBigDecimal("average_unit_cost"),
                        rs.getBigDecimal("retail_price"),
                        rs.getString("retail_discount_type"),
                        rs.getBigDecimal("retail_discount_value"),
                        rs.getBigDecimal("wholesale_price"),
                        rs.getString("wholesale_discount_type"),
                        rs.getBigDecimal("wholesale_discount_value"),
                        rs.getInt("quantity_on_hand")
                ), id);
        if (rows.isEmpty() || !rows.getFirst().active()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Active product not found");
        }
        return rows.getFirst();
    }

    private Long resolveUserId(String username) {
        if (username == null || username.isBlank()) {
            return null;
        }
        List<Long> ids = jdbcTemplate.query(
                "SELECT id FROM users WHERE lower(username) = lower(?) LIMIT 1",
                (rs, rowNum) -> rs.getLong("id"),
                username.trim()
        );
        return ids.isEmpty() ? null : ids.getFirst();
    }

    private BigDecimal money(BigDecimal amount) {
        return amount.setScale(2, RoundingMode.HALF_UP);
    }

    private static final RowMapper<SaleResponse> SALE_SUMMARY_MAPPER = (rs, rowNum) -> {
        BigDecimal previousBalance = rs.getBigDecimal("previous_balance");
        BigDecimal previousArrearsPaid = rs.getBigDecimal("previous_arrears_paid");
        BigDecimal totalPaymentReceived = rs.getBigDecimal("total_payment_received");
        BigDecimal outstandingAmount = rs.getBigDecimal("outstanding_amount");
        BigDecimal totalBalanceAfter = previousBalance
                .subtract(previousArrearsPaid)
                .add(outstandingAmount)
                .max(BigDecimal.ZERO)
                .setScale(2, RoundingMode.HALF_UP);

        return new SaleResponse(
                rs.getLong("id"),
                rs.getString("invoice_no"),
                rs.getObject("customer_id", Long.class),
                rs.getString("customer_name"),
                rs.getString("sale_type"),
                rs.getBigDecimal("subtotal"),
                rs.getBigDecimal("discount_amount"),
                rs.getBigDecimal("total_amount"),
                rs.getBigDecimal("paid_amount"),
                outstandingAmount,
                rs.getObject("created_at", OffsetDateTime.class),
                List.of(),
                previousBalance,
                previousArrearsPaid,
                totalPaymentReceived,
                totalBalanceAfter,
                rs.getString("customer_phone")
        );
    };

    private record CustomerBalance(
            Long id, String name, String phone, boolean active, BigDecimal creditLimit, BigDecimal outstandingBalance
    ) {
    }

    private record LockedProduct(
            Long id, String name, String sku, boolean active, BigDecimal purchasePrice,
            BigDecimal averageUnitCost, BigDecimal retailPrice, String retailDiscountType,
            BigDecimal retailDiscountValue, BigDecimal wholesalePrice, String wholesaleDiscountType,
            BigDecimal wholesaleDiscountValue, int quantityOnHand
    ) {
    }

    private record PreparedLine(
            Long productId, int quantity, LockedProduct product, BigDecimal unitPrice, BigDecimal lineTotal,
            BigDecimal unitCost, BigDecimal cogsAmount, String discountType, BigDecimal discountValue,
            BigDecimal discountPercentage, BigDecimal unitDiscountAmount, BigDecimal finalUnitPrice,
            BigDecimal discountAmount, BigDecimal netSalesAmount
    ) {
    }

    private record GuestInvoiceBalance(Long id, String invoiceNo, BigDecimal outstandingAmount) {
    }

    private record GuestInvoicePayment(
            Long saleId, BigDecimal amount, BigDecimal invoiceOutstanding, String method
    ) {
    }
}
