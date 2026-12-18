package com.autospare.dto.inventory;

import java.math.BigDecimal;

public record InventoryItemResponse(
        Long productId,
        String sku,
        String barcode,
        String productName,
        String categoryName,
        int quantityOnHand,
        int minimumStock,
        String unit,
        boolean lowStock,
        BigDecimal averageUnitCost,
        BigDecimal inventoryValue
) {
}
