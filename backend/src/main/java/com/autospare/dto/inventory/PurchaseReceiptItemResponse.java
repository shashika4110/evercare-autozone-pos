package com.autospare.dto.inventory;

import java.math.BigDecimal;

public record PurchaseReceiptItemResponse(
        Long id,
        Long productId,
        String sku,
        String productName,
        int quantity,
        int returnedQuantity,
        BigDecimal unitCost,
        BigDecimal lineTotal
) {
}
