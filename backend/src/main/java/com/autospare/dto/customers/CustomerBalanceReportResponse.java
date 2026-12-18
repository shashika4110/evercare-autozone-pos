package com.autospare.dto.customers;

import java.math.BigDecimal;
import java.util.List;

public record CustomerBalanceReportResponse(
        List<CustomerBalanceReportRow> customers,
        BigDecimal totalCreditSales,
        BigDecimal totalPaymentsReceived,
        BigDecimal currentOutstandingBalance
) {
}
