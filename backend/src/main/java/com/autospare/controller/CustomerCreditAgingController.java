package com.autospare.controller;

import com.autospare.dto.customers.CreditAgingSummaryResponse;
import com.autospare.dto.customers.CustomerCreditAgingRowResponse;
import com.autospare.dto.customers.OverdueNotificationListResponse;
import com.autospare.service.CustomerCreditAgingService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/credit-aging")
public class CustomerCreditAgingController {
    private final CustomerCreditAgingService agingService;

    public CustomerCreditAgingController(CustomerCreditAgingService agingService) {
        this.agingService = agingService;
    }

    @GetMapping("/summary")
    public CreditAgingSummaryResponse summary() {
        return agingService.summary();
    }

    @GetMapping("/customers")
    public List<CustomerCreditAgingRowResponse> customers(
            @RequestParam(required = false) String filter,
            @RequestParam(required = false) String search,
            @RequestParam(required = false, defaultValue = "overdueDays") String sortBy,
            @RequestParam(required = false, defaultValue = "desc") String sortDir
    ) {
        return agingService.listCustomers(filter, search, sortBy, sortDir);
    }

    @GetMapping("/customers/{customerId}")
    public ResponseEntity<CustomerCreditAgingRowResponse> customer(@PathVariable long customerId) {
        CustomerCreditAgingRowResponse row = agingService.getCustomerAging(customerId);
        if (row == null) {
            return ResponseEntity.noContent().build();
        }
        return ResponseEntity.ok(row);
    }

    @GetMapping("/notifications")
    public OverdueNotificationListResponse notifications() {
        return agingService.listActiveNotifications();
    }
}
