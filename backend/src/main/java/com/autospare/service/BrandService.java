package com.autospare.service;

import com.autospare.dto.catalog.BrandRequest;
import com.autospare.dto.catalog.BrandResponse;
import com.autospare.entity.Brand;
import com.autospare.repository.BrandRepository;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

@Service
public class BrandService {
    private final BrandRepository brandRepository;

    public BrandService(BrandRepository brandRepository) {
        this.brandRepository = brandRepository;
    }

    @Transactional(readOnly = true)
    public List<BrandResponse> list() {
        return brandRepository.findAllByActiveTrueOrderByNameAsc().stream()
                .map(brand -> new BrandResponse(brand.getId(), brand.getName()))
                .toList();
    }

    @Transactional
    public BrandResponse create(BrandRequest request) {
        String name = request.name().trim();
        if (brandRepository.existsByNameIgnoreCase(name)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Brand already exists");
        }
        Brand brand = new Brand();
        brand.setName(name);
        try {
            brand = brandRepository.saveAndFlush(brand);
        } catch (DataIntegrityViolationException exception) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Brand already exists", exception);
        }
        return new BrandResponse(brand.getId(), brand.getName());
    }
}
