package com.autospare.dto.customers;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

public record CustomerStatementResponse(
        Long customerId,
        String customerName,
        LocalDate fromDate,
        LocalDate toDate,
        BigDecimal openingBalance,
        List<CustomerLedgerEntryResponse> transactions,
        BigDecimal closingBalance
) {
}
