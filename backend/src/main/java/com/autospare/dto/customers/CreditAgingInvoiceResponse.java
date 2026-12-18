package com.autospare.dto.customers;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

public record CreditAgingInvoiceResponse(
        Long saleId,
        String invoiceNo,
        OffsetDateTime originalCreditDate,
        BigDecimal originalAmount,
        BigDecimal paidAmount,
        BigDecimal outstandingAmount,
        long daysOverdue,
        CreditAgingCategory agingCategory
) {
}
