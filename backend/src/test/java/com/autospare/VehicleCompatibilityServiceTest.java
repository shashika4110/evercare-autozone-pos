package com.autospare;

import com.autospare.dto.catalog.VehicleCompatibilityRequest;
import com.autospare.service.VehicleCompatibilityService;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

class VehicleCompatibilityServiceTest {
    @Test
    void rejectsInvalidYearRangesBeforeReplacingExistingFitments() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        VehicleCompatibilityService service = new VehicleCompatibilityService(jdbcTemplate);

        assertThrows(ResponseStatusException.class, () -> service.replace(5L, List.of(
                new VehicleCompatibilityRequest("Toyota", "Corolla", "1.8L", 2018, 2012)
        )));

        verify(jdbcTemplate, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void rejectsDuplicateFitmentsBeforeReplacingExistingFitments() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        VehicleCompatibilityService service = new VehicleCompatibilityService(jdbcTemplate);
        var fitment = new VehicleCompatibilityRequest("Toyota", "Corolla", "1.8L", 2012, 2018);

        assertThrows(ResponseStatusException.class, () -> service.replace(5L, List.of(fitment, fitment)));

        verify(jdbcTemplate, never()).update(anyString(), any(Object[].class));
    }
}
