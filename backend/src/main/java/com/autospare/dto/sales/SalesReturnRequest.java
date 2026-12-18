package com.autospare.dto.sales;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.util.List;

public record SalesReturnRequest(
        @NotBlank @Pattern(regexp = "CASH|CARD|BANK_TRANSFER|ACCOUNT_CREDIT") String refundMethod,
        @Size(max = 1000) String notes,
        @NotEmpty List<@Valid SalesReturnItemRequest> items
) {
}
