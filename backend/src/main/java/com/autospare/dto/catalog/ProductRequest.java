package com.autospare.dto.catalog;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import jakarta.validation.Valid;

import java.math.BigDecimal;
import java.util.List;

public record ProductRequest(
        @NotBlank @Size(max = 80) String sku,
        @Size(max = 100) String barcode,
        @NotBlank @Size(max = 200) String name,
        @NotNull @PositiveOrZero Long categoryId,
        Long brandId,
        @Size(max = 100) String partNumber,
        @Size(max = 5000) String description,
        @NotNull @PositiveOrZero BigDecimal purchasePrice,
        @NotNull @PositiveOrZero BigDecimal retailPrice,
        @NotNull @PositiveOrZero BigDecimal wholesalePrice,
        @NotNull @Min(0) Integer minimumStock,
        @NotBlank @Size(max = 30) String unit,
        @Min(0) Integer initialStock,
        List<@Valid VehicleCompatibilityRequest> compatibleVehicles,
        String retailDiscountType,
        @PositiveOrZero BigDecimal retailDiscountValue,
        String wholesaleDiscountType,
        @PositiveOrZero BigDecimal wholesaleDiscountValue
) {
    public ProductRequest {
        compatibleVehicles = compatibleVehicles == null ? List.of() : List.copyOf(compatibleVehicles);
        retailDiscountType = retailDiscountType == null || retailDiscountType.isBlank()
                ? "PERCENTAGE"
                : retailDiscountType.trim().toUpperCase();
        retailDiscountValue = retailDiscountValue == null ? BigDecimal.ZERO : retailDiscountValue;
        wholesaleDiscountType = wholesaleDiscountType == null || wholesaleDiscountType.isBlank()
                ? "PERCENTAGE"
                : wholesaleDiscountType.trim().toUpperCase();
        wholesaleDiscountValue = wholesaleDiscountValue == null ? BigDecimal.ZERO : wholesaleDiscountValue;
    }

    public ProductRequest(
            String sku,
            String barcode,
            String name,
            Long categoryId,
            Long brandId,
            String partNumber,
            String description,
            BigDecimal purchasePrice,
            BigDecimal retailPrice,
            BigDecimal wholesalePrice,
            Integer minimumStock,
            String unit,
            Integer initialStock,
            List<VehicleCompatibilityRequest> compatibleVehicles
    ) {
        this(sku, barcode, name, categoryId, brandId, partNumber, description, purchasePrice,
                retailPrice, wholesalePrice, minimumStock, unit, initialStock, compatibleVehicles,
                "PERCENTAGE", BigDecimal.ZERO, "PERCENTAGE", BigDecimal.ZERO);
    }

    public ProductRequest(
            String sku,
            String barcode,
            String name,
            Long categoryId,
            Long brandId,
            String partNumber,
            String description,
            BigDecimal purchasePrice,
            BigDecimal retailPrice,
            BigDecimal wholesalePrice,
            Integer minimumStock,
            String unit,
            Integer initialStock
    ) {
        this(sku, barcode, name, categoryId, brandId, partNumber, description, purchasePrice,
                retailPrice, wholesalePrice, minimumStock, unit, initialStock, List.of(),
                "PERCENTAGE", BigDecimal.ZERO, "PERCENTAGE", BigDecimal.ZERO);
    }
}
