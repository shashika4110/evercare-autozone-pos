package com.autospare.controller;

import com.autospare.dto.sales.CheckoutRequest;
import com.autospare.dto.customers.CustomerPaymentResult;
import com.autospare.dto.sales.GuestAccountPaymentRequest;
import com.autospare.dto.sales.GuestPaymentAllocationResponse;
import com.autospare.dto.sales.GuestAccountResponse;
import com.autospare.dto.sales.GuestPaymentRequest;
import com.autospare.dto.sales.SaleResponse;
import com.autospare.dto.sales.SalesReturnRequest;
import com.autospare.dto.sales.SalesReturnResponse;
import com.autospare.service.GuestAccountService;
import com.autospare.service.IdempotencyService;
import com.autospare.service.SalesService;
import com.autospare.service.SalesReturnService;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/sales")
public class SalesController {
    private final SalesService salesService;
    private final GuestAccountService guestAccountService;
    private final SalesReturnService salesReturnService;
    private final IdempotencyService idempotencyService;

    public SalesController(
            SalesService salesService,
            GuestAccountService guestAccountService,
            SalesReturnService salesReturnService
    ) {
        this(salesService, guestAccountService, salesReturnService, null);
    }

    @Autowired
    public SalesController(
            SalesService salesService,
            GuestAccountService guestAccountService,
            SalesReturnService salesReturnService,
            IdempotencyService idempotencyService
    ) {
        this.salesService = salesService;
        this.guestAccountService = guestAccountService;
        this.salesReturnService = salesReturnService;
        this.idempotencyService = idempotencyService;
    }

    @GetMapping("/guest-account")
    public GuestAccountResponse guestAccount(@RequestParam String identity) {
        return guestAccountService.get(identity);
    }

    @PostMapping("/guest-payments")
    @ResponseStatus(HttpStatus.CREATED)
    public CustomerPaymentResult recordGuestPayment(@Valid @RequestBody GuestPaymentRequest request) {
        return guestAccountService.recordPayment(request);
    }

    @PostMapping("/guest-account-payments")
    @ResponseStatus(HttpStatus.CREATED)
    public GuestPaymentAllocationResponse recordGuestAccountPayment(
            @Valid @RequestBody GuestAccountPaymentRequest request
    ) {
        return guestAccountService.recordAccountPayment(request);
    }

    @GetMapping
    public List<SaleResponse> list() {
        return salesService.list();
    }

    @GetMapping("/{id}")
    public SaleResponse get(@PathVariable long id) {
        return salesService.get(id);
    }

    @PostMapping("/checkout")
    @ResponseStatus(HttpStatus.CREATED)
    public SaleResponse checkout(
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            Authentication authentication,
            @Valid @RequestBody CheckoutRequest request
    ) {
        String createdByUsername = authentication == null ? null : authentication.getName();
        if (idempotencyService == null) {
            return salesService.checkout(request, createdByUsername);
        }
        return idempotencyService.execute(
                idempotencyKey,
                "/api/sales/checkout",
                SaleResponse.class,
                () -> salesService.checkout(request, createdByUsername)
        );
    }

    @PostMapping("/{saleId}/returns")
    @ResponseStatus(HttpStatus.CREATED)
    public SalesReturnResponse recordReturn(
            @PathVariable long saleId,
            @Valid @RequestBody SalesReturnRequest request
    ) {
        return salesReturnService.record(saleId, request);
    }
}
