package com.autospare.dto.sales;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

public record SaleItemRequest(
        @NotNull @Positive Long productId,
        @NotNull @Min(1) Integer quantity
) {
}
