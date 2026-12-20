ALTER TABLE products
    ADD COLUMN IF NOT EXISTS retail_discount_type VARCHAR(20) NOT NULL DEFAULT 'PERCENTAGE'
        CHECK (retail_discount_type IN ('PERCENTAGE', 'FIXED_AMOUNT')),
    ADD COLUMN IF NOT EXISTS retail_discount_value NUMERIC(12, 2) NOT NULL DEFAULT 0
        CHECK (retail_discount_value >= 0),
    ADD COLUMN IF NOT EXISTS wholesale_discount_type VARCHAR(20) NOT NULL DEFAULT 'PERCENTAGE'
        CHECK (wholesale_discount_type IN ('PERCENTAGE', 'FIXED_AMOUNT')),
    ADD COLUMN IF NOT EXISTS wholesale_discount_value NUMERIC(12, 2) NOT NULL DEFAULT 0
        CHECK (wholesale_discount_value >= 0);

ALTER TABLE sale_items
    ADD COLUMN IF NOT EXISTS discount_type VARCHAR(20) NOT NULL DEFAULT 'FIXED_AMOUNT'
        CHECK (discount_type IN ('PERCENTAGE', 'FIXED_AMOUNT')),
    ADD COLUMN IF NOT EXISTS discount_value NUMERIC(12, 2) NOT NULL DEFAULT 0
        CHECK (discount_value >= 0),
    ADD COLUMN IF NOT EXISTS discount_percentage NUMERIC(7, 2) NOT NULL DEFAULT 0
        CHECK (discount_percentage >= 0),
    ADD COLUMN IF NOT EXISTS unit_discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0
        CHECK (unit_discount_amount >= 0),
    ADD COLUMN IF NOT EXISTS final_unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0
        CHECK (final_unit_price >= 0);

UPDATE sale_items
SET unit_discount_amount = CASE
        WHEN quantity > 0 THEN ROUND(discount_amount / quantity, 2)
        ELSE 0
    END,
    discount_value = CASE
        WHEN quantity > 0 THEN ROUND(discount_amount / quantity, 2)
        ELSE 0
    END,
    discount_percentage = CASE
        WHEN unit_price > 0 AND quantity > 0
            THEN ROUND(((discount_amount / quantity) / unit_price) * 100, 2)
        ELSE 0
    END,
    final_unit_price = CASE
        WHEN quantity > 0 THEN GREATEST(0, ROUND(net_sales_amount / quantity, 2))
        ELSE unit_price
    END
WHERE final_unit_price = 0 AND (unit_price > 0 OR net_sales_amount > 0);
