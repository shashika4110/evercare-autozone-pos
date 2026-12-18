package com.autospare.dto.dashboard;

import java.math.BigDecimal;

public record TopSellingProductResponse(
        Long productId,
        String productName,
        String sku,
        long unitsSold,
        BigDecimal revenue,
        BigDecimal profit
) {
}
