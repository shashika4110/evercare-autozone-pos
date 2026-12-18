package com.autospare.dto.dashboard;

import java.math.BigDecimal;

public record MonthlyPerformanceResponse(
        String monthKey,
        String monthLabel,
        long invoiceCount,
        BigDecimal sales,
        BigDecimal profit,
        BigDecimal purchases,
        BigDecimal payments
) {
}
