-- Barcode column already exists (V3). Keep multiple products without barcodes (NULL),
-- and prevent the same barcode from being assigned to different products regardless of case.
UPDATE products
SET barcode = NULL
WHERE barcode IS NOT NULL AND btrim(barcode) = '';

CREATE UNIQUE INDEX IF NOT EXISTS ux_products_barcode_lower
    ON products (lower(barcode))
    WHERE barcode IS NOT NULL;
