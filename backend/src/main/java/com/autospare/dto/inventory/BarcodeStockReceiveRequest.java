package com.autospare.dto.inventory;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;

public record BarcodeStockReceiveRequest(
        @NotBlank @Size(max = 100) String barcode,
        @NotNull @Min(1) @Max(1000000) Integer quantity,
        @NotNull @DecimalMin("0.00") BigDecimal purchasePrice,
        @Size(max = 180) String supplier,
        @Size(max = 100) String referenceNumber,
        @Size(max = 64) String clientRequestId
) {
}
