package com.autospare.dto.customers;

import java.math.BigDecimal;

public record CreditAgingSummaryResponse(
        BigDecimal totalOutstandingCredit,
        BigDecimal normalCreditAmount,
        BigDecimal warningCreditAmount,
        BigDecimal overdueCreditAmount,
        long overdueCustomerCount,
        long overdueTransactionCount
) {
}
