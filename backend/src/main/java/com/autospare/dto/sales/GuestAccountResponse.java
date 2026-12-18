package com.autospare.dto.sales;

import com.autospare.dto.customers.CustomerPaymentResponse;

import java.math.BigDecimal;
import java.util.List;

public record GuestAccountResponse(
        String identity,
        BigDecimal totalPurchases,
        BigDecimal totalCreditSales,
        BigDecimal totalPaid,
        BigDecimal outstandingBalance,
        List<SaleResponse> invoices,
        List<CustomerPaymentResponse> payments
) {
}
