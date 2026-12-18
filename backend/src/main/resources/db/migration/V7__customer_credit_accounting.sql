ALTER TABLE sales
    ADD COLUMN credit_amount NUMERIC(12, 2) NOT NULL DEFAULT 0
        CHECK (credit_amount >= 0);

UPDATE sales
SET credit_amount = outstanding_amount;

UPDATE customers c
SET outstanding_balance = COALESCE((
    SELECT SUM(s.outstanding_amount)
    FROM sales s
    WHERE s.customer_id = c.id
), 0);

CREATE UNIQUE INDEX uq_customers_phone_digits
    ON customers (regexp_replace(phone, '[^0-9]+', '', 'g'))
    WHERE phone IS NOT NULL
      AND regexp_replace(phone, '[^0-9]+', '', 'g') <> '';
