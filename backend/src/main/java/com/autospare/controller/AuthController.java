package com.autospare.controller;

import com.autospare.dto.auth.AuthResponse;
import com.autospare.dto.auth.ChangePasswordRequest;
import com.autospare.dto.auth.LoginRequest;
import com.autospare.dto.auth.SetupOwnerRequest;
import com.autospare.service.AuthService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final AuthService authService;

    public AuthController(AuthService authService) {
        this.authService = authService;
    }

    @GetMapping("/setup-required")
    public Map<String, Boolean> setupRequired() {
        return Map.of("required", authService.setupRequired());
    }

    @PostMapping("/setup")
    public ResponseEntity<AuthResponse> setupOwner(@Valid @RequestBody SetupOwnerRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(authService.setupOwner(request));
    }

    @PostMapping("/login")
    public AuthResponse login(@Valid @RequestBody LoginRequest request) {
        return authService.login(request);
    }

    @PostMapping("/change-password")
    public ResponseEntity<Void> changePassword(
            Authentication authentication,
            @Valid @RequestBody ChangePasswordRequest request
    ) {
        authService.changePassword(authentication.getName(), request);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout() {
        return ResponseEntity.noContent().build();
    }
}
