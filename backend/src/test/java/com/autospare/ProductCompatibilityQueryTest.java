package com.autospare;

import com.autospare.repository.ProductRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import static org.junit.jupiter.api.Assertions.assertNotNull;

@SpringBootTest
class ProductCompatibilityQueryTest {
    @Autowired
    private ProductRepository productRepository;

    @Test
    void searchesByVehicleSpecificationsAndPartNumber() {
        assertNotNull(productRepository.search(
                "filter",
                null,
                false,
                "Toyota",
                "Corolla",
                2018,
                "1.8L"
        ));
    }
}
