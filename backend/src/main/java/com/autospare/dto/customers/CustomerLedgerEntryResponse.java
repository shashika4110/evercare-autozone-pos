package com.autospare.dto.customers;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

public record CustomerLedgerEntryResponse(
        Long id,
        String transactionType,
        String referenceType,
        Long referenceId,
        BigDecimal debitAmount,
        BigDecimal creditAmount,
        BigDecimal balanceAfter,
        String description,
        OffsetDateTime createdAt
) {
}
