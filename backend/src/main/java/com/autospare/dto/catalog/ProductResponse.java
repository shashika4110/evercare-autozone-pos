package com.autospare.dto.catalog;

import java.math.BigDecimal;
import java.util.List;

public record ProductResponse(
        Long id,
        String sku,
        String barcode,
        String name,
        Long categoryId,
        String categoryName,
        Long brandId,
        String brandName,
        String partNumber,
        String description,
        BigDecimal purchasePrice,
        BigDecimal retailPrice,
        String retailDiscountType,
        BigDecimal retailDiscountValue,
        BigDecimal retailDiscountAmount,
        BigDecimal finalRetailPrice,
        BigDecimal wholesalePrice,
        String wholesaleDiscountType,
        BigDecimal wholesaleDiscountValue,
        BigDecimal wholesaleDiscountAmount,
        BigDecimal finalWholesalePrice,
        int currentStock,
        int minimumStock,
        String unit,
        boolean active,
        List<VehicleCompatibilityResponse> compatibleVehicles
) {
}
