package com.autospare.dto.dashboard;

import java.math.BigDecimal;
import java.util.List;

public record DashboardSummaryResponse(
        BigDecimal salesToday,
        BigDecimal profitToday,
        long totalProducts,
        BigDecimal totalCreditSales,
        BigDecimal paymentsReceived,
        BigDecimal outstandingBalance,
        String selectedMonth,
        BigDecimal salesThisMonth,
        BigDecimal profitThisMonth,
        long invoicesThisMonth,
        BigDecimal purchasesThisMonth,
        BigDecimal paymentsThisMonth,
        long lowStockCount,
        BigDecimal totalInventoryValue,
        List<MonthlyPerformanceResponse> monthlyTrend,
        List<TopSellingProductResponse> topProducts,
        List<LowStockAlertResponse> lowStockItems,
        List<PaymentMethodSummaryResponse> paymentBreakdown
) {
}
