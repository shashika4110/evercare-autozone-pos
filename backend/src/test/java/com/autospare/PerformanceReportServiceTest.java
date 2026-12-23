package com.autospare;

import com.autospare.dto.reports.PerformanceReportDtos.PeriodPerformanceReportResponse;
import com.autospare.dto.reports.PerformanceReportDtos.PeriodSeriesRow;
import com.autospare.service.PerformanceReportService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

@SpringBootTest
@Transactional(readOnly = true)
class PerformanceReportServiceTest {

    @Autowired
    private PerformanceReportService performanceReportService;

    @Test
    void monthlyReportReconcilesWithSumOfDailySeriesAndYearlyWithMonthlySeries() {
        PeriodPerformanceReportResponse monthly = performanceReportService.getMonthlyReport(2026, 12);
        assertEquals("MONTHLY", monthly.periodType());
        assertEquals(31, monthly.series().size());
        assertNotNull(monthly.comparison());

        BigDecimal sumDailySales = monthly.series().stream()
                .map(PeriodSeriesRow::totalSales)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal sumDailyProfit = monthly.series().stream()
                .map(PeriodSeriesRow::grossProfit)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal sumDailyPurchases = monthly.series().stream()
                .map(PeriodSeriesRow::purchases)
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        assertEquals(0, monthly.summary().totalSales().compareTo(sumDailySales));
        assertEquals(0, monthly.summary().grossProfit().compareTo(sumDailyProfit));
        assertEquals(0, monthly.summary().totalPurchases().compareTo(sumDailyPurchases));

        PeriodPerformanceReportResponse yearly = performanceReportService.getYearlyReport(2026);
        assertEquals("YEARLY", yearly.periodType());
        assertEquals(12, yearly.series().size());
        assertNotNull(yearly.comparison());

        BigDecimal sumMonthlySales = yearly.series().stream()
                .map(PeriodSeriesRow::totalSales)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal sumMonthlyProfit = yearly.series().stream()
                .map(PeriodSeriesRow::grossProfit)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal sumMonthlyPurchases = yearly.series().stream()
                .map(PeriodSeriesRow::purchases)
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        assertEquals(0, yearly.summary().totalSales().compareTo(sumMonthlySales));
        assertEquals(0, yearly.summary().grossProfit().compareTo(sumMonthlyProfit));
        assertEquals(0, yearly.summary().totalPurchases().compareTo(sumMonthlyPurchases));

        PeriodPerformanceReportResponse daily = performanceReportService.getDailyReport(LocalDate.of(2026, 12, 21));
        assertEquals("DAILY", daily.periodType());
        assertNotNull(daily.summary());
        assertNotNull(daily.cashFlow());
        BigDecimal expectedCash = daily.cashFlow().openingCashBalance()
                .add(daily.cashFlow().cashSales())
                .add(daily.cashFlow().cashCustomerPayments())
                .add(daily.cashFlow().cashWithdrawals())
                .subtract(daily.cashFlow().cashRefunds())
                .subtract(daily.cashFlow().cashPurchasesPaid())
                .subtract(daily.cashFlow().otherCashExpenses())
                .subtract(daily.cashFlow().cashDeposits());
        assertEquals(0, daily.cashFlow().expectedClosingCash().compareTo(expectedCash));
    }
}
