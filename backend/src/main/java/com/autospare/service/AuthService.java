package com.autospare.service;

import com.autospare.dto.auth.AuthResponse;
import com.autospare.dto.auth.ChangePasswordRequest;
import com.autospare.dto.auth.LoginRequest;
import com.autospare.dto.auth.SetupOwnerRequest;
import com.autospare.entity.UserAccount;
import com.autospare.repository.UserAccountRepository;
import com.autospare.security.JwtService;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {
    private final UserAccountRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;

    public AuthService(
            UserAccountRepository userRepository,
            PasswordEncoder passwordEncoder,
            JwtService jwtService
    ) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
    }

    public boolean setupRequired() {
        return userRepository.countBy() == 0;
    }

    @Transactional
    public AuthResponse setupOwner(SetupOwnerRequest request) {
        if (!setupRequired()) {
            throw new IllegalStateException("Owner account is already configured");
        }

        String normalizedUsername = request.username().trim();
        UserAccount user = new UserAccount();
        user.setUsername(normalizedUsername);
        user.setDisplayName(request.displayName().trim());
        user.setPasswordHash(passwordEncoder.encode(request.password()));
        user.setActive(true);
        userRepository.save(user);

        return createAuthResponse(user);
    }

    public AuthResponse login(LoginRequest request) {
        UserAccount user = userRepository
                .findByUsernameIgnoreCase(request.username().trim())
                .orElseThrow(() -> new AccessDeniedException("Invalid username or password"));

        if (!user.isActive() || !passwordEncoder.matches(request.password(), user.getPasswordHash())) {
            throw new AccessDeniedException("Invalid username or password");
        }
        return createAuthResponse(user);
    }

    @Transactional
    public void changePassword(String username, ChangePasswordRequest request) {
        UserAccount user = userRepository.findByUsernameIgnoreCase(username)
                .orElseThrow(() -> new AccessDeniedException("Owner account not found"));

        if (!passwordEncoder.matches(request.currentPassword(), user.getPasswordHash())) {
            throw new AccessDeniedException("Current password is incorrect");
        }
        user.setPasswordHash(passwordEncoder.encode(request.newPassword()));
        userRepository.save(user);
    }

    private AuthResponse createAuthResponse(UserAccount user) {
        String token = jwtService.generateToken(user.getUsername());
        return new AuthResponse(
                token,
                "Bearer",
                jwtService.getExpiration(token),
                user.getUsername(),
                user.getDisplayName()
        );
    }
}
