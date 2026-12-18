package com.autospare.repository;

import com.autospare.entity.Product;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface ProductRepository extends JpaRepository<Product, Long> {
    @Query(value = """
            SELECT p.*
            FROM products p
            WHERE (:includeInactive = TRUE OR p.active = TRUE)
              AND (:categoryId IS NULL OR p.category_id = :categoryId)
              AND (:search = '' OR
                   lower(p.name) LIKE lower('%' || :search || '%') OR
                   lower(p.sku) LIKE lower('%' || :search || '%') OR
                   lower(COALESCE(p.barcode, '')) LIKE lower('%' || :search || '%') OR
                   lower(COALESCE(p.part_number, '')) LIKE lower('%' || :search || '%'))
              AND (
                   (:make = '' AND :model = '' AND :year IS NULL AND :engineType = '')
                   OR EXISTS (
                       SELECT 1
                       FROM product_vehicle_fitments pvf
                       JOIN vehicle_variants vv ON vv.id = pvf.vehicle_variant_id
                       JOIN vehicle_models vmd ON vmd.id = vv.model_id
                       JOIN vehicle_makes vmk ON vmk.id = vmd.make_id
                       WHERE pvf.product_id = p.id
                         AND (:make = '' OR lower(vmk.name) = lower(:make))
                         AND (:model = '' OR lower(vmd.name) = lower(:model))
                         AND (:year IS NULL OR
                              (pvf.year_from IS NULL OR pvf.year_from <= :year)
                              AND (pvf.year_to IS NULL OR pvf.year_to >= :year))
                         AND (:engineType = '' OR vv.engine_type IS NULL
                              OR lower(vv.engine_type) = lower(:engineType))
                   )
              )
            ORDER BY p.name
            """, nativeQuery = true)
    List<Product> search(
            @Param("search") String search,
            @Param("categoryId") Long categoryId,
            @Param("includeInactive") boolean includeInactive,
            @Param("make") String make,
            @Param("model") String model,
            @Param("year") Integer year,
            @Param("engineType") String engineType
    );

    Optional<Product> findByBarcodeIgnoreCase(String barcode);

    boolean existsBySkuIgnoreCase(String sku);
    boolean existsByBarcodeIgnoreCase(String barcode);
    boolean existsBySkuIgnoreCaseAndIdNot(String sku, Long id);
    boolean existsByBarcodeIgnoreCaseAndIdNot(String barcode, Long id);
}
