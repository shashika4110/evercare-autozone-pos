package com.autospare.dto.reports;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

public final class CreditReportDtos {
    private CreditReportDtos() {
    }

    public record EmployeeOption(
            Long id,
            String username,
            String displayName
    ) {
    }

    public record CustomerOption(
            Long id,
            String name,
            String phone,
            BigDecimal outstandingBalance
    ) {
    }

    public record CreditReportFiltersResponse(
            List<EmployeeOption> employees,
            List<CustomerOption> customers
    ) {
    }

    public record DebtorRow(
            Long customerId,
            String customerName,
            String phone,
            BigDecimal totalCreditAmount,
            BigDecimal totalPayments,
            BigDecimal outstandingBalance,
            OffsetDateTime oldestUnpaidInvoiceDate,
            long daysOverdue
    ) {
    }

    public record AllDebtorsReportResponse(
            List<DebtorRow> rows,
            BigDecimal totalCreditAmount,
            BigDecimal totalPayments,
            BigDecimal totalOutstanding
    ) {
    }

    public record CreditInvoiceRow(
            Long saleId,
            String invoiceNo,
            OffsetDateTime invoiceDate,
            String monthLabel,
            Long customerId,
            String customerName,
            Long employeeId,
            String employeeName,
            BigDecimal originalInvoiceAmount,
            BigDecimal creditAmount,
            BigDecimal amountPaid,
            BigDecimal outstandingAmount
    ) {
    }

    public record MonthlyCreditReportResponse(
            int year,
            int month,
            List<CreditInvoiceRow> rows,
            BigDecimal totalCreditCreated,
            BigDecimal totalPaid,
            BigDecimal totalOutstandingFromPeriod,
            BigDecimal currentTotalCustomerOutstanding
    ) {
    }

    public record EmployeeCreditSubtotal(
            Long employeeId,
            String employeeName,
            int invoiceCount,
            BigDecimal totalCreditAmount,
            BigDecimal totalPaymentsReceived,
            BigDecimal totalOutstandingBalance
    ) {
    }

    public record EmployeeCreditReportResponse(
            List<CreditInvoiceRow> rows,
            List<EmployeeCreditSubtotal> subtotals,
            BigDecimal grandTotalCredit,
            BigDecimal grandTotalPaid,
            BigDecimal grandTotalOutstanding
    ) {
    }

    public record CreditPaymentDetail(
            Long paymentId,
            OffsetDateTime paymentDate,
            BigDecimal amount,
            String method,
            String notes
    ) {
    }

    public record CustomerCreditInvoiceDetail(
            Long saleId,
            String invoiceNo,
            OffsetDateTime invoiceDate,
            String employeeName,
            BigDecimal originalInvoiceAmount,
            BigDecimal creditAmount,
            BigDecimal amountPaid,
            BigDecimal outstandingBalance,
            String status,
            List<CreditPaymentDetail> payments
    ) {
    }

    public record CustomerCreditReportResponse(
            Long customerId,
            String customerName,
            String phone,
            BigDecimal creditLimit,
            BigDecimal currentTotalOutstanding,
            List<CustomerCreditInvoiceDetail> invoices,
            BigDecimal totalOriginalInvoiceAmount,
            BigDecimal totalCreditAmount,
            BigDecimal totalPaidAmount,
            BigDecimal totalInvoiceOutstanding
    ) {
    }

    public record DateRangeCreditReportResponse(
            List<CreditInvoiceRow> rows,
            BigDecimal totalCreditAmount,
            BigDecimal totalPaidAmount,
            BigDecimal totalOutstandingAmount,
            BigDecimal currentTotalCustomerOutstanding
    ) {
    }
}
