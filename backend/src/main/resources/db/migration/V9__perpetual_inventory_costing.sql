CREATE SEQUENCE purchase_receipt_number_seq START WITH 1;
CREATE SEQUENCE purchase_return_number_seq START WITH 1;

ALTER TABLE inventory
    ADD COLUMN average_unit_cost NUMERIC(18, 6);

UPDATE inventory i
SET average_unit_cost = p.purchase_price
FROM products p
WHERE p.id = i.product_id;

ALTER TABLE inventory
    ALTER COLUMN average_unit_cost SET DEFAULT 0,
    ALTER COLUMN average_unit_cost SET NOT NULL;

ALTER TABLE stock_movements
    ADD COLUMN unit_cost NUMERIC(18, 6),
    ADD COLUMN inventory_value_change NUMERIC(18, 2),
    ADD COLUMN average_cost_after NUMERIC(18, 6),
    ADD COLUMN reference_type VARCHAR(40),
    ADD COLUMN reference_id BIGINT;

ALTER TABLE sale_items
    ALTER COLUMN unit_cost TYPE NUMERIC(18, 6),
    ADD COLUMN discount_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
    ADD COLUMN net_sales_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
    ADD COLUMN cogs_amount NUMERIC(18, 2) NOT NULL DEFAULT 0;

WITH line_shares AS (
    SELECT si.id,
           s.discount_amount,
           CASE
               WHEN s.subtotal = 0 THEN 0
               ELSE ROUND(s.discount_amount * si.line_total / s.subtotal, 2)
           END AS rounded_share,
           ROW_NUMBER() OVER (PARTITION BY si.sale_id ORDER BY si.id DESC) AS reverse_row,
           SUM(CASE
                   WHEN s.subtotal = 0 THEN 0
                   ELSE ROUND(s.discount_amount * si.line_total / s.subtotal, 2)
               END) OVER (PARTITION BY si.sale_id) AS rounded_total
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
)
UPDATE sale_items si
SET discount_amount = CASE
        WHEN ls.reverse_row = 1 THEN ls.discount_amount - (ls.rounded_total - ls.rounded_share)
        ELSE ls.rounded_share
    END,
    net_sales_amount = si.line_total - CASE
        WHEN ls.reverse_row = 1 THEN ls.discount_amount - (ls.rounded_total - ls.rounded_share)
        ELSE ls.rounded_share
    END,
    cogs_amount = ROUND(si.unit_cost * si.quantity, 2)
FROM line_shares ls
WHERE si.id = ls.id;

ALTER TABLE sales
    ADD COLUMN returned_amount NUMERIC(18, 2) NOT NULL DEFAULT 0
        CHECK (returned_amount >= 0);

CREATE TABLE suppliers (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(180) NOT NULL,
    phone VARCHAR(50),
    email VARCHAR(254),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX uq_suppliers_name_ci ON suppliers (lower(name));

CREATE TABLE purchase_receipts (
    id BIGSERIAL PRIMARY KEY,
    receipt_no VARCHAR(40) NOT NULL UNIQUE,
    supplier_id BIGINT NOT NULL REFERENCES suppliers(id),
    total_amount NUMERIC(18, 2) NOT NULL CHECK (total_amount >= 0),
    notes VARCHAR(1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE purchase_receipt_items (
    id BIGSERIAL PRIMARY KEY,
    receipt_id BIGINT NOT NULL REFERENCES purchase_receipts(id),
    product_id BIGINT NOT NULL REFERENCES products(id),
    product_name VARCHAR(200) NOT NULL,
    sku VARCHAR(80) NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_cost NUMERIC(18, 6) NOT NULL CHECK (unit_cost >= 0),
    line_total NUMERIC(18, 2) NOT NULL CHECK (line_total >= 0)
);

CREATE INDEX idx_purchase_receipt_items_receipt
    ON purchase_receipt_items (receipt_id);

CREATE TABLE purchase_returns (
    id BIGSERIAL PRIMARY KEY,
    return_no VARCHAR(40) NOT NULL UNIQUE,
    receipt_id BIGINT NOT NULL REFERENCES purchase_receipts(id),
    total_amount NUMERIC(18, 2) NOT NULL CHECK (total_amount >= 0),
    notes VARCHAR(1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE purchase_return_items (
    id BIGSERIAL PRIMARY KEY,
    return_id BIGINT NOT NULL REFERENCES purchase_returns(id),
    receipt_item_id BIGINT NOT NULL REFERENCES purchase_receipt_items(id),
    product_id BIGINT NOT NULL REFERENCES products(id),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_cost NUMERIC(18, 6) NOT NULL CHECK (unit_cost >= 0),
    inventory_unit_cost NUMERIC(18, 6) NOT NULL CHECK (inventory_unit_cost >= 0),
    line_total NUMERIC(18, 2) NOT NULL CHECK (line_total >= 0)
);

CREATE INDEX idx_purchase_return_items_receipt_item
    ON purchase_return_items (receipt_item_id);
