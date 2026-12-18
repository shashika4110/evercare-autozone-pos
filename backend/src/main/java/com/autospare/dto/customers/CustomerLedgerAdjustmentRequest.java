package com.autospare.dto.customers;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;

public record CustomerLedgerAdjustmentRequest(
        @NotBlank @Pattern(regexp = "DEBIT|CREDIT") String direction,
        @NotNull @Positive BigDecimal amount,
        @NotBlank @Size(max = 300) String description
) {
}
