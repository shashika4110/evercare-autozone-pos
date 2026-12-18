package com.autospare.dto.customers;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

public record CustomerPaymentResponse(
        Long id,
        Long customerId,
        Long saleId,
        String invoiceNo,
        BigDecimal amount,
        String method,
        String notes,
        OffsetDateTime createdAt
) {
}
