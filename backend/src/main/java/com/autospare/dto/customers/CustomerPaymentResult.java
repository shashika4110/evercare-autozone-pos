package com.autospare.dto.customers;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

public record CustomerPaymentResult(
        Long paymentId,
        Long customerId,
        Long saleId,
        String invoiceNo,
        BigDecimal amount,
        String method,
        BigDecimal invoiceOutstanding,
        BigDecimal customerOutstanding,
        OffsetDateTime paidAt
) {
}
