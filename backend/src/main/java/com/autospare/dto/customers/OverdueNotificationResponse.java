package com.autospare.dto.customers;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

public record OverdueNotificationResponse(
        Long id,
        Long customerId,
        String customerName,
        String customerPhone,
        Long saleId,
        String invoiceNo,
        OffsetDateTime originalCreditDate,
        BigDecimal outstandingAmount,
        int overdueDays,
        String status,
        OffsetDateTime createdAt,
        OffsetDateTime updatedAt
) {
}
