package com.autospare.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.function.Supplier;

@Service
public class IdempotencyService {
    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;

    public IdempotencyService(JdbcTemplate jdbcTemplate, ObjectMapper objectMapper) {
        this.jdbcTemplate = jdbcTemplate;
        this.objectMapper = objectMapper;
    }

    @Transactional
    public <T> T execute(
            String idempotencyKey,
            String endpoint,
            Class<T> responseType,
            Supplier<T> action
    ) {
        if (idempotencyKey == null || idempotencyKey.isBlank()) {
            return action.get();
        }
        String normalizedKey = idempotencyKey.trim();
        if (normalizedKey.length() > 120) {
            normalizedKey = normalizedKey.substring(0, 120);
        }

        List<String> existing = jdbcTemplate.query("""
                SELECT response_body
                FROM api_idempotency_keys
                WHERE idempotency_key = ? AND endpoint = ?
                """, (rs, rowNum) -> rs.getString("response_body"), normalizedKey, endpoint);

        if (!existing.isEmpty()) {
            try {
                return objectMapper.readValue(existing.getFirst(), responseType);
            } catch (Exception ex) {
                throw new IllegalStateException("Failed to deserialize idempotent response", ex);
            }
        }

        T result = action.get();
        try {
            String json = objectMapper.writeValueAsString(result);
            jdbcTemplate.update("""
                    INSERT INTO api_idempotency_keys (idempotency_key, endpoint, response_status, response_body)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT (idempotency_key, endpoint) DO NOTHING
                    """, normalizedKey, endpoint, HttpStatus.CREATED.value(), json);
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to persist idempotent response", ex);
        }
        return result;
    }
}
