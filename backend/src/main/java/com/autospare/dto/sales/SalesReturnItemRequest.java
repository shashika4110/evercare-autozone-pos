package com.autospare.dto.sales;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

public record SalesReturnItemRequest(
        @NotNull @Positive Long saleItemId,
        @NotNull @Positive Integer quantity,
        @NotNull Boolean restockable
) {
}
