package com.autospare.dto.dashboard;

public record LowStockAlertResponse(
        Long productId,
        String productName,
        String sku,
        int currentStock,
        int minimumStock,
        String unit
) {
}
