package com.autospare.dto.sales;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

public record SalesReturnResponse(
        Long id,
        String returnNo,
        Long saleId,
        BigDecimal totalAmount,
        BigDecimal cashRefundAmount,
        BigDecimal accountCreditAmount,
        BigDecimal invoiceOutstanding,
        BigDecimal customerOutstanding,
        OffsetDateTime createdAt
) {
}
