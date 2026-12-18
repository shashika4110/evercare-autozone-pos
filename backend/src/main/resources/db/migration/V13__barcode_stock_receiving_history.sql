ALTER TABLE stock_movements
    ADD COLUMN IF NOT EXISTS barcode VARCHAR(100),
    ADD COLUMN IF NOT EXISTS previous_quantity INTEGER,
    ADD COLUMN IF NOT EXISTS supplier_name VARCHAR(180),
    ADD COLUMN IF NOT EXISTS reference_number VARCHAR(100),
    ADD COLUMN IF NOT EXISTS performed_by VARCHAR(120),
    ADD COLUMN IF NOT EXISTS client_request_id VARCHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS uq_stock_movements_client_request
    ON stock_movements (client_request_id)
    WHERE client_request_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_stock_movements_product_ref_ci
    ON stock_movements (product_id, lower(reference_number))
    WHERE movement_type = 'STOCK_RECEIVING' AND reference_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_stock_movements_type_date
    ON stock_movements (movement_type, created_at DESC, id DESC);
