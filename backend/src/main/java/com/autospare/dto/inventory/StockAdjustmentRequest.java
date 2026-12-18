package com.autospare.dto.inventory;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record StockAdjustmentRequest(
        @NotNull @Min(-1000000) @Max(1000000) Integer quantityChange,
        @Size(max = 300) String reason
) {
}
