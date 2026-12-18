package com.autospare.dto.inventory;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

public record PurchaseReturnItemRequest(
        @NotNull @Positive Long receiptItemId,
        @NotNull @Positive Integer quantity
) {
}
