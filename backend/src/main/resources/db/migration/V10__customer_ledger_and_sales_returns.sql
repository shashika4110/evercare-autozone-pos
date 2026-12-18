ALTER TABLE customers
    ADD COLUMN opening_balance NUMERIC(18, 2) NOT NULL DEFAULT 0;

ALTER TABLE customers
    DROP CONSTRAINT IF EXISTS customers_outstanding_balance_check;

ALTER TABLE customers
    ALTER COLUMN outstanding_balance TYPE NUMERIC(18, 2);

ALTER TABLE customer_ledger
    DROP CONSTRAINT IF EXISTS customer_ledger_balance_after_check;

ALTER TABLE customer_ledger
    ALTER COLUMN balance_after TYPE NUMERIC(18, 2);

CREATE OR REPLACE FUNCTION prevent_customer_ledger_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Customer ledger entries are append-only'
        USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER customer_ledger_append_only
BEFORE UPDATE OR DELETE ON customer_ledger
FOR EACH ROW EXECUTE FUNCTION prevent_customer_ledger_mutation();

CREATE TABLE sales_returns (
    id BIGSERIAL PRIMARY KEY,
    return_no VARCHAR(40) NOT NULL UNIQUE,
    sale_id BIGINT NOT NULL REFERENCES sales(id),
    total_amount NUMERIC(18, 2) NOT NULL CHECK (total_amount >= 0),
    refund_method VARCHAR(30) NOT NULL
        CHECK (refund_method IN ('CASH', 'CARD', 'BANK_TRANSFER', 'ACCOUNT_CREDIT')),
    notes VARCHAR(1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE SEQUENCE sales_return_number_seq START WITH 1;

CREATE INDEX idx_sales_returns_sale ON sales_returns (sale_id);

CREATE TABLE sales_return_items (
    id BIGSERIAL PRIMARY KEY,
    return_id BIGINT NOT NULL REFERENCES sales_returns(id),
    sale_item_id BIGINT NOT NULL REFERENCES sale_items(id),
    product_id BIGINT NOT NULL REFERENCES products(id),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    restocked BOOLEAN NOT NULL DEFAULT TRUE,
    unit_cost NUMERIC(18, 6) NOT NULL CHECK (unit_cost >= 0),
    refund_amount NUMERIC(18, 2) NOT NULL CHECK (refund_amount >= 0),
    cogs_reversed NUMERIC(18, 2) NOT NULL CHECK (cogs_reversed >= 0)
);

CREATE INDEX idx_sales_return_items_sale_item
    ON sales_return_items (sale_item_id);

CREATE TABLE sale_refunds (
    id BIGSERIAL PRIMARY KEY,
    return_id BIGINT NOT NULL REFERENCES sales_returns(id),
    amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
    method VARCHAR(30) NOT NULL CHECK (method IN ('CASH', 'CARD', 'BANK_TRANSFER')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_sale_refunds_return ON sale_refunds (return_id);
