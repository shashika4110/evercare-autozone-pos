package com.autospare.dto.customers;

public enum CreditAgingCategory {
    NORMAL,
    WARNING,
    OVERDUE;

    public static CreditAgingCategory fromDays(long days) {
        if (days >= 60) {
            return OVERDUE;
        }
        if (days >= 30) {
            return WARNING;
        }
        return NORMAL;
    }
}
