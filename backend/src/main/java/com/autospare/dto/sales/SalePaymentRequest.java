package com.autospare.dto.sales;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;

import java.math.BigDecimal;

public record SalePaymentRequest(
        @NotBlank @Pattern(regexp = "CASH|CARD|BANK_TRANSFER") String method,
        @NotNull @Positive BigDecimal amount
) {
}
