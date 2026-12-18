package com.autospare.service;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.Locale;

public record GuestCustomerIdentity(boolean phone, String value) {
    public static GuestCustomerIdentity from(String input) {
        if (input == null || input.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter the guest customer's name or phone number");
        }

        String normalized = input.trim().replaceAll("\\s+", " ");
        if (normalized.length() > 180) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Guest customer identity is too long");
        }

        String digits = normalized.replaceAll("[^0-9]", "");
        boolean phone = digits.length() >= 7 && normalized.matches("[+()\\d\\s.-]+");
        String key = phone ? digits : normalized.toLowerCase(Locale.ROOT);
        return new GuestCustomerIdentity(phone, key);
    }

    public String predicate(String column) {
        return phone
                ? "regexp_replace(" + column + ", '[^0-9]+', '', 'g') = ?"
                : "regexp_replace(lower(trim(" + column + ")), '[[:space:]]+', ' ', 'g') = ?";
    }
}
