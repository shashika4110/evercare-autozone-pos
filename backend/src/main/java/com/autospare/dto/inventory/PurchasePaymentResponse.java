
package com.autospare.dto.inventory;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

public record PurchasePaymentResponse(
        Long id,
        BigDecimal amount,
        String paymentMethod,
        String notes,
        OffsetDateTime paidAt
) {
}
