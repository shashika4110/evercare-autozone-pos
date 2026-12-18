package com.autospare;

import com.autospare.dto.customers.CustomerPaymentRequest;
import com.autospare.dto.customers.CustomerRequest;
import com.autospare.dto.inventory.PurchaseReceiptItemRequest;
import com.autospare.dto.inventory.PurchaseReceiptRequest;
import com.autospare.dto.inventory.PurchaseReturnItemRequest;
import com.autospare.dto.inventory.PurchaseReturnRequest;
import com.autospare.dto.sales.CheckoutRequest;
import com.autospare.dto.sales.SaleItemRequest;
import com.autospare.dto.sales.SalesReturnItemRequest;
import com.autospare.dto.sales.SalesReturnRequest;
import com.autospare.service.CustomerPaymentService;
import com.autospare.service.CustomerService;
import com.autospare.service.PurchaseService;
import com.autospare.service.SalesReturnService;
import com.autospare.service.SalesService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

@SpringBootTest
@Transactional
class InventoryAndLedgerAccountingTest {
    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private PurchaseService purchaseService;

    @Autowired
    private SalesService salesService;

    @Autowired
    private SalesReturnService salesReturnService;

    @Autowired
    private CustomerService customerService;

    @Autowired
    private CustomerPaymentService customerPaymentService;

    @Test
    void preservesMovingAverageCostAndBalancesThroughReceiptSaleReturnAndPayment() {
        long productId = createProduct();
        var receipt = purchaseService.receive(new PurchaseReceiptRequest(
                "Supplier " + UUID.randomUUID(),
                null,
                null,
                List.of(new PurchaseReceiptItemRequest(productId, 10, new BigDecimal("200.00")))
        ));
        assertDecimal("150.000000", scalar("SELECT average_unit_cost FROM inventory WHERE product_id = ?", productId));
        assertEquals(20, scalarInt("SELECT quantity_on_hand FROM inventory WHERE product_id = ?", productId));

        purchaseService.returnToSupplier(receipt.id(), new PurchaseReturnRequest(
                null,
                List.of(new PurchaseReturnItemRequest(receipt.items().getFirst().id(), 1))
        ));
        assertDecimal("150.000000", scalar("SELECT average_unit_cost FROM inventory WHERE product_id = ?", productId));

        var customer = customerService.create(new CustomerRequest(
                "Ledger " + UUID.randomUUID(),
                null,
                null,
                null,
                "RETAIL",
                new BigDecimal("1000.00"),
                null,
                new BigDecimal("25.00")
        ));
        var sale = salesService.checkout(new CheckoutRequest(
                customer.id(),
                null,
                "RETAIL",
                new BigDecimal("50.00"),
                List.of(new SaleItemRequest(productId, 2)),
                List.of()
        ));
        assertDecimal("350.00", sale.totalAmount());
        assertDecimal("375.00", scalar("SELECT outstanding_balance FROM customers WHERE id = ?", customer.id()));
        assertDecimal("300.00", scalar("SELECT cogs_amount FROM sale_items WHERE sale_id = ?", sale.id()));

        long saleItemId = scalarLong("SELECT id FROM sale_items WHERE sale_id = ?", sale.id());
        var salesReturn = salesReturnService.record(sale.id(), new SalesReturnRequest(
                "ACCOUNT_CREDIT",
                "Returned one item",
                List.of(new SalesReturnItemRequest(saleItemId, 1, true))
        ));
        assertDecimal("175.00", salesReturn.invoiceOutstanding());
        assertDecimal("200.00", scalar("SELECT outstanding_balance FROM customers WHERE id = ?", customer.id()));

        customerPaymentService.record(customer.id(), new CustomerPaymentRequest(
                sale.id(),
                new BigDecimal("50.00"),
                "CASH",
                null
        ));
        assertDecimal("150.00", scalar("SELECT outstanding_balance FROM customers WHERE id = ?", customer.id()));
        assertEquals(18, scalarInt("SELECT quantity_on_hand FROM inventory WHERE product_id = ?", productId));
        assertDecimal("150.000000", scalar("SELECT average_unit_cost FROM inventory WHERE product_id = ?", productId));
        assertDecimal("175.00", scalar("SELECT SUM(total_amount - returned_amount) FROM sales WHERE id = ?", sale.id()));
        assertDecimal("25.00", scalar("""
                SELECT SUM(si.net_sales_amount - si.cogs_amount)
                       + SUM(COALESCE(sri.cogs_reversed - sri.refund_amount, 0))
                FROM sale_items si
                LEFT JOIN sales_return_items sri ON sri.sale_item_id = si.id
                WHERE si.sale_id = ?
                """, sale.id()));
        assertEquals(4, scalarInt("SELECT COUNT(*) FROM customer_ledger WHERE customer_id = ?", customer.id()));
    }

    @Test
    void preventsUpdatesToCustomerLedgerHistory() {
        var customer = customerService.create(new CustomerRequest(
                "Append only " + UUID.randomUUID(),
                null,
                null,
                null,
                "RETAIL",
                new BigDecimal("100.00"),
                null,
                new BigDecimal("10.00")
        ));
        long entryId = scalarLong("SELECT id FROM customer_ledger WHERE customer_id = ?", customer.id());

        assertThrows(DataAccessException.class, () -> jdbcTemplate.update(
                "UPDATE customer_ledger SET description = 'rewritten' WHERE id = ?",
                entryId
        ));
    }

    private long createProduct() {
        String suffix = UUID.randomUUID().toString();
        Long categoryId = jdbcTemplate.queryForObject(
                "INSERT INTO categories (name) VALUES (?) RETURNING id",
                Long.class,
                "Costing test " + suffix
        );
        Long productId = jdbcTemplate.queryForObject("""
                INSERT INTO products
                    (sku, name, category_id, purchase_price, retail_price, wholesale_price)
                VALUES (?, ?, ?, 100.00, 200.00, 180.00)
                RETURNING id
                """, Long.class, "COST-" + suffix, "Costing product " + suffix, categoryId);
        jdbcTemplate.update("""
                INSERT INTO inventory (product_id, quantity_on_hand, average_unit_cost)
                VALUES (?, 10, 100.000000)
                """, productId);
        return productId;
    }

    private BigDecimal scalar(String sql, Object parameter) {
        return jdbcTemplate.queryForObject(sql, BigDecimal.class, parameter);
    }

    private long scalarLong(String sql, Object parameter) {
        return jdbcTemplate.queryForObject(sql, Long.class, parameter);
    }

    private int scalarInt(String sql, Object parameter) {
        return jdbcTemplate.queryForObject(sql, Integer.class, parameter);
    }

    private void assertDecimal(String expected, BigDecimal actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual));
    }
}
