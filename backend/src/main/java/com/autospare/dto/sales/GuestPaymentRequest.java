package com.autospare.dto.sales;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;

public record GuestPaymentRequest(
        @NotBlank @Size(max = 180) String identity,
        @NotNull @Positive Long saleId,
        @NotNull @DecimalMin("0.01") @Digits(integer = 10, fraction = 2) BigDecimal amount,
        @NotBlank @Pattern(regexp = "CASH|CARD|BANK_TRANSFER") String method,
        @Size(max = 300) String notes
) {
}
