
package com.autospare.controller;

import com.autospare.dto.inventory.PurchasePaymentRequest;
import com.autospare.dto.inventory.PurchaseReceiptRequest;
import com.autospare.dto.inventory.PurchaseReceiptResponse;
import com.autospare.dto.inventory.PurchaseReturnRequest;
import com.autospare.dto.inventory.PurchaseReturnResponse;
import com.autospare.service.PurchaseService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/purchases")
public class PurchaseController {

    private final PurchaseService purchaseService;

    public PurchaseController(PurchaseService purchaseService) {
        this.purchaseService = purchaseService;
    }

    @GetMapping
    public List<PurchaseReceiptResponse> list() {
        return purchaseService.list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public PurchaseReceiptResponse receive(
            @Valid @RequestBody PurchaseReceiptRequest request
    ) {
        return purchaseService.receive(request);
    }

    @PostMapping("/{receiptId}/payments")
    @ResponseStatus(HttpStatus.CREATED)
    public PurchaseReceiptResponse addPayment(
            @PathVariable long receiptId,
            @Valid @RequestBody PurchasePaymentRequest request
    ) {
        return purchaseService.addPayment(receiptId, request);
    }

    @PostMapping("/{receiptId}/returns")
    @ResponseStatus(HttpStatus.CREATED)
    public PurchaseReturnResponse returnToSupplier(
            @PathVariable long receiptId,
            @Valid @RequestBody PurchaseReturnRequest request
    ) {
        return purchaseService.returnToSupplier(receiptId, request);
    }
}
