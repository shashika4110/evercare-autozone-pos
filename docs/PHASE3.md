# Phase 3: Product Catalog, Compatibility, and Accounting

## Implemented

- PostgreSQL categories, brands, products, inventory, stock movements, and normalized vehicle make/model/engine/fitment tables.
- Authenticated category list/create/update/deactivate endpoints.
- Authenticated brand list/create endpoints.
- Authenticated product list/search/filter, details, create, update, and safe deactivate endpoints.
- Product SKU/barcode uniqueness, LKR decimal prices, category validation, opening stock, and initial stock movement.
- React product list, search, category filter, add/edit form, inline category creation, low-stock indication, and safe deactivation confirmation.
- Inventory list/search/low-stock filters and audited, non-negative manual stock adjustments.
- Customer list/search and create/update/deactivate endpoints with credit limits and outstanding balances.
- Search by customer name, normalized phone, or customer ID; duplicate phone numbers are blocked.
- Customer account profiles show totals, invoices with purchased items, payment history, and immutable credit-ledger entries.
- Partial payments can be recorded against a specific open invoice, updating invoice and account balances transactionally.
- Opening balances, append-only ledger adjustments, date-ranged account statements, and customer-wise outstanding reports are supported.
- Owner dashboard and customer-balance report show credit sales, payments received, and outstanding balances, including account opening balances and guest arrears.
- POS cart with retail/wholesale pricing, split payments, server-side price and stock checks, invoice numbering, transactional stock deduction, and customer ledger entries.
- Vehicle make, model, year-range, and engine filters are available for product search and Billing Sales; fitments appear with product results and details.
- Inventory is valued using moving weighted-average cost, seeded from existing product purchase prices. Purchase receipts and supplier returns are recorded with costed stock movements.
- Sales retain sale-time unit-cost, allocated discount, net sales, and COGS snapshots. Dashboard gross profit uses net sales less COGS.
- Sales returns preserve original sale costs, can restock returned items, adjust invoice/customer balances, and record cash refunds or customer-account credit.
- Billing Sales looks up unregistered guest invoices by the same entered name or normalized phone number and shows previous unpaid balances and invoices without adding the person to the customer register.
- Unregistered guest credit sales require a name or phone identifier; staff can record invoice-specific partial payments or enter a payment without a new sale, allocating it oldest-invoice-first across matching guest sales. During checkout, one payment can also cover guest arrears and the current sale, applying to older invoices first and the remainder to the new invoice while preserving each invoice's history.
- An Invoices page lists saved sales, supports search, loads invoice line details, and downloads invoices as PDFs.
- API business errors return their intended HTTP status and message to the frontend.

## Remaining work

- Full brand management screen.
- Product image upload.
- Product-specific stock movement history.
- Supplier directory and supplier assignment on products.
- Additional integration coverage for unusual discount allocation, supplier-return cost variances, and concurrent checkout/payment contention.

Existing inventory opening values use each product's current purchase price as an explicitly approved estimate; they are not historical receipt-cost evidence.
