package com.autospare;

import com.autospare.exception.ApiExceptionHandler;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.springframework.test.web.servlet.setup.MockMvcBuilders.standaloneSetup;

class ApiExceptionHandlerTest {
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = standaloneSetup(new BusinessErrorController())
                .setControllerAdvice(new ApiExceptionHandler())
                .build();
    }

    @Test
    void returnsBusinessErrorStatusAndMessageWithoutErrorDispatch() throws Exception {
        mockMvc.perform(get("/test/business-error"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.message").value("Stock adjustment cannot be zero"));
    }

    @RestController
    static class BusinessErrorController {
        @GetMapping("/test/business-error")
        void fail() {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Stock adjustment cannot be zero");
        }
    }
}
