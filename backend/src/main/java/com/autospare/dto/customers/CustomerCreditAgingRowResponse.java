package com.autospare.dto.customers;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

public record CustomerCreditAgingRowResponse(
        Long customerId,
        String customerName,
        String phone,
        BigDecimal totalOutstanding,
        OffsetDateTime oldestUnpaidDate,
        long overdueDays,
        CreditAgingCategory agingCategory,
        int unpaidInvoiceCount,
        List<CreditAgingInvoiceResponse> unpaidInvoices
) {
}
