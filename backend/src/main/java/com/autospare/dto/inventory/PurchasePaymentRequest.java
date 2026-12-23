
package com.autospare.dto.inventory;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;

public record PurchasePaymentRequest(
        @DecimalMin(value = "0.01", message = "Payment amount must be greater than zero")
        BigDecimal amount,

        @NotBlank
        @Size(max = 30)
        String paymentMethod,

        @Size(max = 500)
        String notes
) {
}
