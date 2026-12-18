package com.autospare.dto.customers;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;

public record CustomerRequest(
        @NotBlank @Size(max = 180) String name,
        @Size(max = 50) String phone,
        @Size(max = 500) String address,
        @Email @Size(max = 254) String email,
        @NotBlank @Pattern(regexp = "RETAIL|WHOLESALE") String customerType,
        @NotNull @PositiveOrZero BigDecimal creditLimit,
        @Size(max = 2000) String notes,
        @NotNull @PositiveOrZero @Digits(integer = 16, fraction = 2) BigDecimal openingBalance
) {
    public CustomerRequest {
        openingBalance = openingBalance == null ? BigDecimal.ZERO : openingBalance;
    }

    public CustomerRequest(
            String name,
            String phone,
            String address,
            String email,
            String customerType,
            BigDecimal creditLimit,
            String notes
    ) {
        this(name, phone, address, email, customerType, creditLimit, notes, BigDecimal.ZERO);
    }
}
