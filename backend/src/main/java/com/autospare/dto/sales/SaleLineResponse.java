package com.autospare.dto.sales;

import java.math.BigDecimal;

public record SaleLineResponse(
        Long productId,
        String sku,
        String productName,
        int quantity,
        BigDecimal unitPrice,
        BigDecimal lineTotal,
        Long saleItemId,
        int returnedQuantity
) {
    public SaleLineResponse(
            Long productId,
            String sku,
            String productName,
            int quantity,
            BigDecimal unitPrice,
            BigDecimal lineTotal
    ) {
        this(productId, sku, productName, quantity, unitPrice, lineTotal, null, 0);
    }
}
