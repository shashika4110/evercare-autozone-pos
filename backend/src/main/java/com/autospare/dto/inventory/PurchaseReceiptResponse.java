package com.autospare.dto.inventory;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

public record PurchaseReceiptResponse(
        Long id,
        String receiptNo,
        String supplierName,
        BigDecimal totalAmount,
        String notes,
        OffsetDateTime createdAt,
        List<PurchaseReceiptItemResponse> items,
        BigDecimal paidAmount,
        BigDecimal outstandingAmount,
        String paymentStatus,
        List<PurchasePaymentResponse> payments
) {
}