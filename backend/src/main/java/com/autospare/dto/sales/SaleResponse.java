package com.autospare.dto.sales;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

public record SaleResponse(
        Long id,
        String invoiceNo,
        Long customerId,
        String customerName,
        String saleType,
        BigDecimal subtotal,
        BigDecimal discountAmount,
        BigDecimal totalAmount,
        BigDecimal paidAmount,
        BigDecimal outstandingAmount,
        OffsetDateTime createdAt,
        List<SaleLineResponse> items,
        BigDecimal previousBalance,
        BigDecimal previousArrearsPaid,
        BigDecimal totalPaymentReceived,
        BigDecimal totalBalanceAfter,
        String customerPhone
) {
    public SaleResponse(
            Long id,
            String invoiceNo,
            Long customerId,
            String customerName,
            String saleType,
            BigDecimal subtotal,
            BigDecimal discountAmount,
            BigDecimal totalAmount,
            BigDecimal paidAmount,
            BigDecimal outstandingAmount,
            OffsetDateTime createdAt,
            List<SaleLineResponse> items,
            BigDecimal previousBalance,
            BigDecimal previousArrearsPaid,
            BigDecimal totalPaymentReceived,
            BigDecimal totalBalanceAfter
    ) {
        this(
                id, invoiceNo, customerId, customerName, saleType, subtotal, discountAmount,
                totalAmount, paidAmount, outstandingAmount, createdAt, items,
                previousBalance, previousArrearsPaid, totalPaymentReceived, totalBalanceAfter, null
        );
    }

    public SaleResponse(
            Long id,
            String invoiceNo,
            Long customerId,
            String customerName,
            String saleType,
            BigDecimal subtotal,
            BigDecimal discountAmount,
            BigDecimal totalAmount,
            BigDecimal paidAmount,
            BigDecimal outstandingAmount,
            OffsetDateTime createdAt,
            List<SaleLineResponse> items
    ) {
        this(
                id, invoiceNo, customerId, customerName, saleType, subtotal, discountAmount,
                totalAmount, paidAmount, outstandingAmount, createdAt, items,
                BigDecimal.ZERO.setScale(2), BigDecimal.ZERO.setScale(2), paidAmount, outstandingAmount, null
        );
    }
}
