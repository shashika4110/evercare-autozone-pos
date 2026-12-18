package com.autospare.dto.customers;

import java.math.BigDecimal;

public record CustomerResponse(
        Long id,
        String name,
        String phone,
        String address,
        String email,
        String customerType,
        BigDecimal creditLimit,
        BigDecimal outstandingBalance,
        String notes,
        boolean active
) {
}
