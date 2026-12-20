package com.autospare.dto.sales;

import java.math.BigDecimal;

public record SaleLineResponse(
        Long productId,
        String sku,
        String productName,
        int quantity,
        BigDecimal unitPrice,
        String discountType,
        BigDecimal discountValue,
        BigDecimal discountPercentage,
        BigDecimal unitDiscountAmount,
        BigDecimal finalUnitPrice,
        BigDecimal discountAmount,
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
            BigDecimal lineTotal,
            Long saleItemId,
            int returnedQuantity
    ) {
        this(
                productId,
                sku,
                productName,
                quantity,
                unitPrice,
                "FIXED_AMOUNT",
                BigDecimal.ZERO,
                BigDecimal.ZERO,
                BigDecimal.ZERO,
                unitPrice,
                BigDecimal.ZERO,
                lineTotal,
                saleItemId,
                returnedQuantity
        );
    }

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
