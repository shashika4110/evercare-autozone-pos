
package com.autospare.controller;

import com.autospare.dto.customers.CustomerBalanceReportResponse;
import com.autospare.dto.reports.CreditReportDtos.AllDebtorsReportResponse;
import com.autospare.dto.reports.CreditReportDtos.CreditReportFiltersResponse;
import com.autospare.dto.reports.CreditReportDtos.CustomerCreditReportResponse;
import com.autospare.dto.reports.CreditReportDtos.DateRangeCreditReportResponse;
import com.autospare.dto.reports.CreditReportDtos.EmployeeCreditReportResponse;
import com.autospare.dto.reports.CreditReportDtos.MonthlyCreditReportResponse;
import com.autospare.dto.reports.PerformanceReportDtos.CashFlowClosingRequest;
import com.autospare.dto.reports.PerformanceReportDtos.CashFlowSummary;
import com.autospare.dto.reports.PerformanceReportDtos.PeriodPerformanceReportResponse;
import com.autospare.service.CreditReportService;
import com.autospare.service.CustomerBalanceReportService;
import com.autospare.service.PerformanceReportService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;

@RestController
@RequestMapping("/api/reports")
public class ReportsController {

    private final CustomerBalanceReportService reportService;
    private final CreditReportService creditReportService;
    private final PerformanceReportService performanceReportService;

    public ReportsController(CustomerBalanceReportService reportService) {
        this(reportService, null, null);
    }

    @Autowired
    public ReportsController(
            CustomerBalanceReportService reportService,
            CreditReportService creditReportService,
            PerformanceReportService performanceReportService
    ) {
        this.reportService = reportService;
        this.creditReportService = creditReportService;
        this.performanceReportService = performanceReportService;
    }

    // ================= CUSTOMER BALANCES =================

    @GetMapping("/customer-balances")
    public CustomerBalanceReportResponse customerBalances() {
        return reportService.getReport();
    }

    // ================= CREDIT REPORTS =================

    @GetMapping("/credit/filters")
    public CreditReportFiltersResponse creditFilters() {
        return creditReportService.getFilters();
    }

    @GetMapping("/credit/debtors")
    public AllDebtorsReportResponse allDebtors(
            @RequestParam(required = false) String search
    ) {
        return creditReportService.getAllDebtorsReport(search);
    }

    @GetMapping("/credit/monthly")
    public MonthlyCreditReportResponse monthlyCredit(
            @RequestParam(required = false) Integer year,
            @RequestParam(required = false) Integer month,
            @RequestParam(required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to
    ) {
        return creditReportService.getMonthlyCreditReport(year, month, from, to);
    }

    @GetMapping("/credit/by-employee")
    public EmployeeCreditReportResponse byEmployee(
            @RequestParam(required = false) Long employeeId,
            @RequestParam(required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to
    ) {
        return creditReportService.getEmployeeCreditReport(employeeId, from, to);
    }

    @GetMapping("/credit/by-customer")
    public CustomerCreditReportResponse byCustomer(
            @RequestParam long customerId,
            @RequestParam(required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to
    ) {
        return creditReportService.getCustomerCreditReport(customerId, from, to);
    }

    @GetMapping("/credit/date-range")
    public DateRangeCreditReportResponse dateRange(
            @RequestParam(required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) Long employeeId,
            @RequestParam(required = false) Long customerId
    ) {
        return creditReportService.getDateRangeCreditReport(
                from, to, employeeId, customerId
        );
    }

    // ================= PERFORMANCE REPORTS =================

    @GetMapping("/performance/daily")
    public PeriodPerformanceReportResponse dailyPerformance(
            @RequestParam(required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date
    ) {
        return performanceReportService.getDailyReport(date);
    }

    @GetMapping("/performance/monthly")
    public PeriodPerformanceReportResponse monthlyPerformance(
            @RequestParam(required = false) Integer year,
            @RequestParam(required = false) Integer month
    ) {
        return performanceReportService.getMonthlyReport(year, month);
    }

    @GetMapping("/performance/yearly")
    public PeriodPerformanceReportResponse yearlyPerformance(
            @RequestParam(required = false) Integer year
    ) {
        return performanceReportService.getYearlyReport(year);
    }

    // ================= DAILY CASH FLOW =================

    @GetMapping("/cash-flow")
    public CashFlowSummary dailyCashFlow(
            @RequestParam(required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date
    ) {
        return performanceReportService.getDailyCashFlow(date);
    }

    // ================= SAVE CASH CLOSING =================

    @PostMapping("/cash-flow/closing")
    public CashFlowSummary saveDailyCashClosing(
            @RequestBody CashFlowClosingRequest request
    ) {
        return performanceReportService.saveDailyCashClosing(request);
    }
}
