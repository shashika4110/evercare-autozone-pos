package com.autospare.dto.customers;

import java.math.BigDecimal;

public record CustomerBalanceReportRow(
        Long customerId,
        String name,
        String phone,
        BigDecimal totalPurchases,
        BigDecimal totalCreditSales,
        BigDecimal totalPaid,
        BigDecimal outstandingBalance
) {
}
