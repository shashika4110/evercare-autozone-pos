package com.autospare.dto.inventory;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

import java.util.List;

public record PurchaseReturnRequest(
        @Size(max = 1000) String notes,
        @NotEmpty List<@Valid PurchaseReturnItemRequest> items
) {
}
