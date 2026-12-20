package com.autospare.service;

import com.autospare.dto.catalog.ProductRequest;
import com.autospare.dto.catalog.ProductResponse;
import com.autospare.dto.catalog.VehicleCompatibilityResponse;
import com.autospare.entity.Brand;
import com.autospare.entity.Category;
import com.autospare.entity.Product;
import com.autospare.repository.BrandRepository;
import com.autospare.repository.CategoryRepository;
import com.autospare.repository.ProductRepository;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ThreadLocalRandom;

@Service
public class ProductService {
    private final ProductRepository productRepository;
    private final CategoryRepository categoryRepository;
    private final BrandRepository brandRepository;
    private final JdbcTemplate jdbcTemplate;
    private final VehicleCompatibilityService vehicleCompatibilityService;

    public ProductService(
            ProductRepository productRepository,
            CategoryRepository categoryRepository,
            BrandRepository brandRepository,
            JdbcTemplate jdbcTemplate,
            VehicleCompatibilityService vehicleCompatibilityService
    ) {
        this.productRepository = productRepository;
        this.categoryRepository = categoryRepository;
        this.brandRepository = brandRepository;
        this.jdbcTemplate = jdbcTemplate;
        this.vehicleCompatibilityService = vehicleCompatibilityService;
    }

    @Transactional(readOnly = true)
    public List<ProductResponse> list(
            String search, Long categoryId, boolean includeInactive,
            String make, String model, Integer year, String engineType
    ) {
        String normalized = search == null ? "" : search.trim();
        List<Product> products = productRepository.search(
                normalized,
                categoryId,
                includeInactive,
                cleanFilter(make),
                cleanFilter(model),
                year,
                cleanFilter(engineType)
        );
        Map<Long, List<VehicleCompatibilityResponse>> fitments = vehicleCompatibilityService.listForProducts(
                products.stream().map(Product::getId).toList()
        );
        return products.stream()
                .map(product -> toResponse(product, fitments.getOrDefault(product.getId(), List.of())))
                .toList();
    }

    @Transactional(readOnly = true)
    public ProductResponse get(long id) {
        Product product = productRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found"));
        Map<Long, List<VehicleCompatibilityResponse>> fitments =
                vehicleCompatibilityService.listForProducts(List.of(id));
        return toResponse(product, fitments.getOrDefault(id, List.of()));
    }

    @Transactional
    public ProductResponse create(ProductRequest request) {
        String sku = request.sku().trim();
        String barcode = clean(request.barcode());
        ensureUniqueCodes(sku, barcode, null);

        Product product = new Product();
        apply(product, request);
        product.setSku(sku);
        product.setBarcode(barcode);
        try {
            product = productRepository.saveAndFlush(product);
        } catch (DataIntegrityViolationException exception) {
            throw duplicateCodeException(exception);
        }

        int initialStock = request.initialStock() == null ? 0 : request.initialStock();
        jdbcTemplate.update(
                """
                INSERT INTO inventory (product_id, quantity_on_hand, average_unit_cost, updated_at)
                VALUES (?, ?, ?, ?)
                """,
                product.getId(), initialStock, product.getPurchasePrice(), OffsetDateTime.now()
        );
        if (initialStock > 0) {
            jdbcTemplate.update("""
                    INSERT INTO stock_movements
                        (product_id, movement_type, quantity_change, quantity_after, reason,
                         unit_cost, inventory_value_change, average_cost_after, reference_type, reference_id)
                    VALUES (?, 'INITIAL_STOCK', ?, ?, 'Initial stock entered during product setup',
                            ?, ?, ?, 'PRODUCT', ?)
                    """, product.getId(), initialStock, initialStock,
                    product.getPurchasePrice(),
                    product.getPurchasePrice().multiply(java.math.BigDecimal.valueOf(initialStock)),
                    product.getPurchasePrice(), product.getId());
        }
        vehicleCompatibilityService.replace(product.getId(), request.compatibleVehicles());
        Map<Long, List<VehicleCompatibilityResponse>> fitments =
                vehicleCompatibilityService.listForProducts(List.of(product.getId()));
        return toResponse(product, fitments.getOrDefault(product.getId(), List.of()));
    }

    @Transactional
    public ProductResponse update(long id, ProductRequest request) {
        Product product = productRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found"));
        ensureUniqueCodes(request.sku().trim(), clean(request.barcode()), id);
        apply(product, request);
        product.setSku(request.sku().trim());
        product.setBarcode(clean(request.barcode()));
        try {
            productRepository.flush();
        } catch (DataIntegrityViolationException exception) {
            throw duplicateCodeException(exception);
        }
        vehicleCompatibilityService.replace(product.getId(), request.compatibleVehicles());
        Map<Long, List<VehicleCompatibilityResponse>> fitments =
                vehicleCompatibilityService.listForProducts(List.of(id));
        return toResponse(product, fitments.getOrDefault(id, List.of()));
    }

    @Transactional
    public void deactivate(long id) {
        Product product = productRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found"));
        product.setActive(false);
    }

    @Transactional(readOnly = true)
    public ProductResponse findByBarcode(String barcode) {
        String normalized = clean(barcode);
        if (normalized == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Barcode is required");
        }
        Product product = productRepository.findByBarcodeIgnoreCase(normalized)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown barcode"));
        Map<Long, List<VehicleCompatibilityResponse>> fitments =
                vehicleCompatibilityService.listForProducts(List.of(product.getId()));
        return toResponse(product, fitments.getOrDefault(product.getId(), List.of()));
    }

    public String generateBarcode() {
        for (int attempt = 0; attempt < 25; attempt++) {
            String candidate = randomEan13();
            if (!productRepository.existsByBarcodeIgnoreCase(candidate)) {
                return candidate;
            }
        }
        throw new ResponseStatusException(HttpStatus.CONFLICT, "Unable to generate a unique barcode. Try again.");
    }

    private void ensureUniqueCodes(String sku, String barcode, Long currentId) {
        boolean skuExists = currentId == null
                ? productRepository.existsBySkuIgnoreCase(sku)
                : productRepository.existsBySkuIgnoreCaseAndIdNot(sku, currentId);
        if (skuExists) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This SKU is already in use");
        }
        boolean barcodeExists = barcode != null && (currentId == null
                ? productRepository.existsByBarcodeIgnoreCase(barcode)
                : productRepository.existsByBarcodeIgnoreCaseAndIdNot(barcode, currentId));
        if (barcodeExists) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "This barcode is already assigned to another product"
            );
        }
    }

    private ResponseStatusException duplicateCodeException(DataIntegrityViolationException exception) {
        String details = String.valueOf(exception.getMostSpecificCause().getMessage()).toLowerCase();
        if (details.contains("barcode")) {
            return new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "This barcode is already assigned to another product",
                    exception
            );
        }
        if (details.contains("sku")) {
            return new ResponseStatusException(HttpStatus.CONFLICT, "This SKU is already in use", exception);
        }
        return new ResponseStatusException(HttpStatus.CONFLICT, "SKU or barcode is already in use", exception);
    }

    static String ean13CheckDigit(String twelveDigits) {
        int sum = 0;
        for (int i = 0; i < 12; i++) {
            int digit = twelveDigits.charAt(i) - '0';
            sum += digit * (i % 2 == 0 ? 1 : 3);
        }
        return String.valueOf((10 - (sum % 10)) % 10);
    }

    private String randomEan13() {
        long body = ThreadLocalRandom.current().nextLong(1_000_000_000L);
        String twelve = "200" + String.format("%09d", body);
        return twelve + ean13CheckDigit(twelve);
    }

    private void apply(Product product, ProductRequest request) {
        Category category = categoryRepository.findById(request.categoryId())
                .filter(Category::isActive)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Active category not found"));
        Brand brand = null;
        if (request.brandId() != null) {
            brand = brandRepository.findById(request.brandId())
                    .filter(Brand::isActive)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Active brand not found"));
        }

        DiscountCalculator.DiscountResult retailDiscount = DiscountCalculator.calculate(
                request.retailPrice(),
                request.retailDiscountType(),
                request.retailDiscountValue(),
                request.purchasePrice()
        );
        DiscountCalculator.DiscountResult wholesaleDiscount = DiscountCalculator.calculate(
                request.wholesalePrice(),
                request.wholesaleDiscountType(),
                request.wholesaleDiscountValue(),
                request.purchasePrice()
        );

        product.setName(request.name().trim());
        product.setCategory(category);
        product.setBrand(brand);
        product.setPartNumber(clean(request.partNumber()));
        product.setDescription(clean(request.description()));
        product.setPurchasePrice(DiscountCalculator.normalizeValue(request.purchasePrice()));
        product.setRetailPrice(retailDiscount.originalPrice());
        product.setRetailDiscountType(retailDiscount.discountType());
        product.setRetailDiscountValue(retailDiscount.discountValue());
        product.setWholesalePrice(wholesaleDiscount.originalPrice());
        product.setWholesaleDiscountType(wholesaleDiscount.discountType());
        product.setWholesaleDiscountValue(wholesaleDiscount.discountValue());
        product.setMinimumStock(request.minimumStock());
        product.setUnit(request.unit().trim());
    }

    private ProductResponse toResponse(Product product, List<VehicleCompatibilityResponse> compatibleVehicles) {
        Integer stock = jdbcTemplate.query(
                "SELECT quantity_on_hand FROM inventory WHERE product_id = ?",
                resultSet -> resultSet.next() ? resultSet.getInt(1) : 0,
                product.getId()
        );
        Category category = product.getCategory();
        Brand brand = product.getBrand();
        DiscountCalculator.DiscountResult retailDiscount = DiscountCalculator.computeUnchecked(
                product.getRetailPrice(),
                product.getRetailDiscountType(),
                product.getRetailDiscountValue()
        );
        DiscountCalculator.DiscountResult wholesaleDiscount = DiscountCalculator.computeUnchecked(
                product.getWholesalePrice(),
                product.getWholesaleDiscountType(),
                product.getWholesaleDiscountValue()
        );
        return new ProductResponse(
                product.getId(),
                product.getSku(),
                product.getBarcode(),
                product.getName(),
                category.getId(),
                category.getName(),
                brand == null ? null : brand.getId(),
                brand == null ? null : brand.getName(),
                product.getPartNumber(),
                product.getDescription(),
                product.getPurchasePrice(),
                product.getRetailPrice(),
                retailDiscount.discountType(),
                retailDiscount.discountValue(),
                retailDiscount.discountAmount(),
                retailDiscount.finalPrice(),
                product.getWholesalePrice(),
                wholesaleDiscount.discountType(),
                wholesaleDiscount.discountValue(),
                wholesaleDiscount.discountAmount(),
                wholesaleDiscount.finalPrice(),
                stock == null ? 0 : stock,
                product.getMinimumStock(),
                product.getUnit(),
                product.isActive(),
                compatibleVehicles
        );
    }

    private String cleanFilter(String value) {
        return value == null ? "" : value.trim();
    }

    private String clean(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
