CREATE TABLE vehicle_makes (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL CHECK (btrim(name) <> '')
);

CREATE UNIQUE INDEX uq_vehicle_makes_name_ci
    ON vehicle_makes (lower(name));

CREATE TABLE vehicle_models (
    id BIGSERIAL PRIMARY KEY,
    make_id BIGINT NOT NULL REFERENCES vehicle_makes(id),
    name VARCHAR(100) NOT NULL CHECK (btrim(name) <> '')
);

CREATE UNIQUE INDEX uq_vehicle_models_make_name_ci
    ON vehicle_models (make_id, lower(name));

CREATE TABLE vehicle_variants (
    id BIGSERIAL PRIMARY KEY,
    model_id BIGINT NOT NULL REFERENCES vehicle_models(id),
    engine_type VARCHAR(100),
    CHECK (engine_type IS NULL OR btrim(engine_type) <> '')
);

CREATE UNIQUE INDEX uq_vehicle_variants_model_engine_ci
    ON vehicle_variants (model_id, lower(COALESCE(engine_type, '')));

CREATE TABLE product_vehicle_fitments (
    id BIGSERIAL PRIMARY KEY,
    product_id BIGINT NOT NULL REFERENCES products(id),
    vehicle_variant_id BIGINT NOT NULL REFERENCES vehicle_variants(id),
    year_from SMALLINT,
    year_to SMALLINT,
    CHECK (year_from IS NULL OR year_to IS NULL OR year_from <= year_to)
);

CREATE INDEX idx_product_vehicle_fitments_product
    ON product_vehicle_fitments (product_id);
CREATE INDEX idx_product_vehicle_fitments_variant
    ON product_vehicle_fitments (vehicle_variant_id);

INSERT INTO vehicle_makes (name)
SELECT DISTINCT ON (lower(btrim(vehicle_make))) btrim(vehicle_make)
FROM vehicle_compatibilities
WHERE btrim(vehicle_make) <> ''
ORDER BY lower(btrim(vehicle_make)), btrim(vehicle_make)
ON CONFLICT DO NOTHING;

INSERT INTO vehicle_models (make_id, name)
SELECT DISTINCT ON (lower(btrim(vc.vehicle_make)), lower(btrim(vc.vehicle_model)))
       vmk.id, btrim(vc.vehicle_model)
FROM vehicle_compatibilities vc
JOIN vehicle_makes vmk ON lower(vmk.name) = lower(btrim(vc.vehicle_make))
WHERE btrim(vc.vehicle_make) <> '' AND btrim(vc.vehicle_model) <> ''
ORDER BY lower(btrim(vc.vehicle_make)), lower(btrim(vc.vehicle_model)), btrim(vc.vehicle_model)
ON CONFLICT DO NOTHING;

INSERT INTO vehicle_variants (model_id, engine_type)
SELECT DISTINCT vmd.id, NULL
FROM vehicle_compatibilities vc
JOIN vehicle_makes vmk ON lower(vmk.name) = lower(btrim(vc.vehicle_make))
JOIN vehicle_models vmd ON vmd.make_id = vmk.id
    AND lower(vmd.name) = lower(btrim(vc.vehicle_model))
WHERE btrim(vc.vehicle_make) <> '' AND btrim(vc.vehicle_model) <> ''
ON CONFLICT DO NOTHING;

INSERT INTO product_vehicle_fitments (product_id, vehicle_variant_id, year_from, year_to)
SELECT vc.product_id, vv.id, vc.year_from, vc.year_to
FROM vehicle_compatibilities vc
JOIN vehicle_makes vmk ON lower(vmk.name) = lower(btrim(vc.vehicle_make))
JOIN vehicle_models vmd ON vmd.make_id = vmk.id
    AND lower(vmd.name) = lower(btrim(vc.vehicle_model))
JOIN vehicle_variants vv ON vv.model_id = vmd.id AND vv.engine_type IS NULL
WHERE btrim(vc.vehicle_make) <> '' AND btrim(vc.vehicle_model) <> ''
  AND NOT EXISTS (
      SELECT 1
      FROM product_vehicle_fitments pvf
      WHERE pvf.product_id = vc.product_id
        AND pvf.vehicle_variant_id = vv.id
        AND pvf.year_from IS NOT DISTINCT FROM vc.year_from
        AND pvf.year_to IS NOT DISTINCT FROM vc.year_to
  );
