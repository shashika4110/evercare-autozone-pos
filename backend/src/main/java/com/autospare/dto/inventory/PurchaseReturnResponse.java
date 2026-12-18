package com.autospare.dto.inventory;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

public record PurchaseReturnResponse(
        Long id,
        String returnNo,
        Long receiptId,
        BigDecimal totalAmount,
        OffsetDateTime createdAt
) {
}
