package com.autospare.dto.catalog;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record VehicleCompatibilityRequest(
        @NotBlank @Size(max = 100) String make,
        @NotBlank @Size(max = 100) String model,
        @Size(max = 100) String engineType,
        @Min(1886) @Max(2100) Integer yearFrom,
        @Min(1886) @Max(2100) Integer yearTo
) {
}
