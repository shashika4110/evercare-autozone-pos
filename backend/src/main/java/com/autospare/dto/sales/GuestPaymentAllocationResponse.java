package com.autospare.dto.sales;

import java.math.BigDecimal;
import java.util.List;

public record GuestPaymentAllocationResponse(
        BigDecimal amount,
        String method,
        BigDecimal outstandingBalance,
        List<InvoicePaymentAllocation> allocations
) {
    public record InvoicePaymentAllocation(
            Long saleId,
            String invoiceNo,
            BigDecimal amount,
            BigDecimal invoiceOutstanding
    ) {
    }
}
