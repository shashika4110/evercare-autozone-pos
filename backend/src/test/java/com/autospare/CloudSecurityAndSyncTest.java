package com.autospare;

import com.autospare.security.LoginRateLimitFilter;
import com.autospare.service.IdempotencyService;
import com.autospare.service.SyncEventService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class CloudSecurityAndSyncTest {
    @Test
    void rateLimiterBlocksExcessiveLoginAttemptsWith429() throws Exception {
        LoginRateLimitFilter filter = new LoginRateLimitFilter();
        for (int i = 0; i < 15; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/auth/login");
            req.setRemoteAddr("192.168.1.50");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, new MockFilterChain());
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest blockedReq = new MockHttpServletRequest("POST", "/api/auth/login");
        blockedReq.setRemoteAddr("192.168.1.50");
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();
        filter.doFilter(blockedReq, blockedRes, new MockFilterChain());
        assertEquals(429, blockedRes.getStatus());
    }

    @Test
    void idempotencyServiceReturnsCachedResultWithoutReExecutingAction() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        IdempotencyService service = new IdempotencyService(jdbcTemplate, new ObjectMapper());
        AtomicInteger calls = new AtomicInteger(0);

        when(jdbcTemplate.query(anyString(), any(RowMapper.class), any(), any()))
                .thenReturn(List.of())
                .thenReturn(List.of("{\"ok\":true}"));

        SamplePayload first = service.execute("key-123", "/api/sales/checkout", SamplePayload.class, () -> {
            calls.incrementAndGet();
            return new SamplePayload(true);
        });
        SamplePayload second = service.execute("key-123", "/api/sales/checkout", SamplePayload.class, () -> {
            calls.incrementAndGet();
            return new SamplePayload(true);
        });

        assertEquals(1, calls.get());
        assertEquals(first, second);
    }

    @Test
    void syncEventServiceSubscribesAndPublishes() {
        SyncEventService syncService = new SyncEventService();
        assertNotNull(syncService.subscribe());
        syncService.publish("SALE_CREATED");
    }

    public record SamplePayload(boolean ok) {
    }
}
