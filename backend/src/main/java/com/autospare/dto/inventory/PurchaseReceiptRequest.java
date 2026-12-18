package com.autospare.dto.inventory;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

import java.util.List;

public record PurchaseReceiptRequest(
        @NotBlank @Size(max = 180) String supplierName,
        @Size(max = 50) String supplierPhone,
        @Size(max = 1000) String notes,
        @NotEmpty List<@Valid PurchaseReceiptItemRequest> items
) {
}
