package com.autospare.controller;

import com.autospare.dto.HealthResponse;
import com.autospare.service.DatabaseHealthService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;

@RestController
@RequestMapping("/api")
public class HealthController {
    private final DatabaseHealthService databaseHealthService;

    public HealthController(DatabaseHealthService databaseHealthService) {
        this.databaseHealthService = databaseHealthService;
    }

    @GetMapping("/health")
    public ResponseEntity<HealthResponse> health() {
        boolean databaseReachable = databaseHealthService.isDatabaseReachable();
        HealthResponse response = new HealthResponse(
                databaseReachable ? "UP" : "DOWN",
                databaseReachable ? "UP" : "DOWN",
                Instant.now()
        );

        return new ResponseEntity<>(
                response,
                databaseReachable ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE
        );
    }
}
