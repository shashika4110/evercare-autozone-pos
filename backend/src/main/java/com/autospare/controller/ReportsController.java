package com.autospare.controller;

import com.autospare.dto.customers.CustomerBalanceReportResponse;
import com.autospare.service.CustomerBalanceReportService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/reports")
public class ReportsController {
    private final CustomerBalanceReportService reportService;

    public ReportsController(CustomerBalanceReportService reportService) {
        this.reportService = reportService;
    }

    @GetMapping("/customer-balances")
    public CustomerBalanceReportResponse customerBalances() {
        return reportService.getReport();
    }
}
