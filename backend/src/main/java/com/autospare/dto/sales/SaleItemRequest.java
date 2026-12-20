package com.autospare.dto.sales;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;

import java.math.BigDecimal;

public record SaleItemRequest(
        @NotNull @Positive Long productId,
        @NotNull @Min(1) Integer quantity,
        String discountType,
        @PositiveOrZero BigDecimal discountValue
) {
    public SaleItemRequest(Long productId, Integer quantity) {
        this(productId, quantity, null, null);
    }
}
