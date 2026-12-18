package com.autospare.dto.customers;

import java.util.List;

public record OverdueNotificationListResponse(
        int activeCount,
        List<OverdueNotificationResponse> notifications
) {
}
