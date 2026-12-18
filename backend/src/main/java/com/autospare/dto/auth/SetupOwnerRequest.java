package com.autospare.dto.auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record SetupOwnerRequest(
        @NotBlank @Size(max = 100) String username,
        @NotBlank @Size(min = 8, max = 150) String password,
        @NotBlank @Size(max = 150) String displayName
) {
}
