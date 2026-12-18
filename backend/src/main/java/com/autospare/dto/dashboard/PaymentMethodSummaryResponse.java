package com.autospare.dto.dashboard;

import java.math.BigDecimal;

public record PaymentMethodSummaryResponse(
        String method,
        BigDecimal amount
) {
}
