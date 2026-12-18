package com.autospare.dto.inventory;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

public record StockReceivingHistoryResponse(
        Long id,
        Long productId,
        String productName,
        String sku,
        String brandName,
        String barcode,
        int quantityReceived,
        int previousStock,
        int newStock,
        String unit,
        BigDecimal purchasePrice,
        String supplier,
        String referenceNumber,
        OffsetDateTime createdAt,
        String performedBy
) {
}
