package com.autospare;

import com.autospare.dto.customers.CreditAgingCategory;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class CustomerCreditAgingServiceTest {
    @Test
    void categorizesDaysIntoNormalWarningAndOverdue() {
        assertEquals(CreditAgingCategory.NORMAL, CreditAgingCategory.fromDays(0));
        assertEquals(CreditAgingCategory.NORMAL, CreditAgingCategory.fromDays(10));
        assertEquals(CreditAgingCategory.NORMAL, CreditAgingCategory.fromDays(29));
        assertEquals(CreditAgingCategory.WARNING, CreditAgingCategory.fromDays(30));
        assertEquals(CreditAgingCategory.WARNING, CreditAgingCategory.fromDays(59));
        assertEquals(CreditAgingCategory.OVERDUE, CreditAgingCategory.fromDays(60));
        assertEquals(CreditAgingCategory.OVERDUE, CreditAgingCategory.fromDays(120));
    }
}
