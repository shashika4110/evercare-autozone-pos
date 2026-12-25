package com.autospare.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

@Configuration
public class CorsConfig {
    private static final String PAGES_PRODUCTION_ORIGIN = "https://evercare-autozone-pos.pages.dev";
    private static final String PAGES_PREVIEW_ORIGIN_PATTERN = "https://*.evercare-autozone-pos.pages.dev";

    private final List<String> allowedOrigins;

    public CorsConfig(@Value("${app.cors.allowed-origins:http://localhost:5173,http://127.0.0.1:18080}") String origins) {
        Set<String> normalized = new LinkedHashSet<>();
        Arrays.stream(origins.split(","))
                .map(String::trim)
                .map(s -> s.replaceAll("/+$", ""))
                .filter(s -> !s.isEmpty() && !"*".equals(s))
                .forEach(normalized::add);
        if (normalized.contains(PAGES_PRODUCTION_ORIGIN)) {
            normalized.add(PAGES_PREVIEW_ORIGIN_PATTERN);
        }
        if (normalized.contains(PAGES_PREVIEW_ORIGIN_PATTERN)) {
            normalized.add(PAGES_PRODUCTION_ORIGIN);
        }
        this.allowedOrigins = List.copyOf(normalized);
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration configuration = new CorsConfiguration();
        configuration.setAllowedOriginPatterns(allowedOrigins);
        configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(List.of("*"));
        configuration.setExposedHeaders(List.of("Content-Disposition"));
        configuration.setAllowCredentials(true);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", configuration);
        return source;
    }
}
