
package com.autospare.dto.reports;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.time.LocalDate;

public final class PerformanceReportDtos {
    private PerformanceReportDtos() {
    }

    public record SummaryMetrics(
            BigDecimal totalSales,
            long totalInvoices,
            BigDecimal cashCollected,
            BigDecimal cardCollected,
            BigDecimal bankCollected,
            BigDecimal totalCustomerPayments,
            BigDecimal totalCreditSales,
            BigDecimal outstandingCreditGenerated,
            BigDecimal totalPurchases,
            long purchasedQuantity,
            BigDecimal supplierPayments,
            BigDecimal salesReturns,
            BigDecimal purchaseReturns,
            BigDecimal costOfGoodsSold,
            BigDecimal grossProfit
    ) {}

    public record ComparisonMetrics(
            String previousPeriodLabel,
            BigDecimal previousSales,
            BigDecimal salesDelta,
            BigDecimal salesDeltaPercent,
            BigDecimal previousProfit,
            BigDecimal profitDelta,
            BigDecimal profitDeltaPercent
    ) {}

    public record PaymentBreakdownItem(String method, BigDecimal amount) {}

    public record InvoiceDetailRow(
            Long saleId,
            String invoiceNo,
            OffsetDateTime createdAt,
            String customerName,
            String saleType,
            String employeeName,
            BigDecimal totalAmount,
            BigDecimal creditAmount,
            BigDecimal paidAmount,
            BigDecimal outstandingAmount,
            BigDecimal profitAmount
    ) {}

    public record CustomerSummaryRow(
            Long customerId,
            String customerName,
            long invoiceCount,
            BigDecimal totalSales,
            BigDecimal creditSales,
            BigDecimal paymentsCollected,
            BigDecimal outstandingGenerated
    ) {}

    public record ProductPerformanceRow(
            Long productId,
            String productName,
            String sku,
            long quantitySold,
            BigDecimal revenue,
            BigDecimal costOfGoodsSold,
            BigDecimal grossProfit
    ) {}

    public record PeriodSeriesRow(
            String key,
            String label,
            long invoiceCount,
            BigDecimal totalSales,
            BigDecimal cashSales,
            BigDecimal creditSales,
            BigDecimal purchases,
            BigDecimal costOfGoodsSold,
            BigDecimal grossProfit
    ) {}

    public record CashFlowSummary(
            LocalDate businessDate,
            BigDecimal openingCashBalance,
            BigDecimal cashSales,
            BigDecimal cashCustomerPayments,
            BigDecimal cashRefunds,
            BigDecimal cashPurchasesPaid,
            BigDecimal otherCashExpenses,
            BigDecimal cashDeposits,
            BigDecimal cashWithdrawals,
            BigDecimal expectedClosingCash,
            BigDecimal actualCashCount,
            BigDecimal shortageOrExcess,
            String notes,
            boolean closingSaved
    ) {}

    public record CashFlowClosingRequest(
            LocalDate businessDate,
            BigDecimal openingCashBalance,
            BigDecimal actualCashCount,
            String notes
    ) {}

    public record PeriodPerformanceReportResponse(
            String periodType,
            String periodLabel,
            SummaryMetrics summary,
            CashFlowSummary cashFlow,
            ComparisonMetrics comparison,
            List<PaymentBreakdownItem> paymentBreakdown,
            List<PeriodSeriesRow> series,
            List<InvoiceDetailRow> invoices,
            List<CustomerSummaryRow> customers,
            List<CustomerSummaryRow> topCustomers,
            List<ProductPerformanceRow> products,
            List<ProductPerformanceRow> topProducts
    ) {}
}
