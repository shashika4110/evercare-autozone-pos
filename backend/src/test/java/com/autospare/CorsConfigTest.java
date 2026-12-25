package com.autospare;

import com.autospare.config.CorsConfig;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.filter.CorsFilter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class CorsConfigTest {
    @Test
    void allowsProductionAndPreviewPagesOriginsWhenProductionOriginConfigured() throws Exception {
        CorsConfig config = new CorsConfig("http://localhost:5173,https://evercare-autozone-pos.pages.dev");
        CorsFilter filter = new CorsFilter(config.corsConfigurationSource());

        assertPreflightAllowed(filter, "https://evercare-autozone-pos.pages.dev");
        assertPreflightAllowed(filter, "https://47a6f226.evercare-autozone-pos.pages.dev");
        assertPreflightAllowed(filter, "http://localhost:5173");
    }

    @Test
    void preservesDefaultLocalAndDesktopOrigins() throws Exception {
        CorsConfig config = new CorsConfig("http://localhost:5173,http://127.0.0.1:18080");
        CorsFilter filter = new CorsFilter(config.corsConfigurationSource());

        assertPreflightAllowed(filter, "http://localhost:5173");
        assertPreflightAllowed(filter, "http://127.0.0.1:18080");
    }

    @Test
    void rejectsUntrustedOriginsAndStripsWildcardWithCredentials() throws Exception {
        CorsConfig config = new CorsConfig("*,https://evercare-autozone-pos.pages.dev/");
        CorsConfigurationSource source = config.corsConfigurationSource();
        CorsConfiguration cors = source.getCorsConfiguration(new MockHttpServletRequest("GET", "/api/auth/setup-required"));

        assertFalse(cors.getAllowedOriginPatterns().contains("*"));
        CorsFilter filter = new CorsFilter(source);

        assertPreflightRejected(filter, "https://evil.example.com");
        assertPreflightRejected(filter, "https://other-project.pages.dev");
        assertPreflightAllowed(filter, "https://47a6f226.evercare-autozone-pos.pages.dev");
    }

    private static void assertPreflightAllowed(CorsFilter filter, String origin) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("OPTIONS", "/api/auth/setup-required");
        req.addHeader("Origin", origin);
        req.addHeader("Access-Control-Request-Method", "GET");
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, new MockFilterChain());

        assertEquals(200, res.getStatus());
        assertEquals(origin, res.getHeader("Access-Control-Allow-Origin"));
        assertNotEquals("*", res.getHeader("Access-Control-Allow-Origin"));
        assertEquals("true", res.getHeader("Access-Control-Allow-Credentials"));
    }

    private static void assertPreflightRejected(CorsFilter filter, String origin) throws Exception {
        MockHttpServletRequest req = new MockHttpServletRequest("OPTIONS", "/api/auth/setup-required");
        req.addHeader("Origin", origin);
        req.addHeader("Access-Control-Request-Method", "GET");
        MockHttpServletResponse res = new MockHttpServletResponse();

        filter.doFilter(req, res, new MockFilterChain());

        assertNull(res.getHeader("Access-Control-Allow-Origin"));
    }
}
