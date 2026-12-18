package com.autospare.dto.sales;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.util.List;

public record CheckoutRequest(
        Long customerId,
        @Size(max = 180) String customerName,
        @NotNull @Pattern(regexp = "RETAIL|WHOLESALE") String saleType,
        @NotNull @PositiveOrZero BigDecimal discountAmount,
        @NotEmpty List<@Valid SaleItemRequest> items,
        @NotNull List<@Valid SalePaymentRequest> payments
) {
}
