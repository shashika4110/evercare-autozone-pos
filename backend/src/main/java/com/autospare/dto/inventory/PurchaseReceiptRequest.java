
package com.autospare.dto.inventory;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.util.List;

public record PurchaseReceiptRequest(
        @NotBlank
        @Size(max = 180)
        String supplierName,

        @Size(max = 50)
        String supplierPhone,

        @Size(max = 1000)
        String notes,

        @NotEmpty
        List<@Valid PurchaseReceiptItemRequest> items,

        @DecimalMin(value = "0.00", message = "Initial payment cannot be negative")
        BigDecimal initialPaymentAmount,

        @Size(max = 30)
        String initialPaymentMethod,

        @Size(max = 500)
        String initialPaymentNotes
) {
    public PurchaseReceiptRequest(
            String supplierName,
            String supplierPhone,
            String notes,
            List<PurchaseReceiptItemRequest> items
    ) {
        this(
                supplierName,
                supplierPhone,
                notes,
                items,
                BigDecimal.ZERO,
                null,
                null
        );
    }
}
