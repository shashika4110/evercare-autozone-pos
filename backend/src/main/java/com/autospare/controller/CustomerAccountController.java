package com.autospare.controller;

import com.autospare.dto.customers.CustomerAccountResponse;
import com.autospare.dto.customers.CustomerLedgerAdjustmentRequest;
import com.autospare.dto.customers.CustomerPaymentRequest;
import com.autospare.dto.customers.CustomerPaymentResult;
import com.autospare.dto.customers.CustomerStatementResponse;
import com.autospare.service.CustomerAccountService;
import com.autospare.service.CustomerLedgerService;
import com.autospare.service.CustomerPaymentService;
import com.autospare.service.IdempotencyService;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.math.BigDecimal;
import java.time.LocalDate;

@RestController
@RequestMapping("/api/customers/{customerId}")
public class CustomerAccountController {
    private final CustomerAccountService accountService;
    private final CustomerPaymentService paymentService;
    private final CustomerLedgerService ledgerService;
    private final IdempotencyService idempotencyService;

    public CustomerAccountController(
            CustomerAccountService accountService,
            CustomerPaymentService paymentService,
            CustomerLedgerService ledgerService
    ) {
        this(accountService, paymentService, ledgerService, null);
    }

    @Autowired
    public CustomerAccountController(
            CustomerAccountService accountService,
            CustomerPaymentService paymentService,
            CustomerLedgerService ledgerService,
            IdempotencyService idempotencyService
    ) {
        this.accountService = accountService;
        this.paymentService = paymentService;
        this.ledgerService = ledgerService;
        this.idempotencyService = idempotencyService;
    }

    @GetMapping("/account")
    public CustomerAccountResponse account(@PathVariable long customerId) {
        return accountService.get(customerId);
    }

    @GetMapping("/statement")
    public CustomerStatementResponse statement(
            @PathVariable long customerId,
            @RequestParam LocalDate from,
            @RequestParam LocalDate to
    ) {
        return ledgerService.statement(customerId, from, to);
    }

    @PostMapping("/ledger/adjustments")
    @ResponseStatus(HttpStatus.CREATED)
    public BigDecimal adjustLedger(
            @PathVariable long customerId,
            @Valid @RequestBody CustomerLedgerAdjustmentRequest request
    ) {
        return ledgerService.adjust(customerId, request);
    }

    @PostMapping("/payments")
    @ResponseStatus(HttpStatus.CREATED)
    public CustomerPaymentResult recordPayment(
            @PathVariable long customerId,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @Valid @RequestBody CustomerPaymentRequest request
    ) {
        if (idempotencyService == null) {
            return paymentService.record(customerId, request);
        }
        return idempotencyService.execute(
                idempotencyKey,
                "/api/customers/" + customerId + "/payments",
                CustomerPaymentResult.class,
                () -> paymentService.record(customerId, request)
        );
    }
}
