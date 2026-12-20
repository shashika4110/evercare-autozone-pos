package com.autospare.service;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.util.Locale;

public final class DiscountCalculator {
    public static final String TYPE_PERCENTAGE = "PERCENTAGE";
    public static final String TYPE_FIXED_AMOUNT = "FIXED_AMOUNT";

    private static final BigDecimal ONE_HUNDRED = new BigDecimal("100");
    private static final BigDecimal ZERO = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);

    private DiscountCalculator() {
    }

    public static String normalizeType(String rawType) {
        if (rawType == null || rawType.isBlank()) {
            return TYPE_PERCENTAGE;
        }
        String normalized = rawType.trim().toUpperCase(Locale.ROOT);
        if (!TYPE_PERCENTAGE.equals(normalized) && !TYPE_FIXED_AMOUNT.equals(normalized)) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Discount type must be PERCENTAGE or FIXED_AMOUNT"
            );
        }
        return normalized;
    }

    public static BigDecimal normalizeValue(BigDecimal rawValue) {
        if (rawValue == null) {
            return ZERO;
        }
        return rawValue.setScale(2, RoundingMode.HALF_UP);
    }

    public static DiscountResult calculate(
            BigDecimal originalPrice,
            String rawDiscountType,
            BigDecimal rawDiscountValue,
            BigDecimal purchasePrice
    ) {
        BigDecimal price = normalizeValue(originalPrice);
        BigDecimal cost = normalizeValue(purchasePrice);
        String type = normalizeType(rawDiscountType);
        BigDecimal value = normalizeValue(rawDiscountValue);

        if (value.signum() < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Discount value cannot be negative");
        }
        if (TYPE_PERCENTAGE.equals(type) && value.compareTo(ONE_HUNDRED) > 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Percentage discount cannot exceed 100%");
        }

        DiscountResult result = computeUnchecked(price, type, value);
        if (result.finalPrice().compareTo(cost) <= 0) {
            if (result.discountAmount().signum() > 0) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Discount cannot be applied! The final selling price (Rs. " + formatAmount(result.finalPrice())
                                + ") must be higher than the purchase price (Rs. " + formatAmount(cost)
                                + "). Please reduce the discount."
                );
            }
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "The final selling price (Rs. " + formatAmount(result.finalPrice())
                            + ") must be higher than the purchase price (Rs. " + formatAmount(cost) + ")."
            );
        }

        return result;
    }

    public static DiscountResult computeUnchecked(
            BigDecimal originalPrice,
            String rawDiscountType,
            BigDecimal rawDiscountValue
    ) {
        BigDecimal price = normalizeValue(originalPrice);
        String type = rawDiscountType == null || rawDiscountType.isBlank()
                ? TYPE_PERCENTAGE
                : rawDiscountType.trim().toUpperCase(Locale.ROOT);
        BigDecimal value = normalizeValue(rawDiscountValue);
        BigDecimal discountAmount;
        BigDecimal equivalentPercentage;
        if (TYPE_PERCENTAGE.equals(type)) {
            discountAmount = price.multiply(value).divide(ONE_HUNDRED, 2, RoundingMode.HALF_UP);
            equivalentPercentage = value.signum() == 0 ? ZERO : value;
        } else {
            discountAmount = value;
            equivalentPercentage = discountAmount.signum() == 0 || price.signum() <= 0
                    ? ZERO
                    : discountAmount.multiply(ONE_HUNDRED).divide(price, 2, RoundingMode.HALF_UP);
        }
        BigDecimal finalPrice = price.subtract(discountAmount).setScale(2, RoundingMode.HALF_UP);
        return new DiscountResult(price, type, value, discountAmount, equivalentPercentage, finalPrice);
    }

    public static String formatAmount(BigDecimal amount) {
        DecimalFormat formatter = new DecimalFormat("#,##0.00", DecimalFormatSymbols.getInstance(Locale.US));
        return formatter.format(normalizeValue(amount));
    }

    public record DiscountResult(
            BigDecimal originalPrice,
            String discountType,
            BigDecimal discountValue,
            BigDecimal discountAmount,
            BigDecimal equivalentPercentage,
            BigDecimal finalPrice
    ) {
    }
}
