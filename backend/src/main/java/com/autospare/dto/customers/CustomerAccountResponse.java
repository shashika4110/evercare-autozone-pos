package com.autospare.dto.customers;

import com.autospare.dto.sales.SaleResponse;

import java.math.BigDecimal;
import java.util.List;

public record CustomerAccountResponse(
        CustomerResponse customer,
        BigDecimal openingBalance,
        BigDecimal totalPurchases,
        BigDecimal totalCreditSales,
        BigDecimal totalPaid,
        BigDecimal outstandingBalance,
        List<SaleResponse> invoices,
        List<CustomerPaymentResponse> payments,
        List<CustomerLedgerEntryResponse> creditHistory
) {
}
