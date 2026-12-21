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
        @Size(max = 50) String customerPhone,
        @NotNull @Pattern(regexp = "RETAIL|WHOLESALE") String saleType,
        @PositiveOrZero BigDecimal discountAmount,
        @NotEmpty List<@Valid SaleItemRequest> items,
        @NotNull List<@Valid SalePaymentRequest> payments
) {
    public CheckoutRequest {
        discountAmount = discountAmount == null ? BigDecimal.ZERO : discountAmount;
    }

    public CheckoutRequest(
            Long customerId,
            String customerName,
            String saleType,
            BigDecimal discountAmount,
            List<SaleItemRequest> items,
            List<SalePaymentRequest> payments
    ) {
        this(customerId, customerName, null, saleType, discountAmount, items, payments);
    }

    public CheckoutRequest(
            Long customerId,
            String customerName,
            String saleType,
            List<SaleItemRequest> items,
            List<SalePaymentRequest> payments
    ) {
        this(customerId, customerName, null, saleType, BigDecimal.ZERO, items, payments);
    }
}
