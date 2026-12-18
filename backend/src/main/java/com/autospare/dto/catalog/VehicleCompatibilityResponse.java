package com.autospare.dto.catalog;

public record VehicleCompatibilityResponse(
        String make,
        String model,
        String engineType,
        Integer yearFrom,
        Integer yearTo
) {
}
