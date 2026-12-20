package com.autospare.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

@Entity
@Table(name = "products")
public class Product {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, unique = true, length = 80)
    private String sku;
    @Column(unique = true, length = 100)
    private String barcode;
    @Column(nullable = false, length = 200)
    private String name;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "category_id", nullable = false)
    private Category category;
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "brand_id")
    private Brand brand;
    @Column(name = "part_number", length = 100)
    private String partNumber;
    @Column(columnDefinition = "text")
    private String description;
    @Column(name = "purchase_price", nullable = false, precision = 12, scale = 2)
    private BigDecimal purchasePrice;
    @Column(name = "retail_price", nullable = false, precision = 12, scale = 2)
    private BigDecimal retailPrice;
    @Column(name = "retail_discount_type", nullable = false, length = 20)
    private String retailDiscountType = "PERCENTAGE";
    @Column(name = "retail_discount_value", nullable = false, precision = 12, scale = 2)
    private BigDecimal retailDiscountValue = BigDecimal.ZERO;
    @Column(name = "wholesale_price", nullable = false, precision = 12, scale = 2)
    private BigDecimal wholesalePrice;
    @Column(name = "wholesale_discount_type", nullable = false, length = 20)
    private String wholesaleDiscountType = "PERCENTAGE";
    @Column(name = "wholesale_discount_value", nullable = false, precision = 12, scale = 2)
    private BigDecimal wholesaleDiscountValue = BigDecimal.ZERO;
    @Column(name = "minimum_stock", nullable = false)
    private int minimumStock;
    @Column(nullable = false, length = 30)
    private String unit;
    @Column(nullable = false)
    private boolean active = true;
    @Column(name = "created_at", nullable = false)
    private OffsetDateTime createdAt;
    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;

    @PrePersist
    void onCreate() {
        OffsetDateTime now = OffsetDateTime.now();
        createdAt = now;
        updatedAt = now;
    }

    @PreUpdate
    void onUpdate() { updatedAt = OffsetDateTime.now(); }

    public Long getId() { return id; }
    public String getSku() { return sku; }
    public void setSku(String sku) { this.sku = sku; }
    public String getBarcode() { return barcode; }
    public void setBarcode(String barcode) { this.barcode = barcode; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public Category getCategory() { return category; }
    public void setCategory(Category category) { this.category = category; }
    public Brand getBrand() { return brand; }
    public void setBrand(Brand brand) { this.brand = brand; }
    public String getPartNumber() { return partNumber; }
    public void setPartNumber(String partNumber) { this.partNumber = partNumber; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public BigDecimal getPurchasePrice() { return purchasePrice; }
    public void setPurchasePrice(BigDecimal purchasePrice) { this.purchasePrice = purchasePrice; }
    public BigDecimal getRetailPrice() { return retailPrice; }
    public void setRetailPrice(BigDecimal retailPrice) { this.retailPrice = retailPrice; }
    public String getRetailDiscountType() { return retailDiscountType; }
    public void setRetailDiscountType(String retailDiscountType) { this.retailDiscountType = retailDiscountType; }
    public BigDecimal getRetailDiscountValue() { return retailDiscountValue; }
    public void setRetailDiscountValue(BigDecimal retailDiscountValue) { this.retailDiscountValue = retailDiscountValue; }
    public BigDecimal getWholesalePrice() { return wholesalePrice; }
    public void setWholesalePrice(BigDecimal wholesalePrice) { this.wholesalePrice = wholesalePrice; }
    public String getWholesaleDiscountType() { return wholesaleDiscountType; }
    public void setWholesaleDiscountType(String wholesaleDiscountType) { this.wholesaleDiscountType = wholesaleDiscountType; }
    public BigDecimal getWholesaleDiscountValue() { return wholesaleDiscountValue; }
    public void setWholesaleDiscountValue(BigDecimal wholesaleDiscountValue) { this.wholesaleDiscountValue = wholesaleDiscountValue; }
    public int getMinimumStock() { return minimumStock; }
    public void setMinimumStock(int minimumStock) { this.minimumStock = minimumStock; }
    public String getUnit() { return unit; }
    public void setUnit(String unit) { this.unit = unit; }
    public boolean isActive() { return active; }
    public void setActive(boolean active) { this.active = active; }
}
