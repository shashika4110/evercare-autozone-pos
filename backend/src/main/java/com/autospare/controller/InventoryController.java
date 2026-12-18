package com.autospare.controller;

import com.autospare.dto.inventory.BarcodeStockReceiveRequest;
import com.autospare.dto.inventory.InventoryItemResponse;
import com.autospare.dto.inventory.StockAdjustmentRequest;
import com.autospare.dto.inventory.StockReceivingHistoryResponse;
import com.autospare.service.InventoryService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/inventory")
public class InventoryController {
    private final InventoryService inventoryService;

    public InventoryController(InventoryService inventoryService) {
        this.inventoryService = inventoryService;
    }

    @GetMapping
    public List<InventoryItemResponse> list(
            @RequestParam(required = false) String search,
            @RequestParam(defaultValue = "false") boolean lowStockOnly
    ) {
        return inventoryService.list(search, lowStockOnly);
    }

    @PostMapping("/{productId}/adjustments")
    @ResponseStatus(HttpStatus.OK)
    public InventoryItemResponse adjust(
            @PathVariable long productId,
            @Valid @RequestBody StockAdjustmentRequest request
    ) {
        return inventoryService.adjust(productId, request);
    }

    @PostMapping("/receive-by-barcode")
    @ResponseStatus(HttpStatus.CREATED)
    public StockReceivingHistoryResponse receiveByBarcode(
            @Valid @RequestBody BarcodeStockReceiveRequest request,
            Authentication authentication
    ) {
        String actor = authentication == null ? "System" : authentication.getName();
        return inventoryService.receiveByBarcode(request, actor);
    }

    @GetMapping("/receiving-history")
    public List<StockReceivingHistoryResponse> receivingHistory(
            @RequestParam(required = false) String search,
            @RequestParam(required = false) Long productId
    ) {
        return inventoryService.listReceivingHistory(search, productId);
    }

    @GetMapping("/suppliers")
    public List<String> suppliers() {
        return inventoryService.listSupplierNames();
    }
}
