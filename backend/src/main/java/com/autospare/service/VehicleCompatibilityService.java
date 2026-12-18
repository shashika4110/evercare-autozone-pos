package com.autospare.service;

import com.autospare.dto.catalog.VehicleCompatibilityRequest;
import com.autospare.dto.catalog.VehicleCompatibilityResponse;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

@Service
public class VehicleCompatibilityService {
    private final JdbcTemplate jdbcTemplate;

    public VehicleCompatibilityService(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Transactional
    public void replace(long productId, List<VehicleCompatibilityRequest> requestedFitments) {
        List<VehicleCompatibilityRequest> fitments = requestedFitments == null ? List.of() : requestedFitments;
        Set<FitmentKey> uniqueFitments = new HashSet<>();

        for (VehicleCompatibilityRequest fitment : fitments) {
            String make = cleanRequired(fitment.make(), "Vehicle make");
            String model = cleanRequired(fitment.model(), "Vehicle model");
            String engineType = cleanOptional(fitment.engineType());
            if (fitment.yearFrom() != null && fitment.yearTo() != null
                    && fitment.yearFrom() > fitment.yearTo()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Vehicle year range is invalid");
            }
            FitmentKey key = new FitmentKey(
                    normalize(make), normalize(model), normalize(engineType),
                    fitment.yearFrom(), fitment.yearTo()
            );
            if (!uniqueFitments.add(key)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Duplicate vehicle compatibility entry");
            }
        }

        jdbcTemplate.update("DELETE FROM product_vehicle_fitments WHERE product_id = ?", productId);
        for (VehicleCompatibilityRequest fitment : fitments) {
            String make = cleanRequired(fitment.make(), "Vehicle make");
            String model = cleanRequired(fitment.model(), "Vehicle model");
            String engineType = cleanOptional(fitment.engineType());
            jdbcTemplate.update("INSERT INTO vehicle_makes (name) VALUES (?) ON CONFLICT DO NOTHING", make);
            Long makeId = jdbcTemplate.queryForObject(
                    "SELECT id FROM vehicle_makes WHERE lower(name) = lower(?)", Long.class, make
            );
            if (makeId == null) {
                throw new IllegalStateException("Could not save vehicle make");
            }

            jdbcTemplate.update("""
                    INSERT INTO vehicle_models (make_id, name) VALUES (?, ?)
                    ON CONFLICT DO NOTHING
                    """, makeId, model);
            Long modelId = jdbcTemplate.queryForObject("""
                    SELECT id FROM vehicle_models
                    WHERE make_id = ? AND lower(name) = lower(?)
                    """, Long.class, makeId, model);
            if (modelId == null) {
                throw new IllegalStateException("Could not save vehicle model");
            }

            if (engineType != null) {
                jdbcTemplate.update("""
                        INSERT INTO vehicle_variants (model_id, engine_type) VALUES (?, ?)
                        ON CONFLICT DO NOTHING
                        """, modelId, engineType);
            } else {
                jdbcTemplate.update("""
                        INSERT INTO vehicle_variants (model_id, engine_type) VALUES (?, NULL)
                        ON CONFLICT DO NOTHING
                        """, modelId);
            }
            Long variantId = engineType == null
                    ? jdbcTemplate.queryForObject("""
                            SELECT id FROM vehicle_variants WHERE model_id = ? AND engine_type IS NULL
                            """, Long.class, modelId)
                    : jdbcTemplate.queryForObject("""
                            SELECT id FROM vehicle_variants
                            WHERE model_id = ? AND lower(engine_type) = lower(?)
                            """, Long.class, modelId, engineType);
            if (variantId == null) {
                throw new IllegalStateException("Could not save vehicle engine type");
            }
            jdbcTemplate.update("""
                    INSERT INTO product_vehicle_fitments (product_id, vehicle_variant_id, year_from, year_to)
                    VALUES (?, ?, ?, ?)
                    """, productId, variantId, fitment.yearFrom(), fitment.yearTo());
        }
    }

    @Transactional(readOnly = true)
    public Map<Long, List<VehicleCompatibilityResponse>> listForProducts(List<Long> productIds) {
        Map<Long, List<VehicleCompatibilityResponse>> results = new LinkedHashMap<>();
        productIds.forEach(id -> results.put(id, new ArrayList<>()));
        if (productIds.isEmpty()) {
            return results;
        }

        String placeholders = String.join(",", java.util.Collections.nCopies(productIds.size(), "?"));
        String sql = """
                SELECT pvf.product_id, vmk.name AS make, vmd.name AS model, vv.engine_type,
                       pvf.year_from, pvf.year_to
                FROM product_vehicle_fitments pvf
                JOIN vehicle_variants vv ON vv.id = pvf.vehicle_variant_id
                JOIN vehicle_models vmd ON vmd.id = vv.model_id
                JOIN vehicle_makes vmk ON vmk.id = vmd.make_id
                WHERE pvf.product_id IN (%s)
                ORDER BY lower(vmk.name), lower(vmd.name), lower(COALESCE(vv.engine_type, '')),
                         pvf.year_from NULLS FIRST, pvf.year_to NULLS LAST
                """.formatted(placeholders);
        jdbcTemplate.query(sql, rs -> {
            results.get(rs.getLong("product_id")).add(new VehicleCompatibilityResponse(
                    rs.getString("make"),
                    rs.getString("model"),
                    rs.getString("engine_type"),
                    rs.getObject("year_from", Integer.class),
                    rs.getObject("year_to", Integer.class)
            ));
        }, productIds.toArray());
        return results;
    }

    private String cleanRequired(String value, String field) {
        if (value == null || value.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, field + " is required");
        }
        return value.trim();
    }

    private String cleanOptional(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private String normalize(String value) {
        return value == null ? "" : value.toLowerCase(Locale.ROOT);
    }

    private record FitmentKey(String make, String model, String engineType, Integer yearFrom, Integer yearTo) {
    }
}
