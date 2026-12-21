import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, Box, Camera, Edit3, Plus, Printer, ScanBarcode, Search, X } from 'lucide-react'
import BarcodeCameraScanner from './BarcodeCameraScanner.jsx'
import { printBarcodeLabels } from './barcodeLabels.js'
import { DISCOUNT_TYPES, calculateDiscount, formatPct, formatRs } from './discountUtils.js'

const blankVehicle = {
  make: '',
  model: '',
  engineType: '',
  yearFrom: '',
  yearTo: '',
}

const blankProduct = {
  sku: '',
  barcode: '',
  name: '',
  categoryId: '',
  brandId: '',
  partNumber: '',
  description: '',
  purchasePrice: '',
  retailPrice: '',
  retailDiscountType: DISCOUNT_TYPES.PERCENTAGE,
  retailDiscountValue: '0',
  wholesalePrice: '',
  wholesaleDiscountType: DISCOUNT_TYPES.PERCENTAGE,
  wholesaleDiscountValue: '0',
  minimumStock: 0,
  unit: 'piece',
  initialStock: 0,
  compatibleVehicles: [{ ...blankVehicle }],
}

const currency = new Intl.NumberFormat('en-LK', {
  style: 'currency',
  currency: 'LKR',
  maximumFractionDigits: 2,
})

const vehicleLabel = (vehicle) => {
  const years = vehicle.yearFrom || vehicle.yearTo
    ? `${vehicle.yearFrom || 'Any'}-${vehicle.yearTo || 'Any'}`
    : 'all years'
  return [vehicle.make, vehicle.model, years, vehicle.engineType].filter(Boolean).join(' · ')
}

export default function ProductsPage({ token, prefillBarcode, onPrefillConsumed }) {
  const [products, setProducts] = useState([])
  const [categories, setCategories] = useState([])
  const [brands, setBrands] = useState([])
  const [search, setSearch] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [vehicleFilters, setVehicleFilters] = useState({ make: '', model: '', year: '', engineType: '' })
  const [productForm, setProductForm] = useState(blankProduct)
  const [categoryForm, setCategoryForm] = useState({ name: '', description: '' })
  const [editingProduct, setEditingProduct] = useState(null)
  const [showProductForm, setShowProductForm] = useState(false)
  const [showCategoryForm, setShowCategoryForm] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selectedIds, setSelectedIds] = useState([])
  const [labelCopies, setLabelCopies] = useState(1)
  const [showBarcodeCamera, setShowBarcodeCamera] = useState(false)
  const [generatingBarcode, setGeneratingBarcode] = useState(false)
  const barcodeInputRef = useRef(null)

  const request = useCallback(async (url, options = {}) => {
    const response = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      throw new Error(body.message || body.detail || `Request failed (${response.status})`)
    }
    if (response.status === 204) return null
    return response.json()
  }, [token])

  const loadCatalog = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams()
      if (search.trim()) params.set('search', search.trim())
      if (categoryId) params.set('categoryId', categoryId)
      Object.entries(vehicleFilters).forEach(([key, value]) => {
        if (value.trim()) params.set(key, value.trim())
      })
      const [productRows, categoryRows, brandRows] = await Promise.all([
        request(`/api/products?${params}`),
        request('/api/categories'),
        request('/api/brands'),
      ])
      setProducts(productRows)
      setCategories(categoryRows.filter((category) => category.active))
      setBrands(brandRows)
    } catch (caught) {
      setError(caught.message)
    } finally {
      setLoading(false)
    }
  }, [categoryId, request, search, vehicleFilters])

  useEffect(() => {
    const timeout = window.setTimeout(loadCatalog, 200)
    return () => window.clearTimeout(timeout)
  }, [loadCatalog])

  useEffect(() => {
    if (!prefillBarcode?.barcode) return
    setEditingProduct(null)
    setProductForm({
      ...blankProduct,
      barcode: prefillBarcode.barcode,
      compatibleVehicles: [{ ...blankVehicle }],
    })
    setShowProductForm(true)
    setError('')
    setNotice('')
    onPrefillConsumed?.()
  }, [onPrefillConsumed, prefillBarcode])

  const setField = (event) => {
    setProductForm((current) => ({ ...current, [event.target.name]: event.target.value }))
  }

  const openNewProduct = () => {
    setEditingProduct(null)
    setProductForm({ ...blankProduct, compatibleVehicles: [{ ...blankVehicle }] })
    setShowProductForm(true)
    setError('')
  }

  const openEditProduct = (product) => {
    setEditingProduct(product)
    const vehicles = (product.compatibleVehicles || []).map((vehicle) => ({
      make: vehicle.make || '',
      model: vehicle.model || '',
      engineType: vehicle.engineType || '',
      yearFrom: vehicle.yearFrom ?? '',
      yearTo: vehicle.yearTo ?? '',
    }))
    setProductForm({
      sku: product.sku,
      barcode: product.barcode || '',
      name: product.name,
      categoryId: String(product.categoryId),
      brandId: product.brandId ? String(product.brandId) : '',
      partNumber: product.partNumber || '',
      description: product.description || '',
      purchasePrice: product.purchasePrice,
      retailPrice: product.retailPrice,
      retailDiscountType: product.retailDiscountType || DISCOUNT_TYPES.PERCENTAGE,
      retailDiscountValue: product.retailDiscountValue ?? 0,
      wholesalePrice: product.wholesalePrice,
      wholesaleDiscountType: product.wholesaleDiscountType || DISCOUNT_TYPES.PERCENTAGE,
      wholesaleDiscountValue: product.wholesaleDiscountValue ?? 0,
      minimumStock: product.minimumStock,
      unit: product.unit,
      initialStock: 0,
      compatibleVehicles: vehicles.length > 0 ? vehicles : [{ ...blankVehicle }],
    })
    setShowProductForm(true)
    setError('')
  }

  const retailCalc = calculateDiscount({
    originalPrice: productForm.retailPrice,
    discountType: productForm.retailDiscountType,
    discountValue: productForm.retailDiscountValue,
    purchasePrice: productForm.purchasePrice,
  })
  const wholesaleCalc = calculateDiscount({
    originalPrice: productForm.wholesalePrice,
    discountType: productForm.wholesaleDiscountType,
    discountValue: productForm.wholesaleDiscountValue,
    purchasePrice: productForm.purchasePrice,
  })

  const saveProduct = async (event) => {
    event.preventDefault()
    if (!retailCalc.isValid) {
      setError(retailCalc.warning)
      return
    }
    if (!wholesaleCalc.isValid) {
      setError(wholesaleCalc.warning)
      return
    }
    const barcode = productForm.barcode.trim()
    const duplicate = products.find((product) =>
      barcode
      && product.barcode
      && product.barcode.toLowerCase() === barcode.toLowerCase()
      && product.id !== editingProduct?.id,
    )
    if (duplicate) {
      setError(`This barcode is already assigned to ${duplicate.name}.`)
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    const payload = {
      ...productForm,
      categoryId: Number(productForm.categoryId),
      brandId: productForm.brandId ? Number(productForm.brandId) : null,
      purchasePrice: Number(productForm.purchasePrice),
      retailPrice: Number(productForm.retailPrice),
      retailDiscountType: productForm.retailDiscountType,
      retailDiscountValue: Number(productForm.retailDiscountValue || 0),
      wholesalePrice: Number(productForm.wholesalePrice),
      wholesaleDiscountType: productForm.wholesaleDiscountType,
      wholesaleDiscountValue: Number(productForm.wholesaleDiscountValue || 0),
      minimumStock: Number(productForm.minimumStock),
      initialStock: Number(productForm.initialStock),
      compatibleVehicles: productForm.compatibleVehicles
        .filter((vehicle) => (
          (vehicle.make || '').trim()
          || (vehicle.model || '').trim()
          || (vehicle.engineType || '').trim()
          || String(vehicle.yearFrom ?? '').trim()
          || String(vehicle.yearTo ?? '').trim()
        ))
        .map((vehicle) => ({
          ...vehicle,
          make: (vehicle.make || '').trim(),
          model: (vehicle.model || '').trim(),
          engineType: (vehicle.engineType || '').trim() || null,
          yearFrom: vehicle.yearFrom === '' || vehicle.yearFrom == null ? null : Number(vehicle.yearFrom),
          yearTo: vehicle.yearTo === '' || vehicle.yearTo == null ? null : Number(vehicle.yearTo),
        })),
    }
    try {
      await request(
        editingProduct ? `/api/products/${editingProduct.id}` : '/api/products',
        {
          method: editingProduct ? 'PUT' : 'POST',
          body: JSON.stringify(payload),
        },
      )
      setShowProductForm(false)
      setNotice(editingProduct ? 'Product updated.' : 'Product created.')
      await loadCatalog()
    } catch (caught) {
      setError(caught.message)
    } finally {
      setSaving(false)
    }
  }

  const updateCompatibleVehicle = (index, key, value) => {
    setProductForm((current) => ({
      ...current,
      compatibleVehicles: current.compatibleVehicles.map((vehicle, row) =>
        row === index ? { ...vehicle, [key]: value } : vehicle),
    }))
  }

  const addCompatibleVehicle = () => {
    setProductForm((current) => ({
      ...current,
      compatibleVehicles: [...current.compatibleVehicles, {
        make: '', model: '', engineType: '', yearFrom: '', yearTo: '',
      }],
    }))
  }

  const removeCompatibleVehicle = (index) => {
    setProductForm((current) => ({
      ...current,
      compatibleVehicles: current.compatibleVehicles.filter((_, row) => row !== index),
    }))
  }

  const generateBarcode = async () => {
    setGeneratingBarcode(true)
    setError('')
    try {
      const generated = await request('/api/products/barcodes', { method: 'POST' })
      setProductForm((current) => ({ ...current, barcode: generated.barcode }))
    } catch (caught) {
      setError(caught.message)
    } finally {
      setGeneratingBarcode(false)
    }
  }

  const printProductLabels = (rows, copies = labelCopies) => {
    setError('')
    try {
      printBarcodeLabels(rows, copies)
    } catch (caught) {
      setError(caught.message)
    }
  }

  const toggleSelected = (productId) => {
    setSelectedIds((current) => current.includes(productId)
      ? current.filter((id) => id !== productId)
      : [...current, productId])
  }

  const selectableProductIds = products
    .filter((product) => Boolean(product.barcode))
    .map((product) => product.id)
  const allSelectableSelected = selectableProductIds.length > 0
    && selectableProductIds.every((id) => selectedIds.includes(id))

  const toggleSelectAll = () => {
    if (allSelectableSelected) {
      setSelectedIds((current) => current.filter((id) => !selectableProductIds.includes(id)))
    } else {
      setSelectedIds((current) => Array.from(new Set([...current, ...selectableProductIds])))
    }
  }

  const deactivateProduct = async (product) => {
    if (!window.confirm(`Deactivate ${product.name}? It will no longer appear in active product searches.`)) return
    setError('')
    setNotice('')
    try {
      await request(`/api/products/${product.id}`, { method: 'DELETE' })
      setNotice(`${product.name} deactivated.`)
      await loadCatalog()
    } catch (caught) {
      setError(caught.message)
    }
  }

  const createCategory = async (event) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const category = await request('/api/categories', {
        method: 'POST',
        body: JSON.stringify(categoryForm),
      })
      setCategories((current) => [...current, category].sort((a, b) => a.name.localeCompare(b.name)))
      setProductForm((current) => ({ ...current, categoryId: String(category.id) }))
      setCategoryForm({ name: '', description: '' })
      setShowCategoryForm(false)
      setNotice('Category created.')
    } catch (caught) {
      setError(caught.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="dashboard products-page">
      <div className="page-heading product-heading">
        <div>
          <span className="eyebrow">Catalog management</span>
          <h1>Products</h1>
          <p>Manage spare parts, prices, and stock thresholds.</p>
        </div>
        <button className="primary-button add-product-button" onClick={openNewProduct}>
          <Plus size={18} /> Add product
        </button>
      </div>

      {notice && <div className="success-message">{notice}</div>}
      {error && <div className="error-message"><AlertCircle size={17} />{error}</div>}

      <div className="catalog-toolbar">
        <label className="catalog-search">
          <Search size={18} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, SKU, barcode, or part number"
          />
        </label>
        <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
          <option value="">All categories</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>{category.name}</option>
          ))}
        </select>
        <div className="vehicle-search-grid">
          <input aria-label="Vehicle make" placeholder="Vehicle make" value={vehicleFilters.make} onChange={(event) => setVehicleFilters((current) => ({ ...current, make: event.target.value }))} />
          <input aria-label="Vehicle model" placeholder="Vehicle model" value={vehicleFilters.model} onChange={(event) => setVehicleFilters((current) => ({ ...current, model: event.target.value }))} />
          <input aria-label="Manufacturing year" type="number" min="1886" max="2100" placeholder="Year" value={vehicleFilters.year} onChange={(event) => setVehicleFilters((current) => ({ ...current, year: event.target.value }))} />
          <input aria-label="Engine type" placeholder="Engine type" value={vehicleFilters.engineType} onChange={(event) => setVehicleFilters((current) => ({ ...current, engineType: event.target.value }))} />
        </div>
        <span className="catalog-count">{products.length} products</span>
        <label className="label-copies-field">
          <span>Copies</span>
          <input
            type="number"
            min="1"
            max="100"
            step="1"
            value={labelCopies}
            aria-label="Label copies per product"
            onChange={(event) => setLabelCopies(Math.max(1, Math.min(100, Number(event.target.value) || 1)))}
          />
        </label>
        <button
          type="button"
          className="secondary-button"
          disabled={selectableProductIds.length === 0}
          onClick={toggleSelectAll}
        >
          {allSelectableSelected ? 'Deselect all' : 'Select all'}
        </button>
        <button
          type="button"
          className="secondary-button"
          disabled={selectedIds.length === 0}
          onClick={() => printProductLabels(products.filter((product) => selectedIds.includes(product.id)), labelCopies)}
        >
          <Printer size={16} /> Print selected labels
        </button>
      </div>

      <div className="catalog-table-wrap">
        <table className="catalog-table">
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  checked={allSelectableSelected}
                  disabled={selectableProductIds.length === 0}
                  aria-label="Select all products for label printing"
                  onChange={toggleSelectAll}
                />
              </th><th>Product</th><th>SKU / Barcode</th><th>Category</th>
              <th>Retail price</th><th>In stock</th><th>Status</th><th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="8" className="table-state">Loading products...</td></tr>
            ) : products.length === 0 ? (
              <tr>
                <td colSpan="8" className="table-state">
                  <Box size={28} />
                  <strong>No products found</strong>
                  <span>Add the first item to your catalog or change your search.</span>
                </td>
              </tr>
            ) : products.map((product) => (
              <tr key={product.id}>
                <td>
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(product.id)}
                    disabled={!product.barcode}
                    aria-label={`Select ${product.name} for label printing`}
                    onChange={() => toggleSelected(product.id)}
                  />
                </td>
                <td>
                  <div className="product-name">{product.name}</div>
                  <div className="product-subtext">{product.brandName || product.partNumber || 'Spare part'}</div>
                  {product.compatibleVehicles?.length > 0 && (
                    <div className="product-subtext">
                      Fits: {product.compatibleVehicles.map(vehicleLabel).join('; ')}
                    </div>
                  )}
                </td>
                <td><span className="sku-label">{product.sku}</span><div className="product-subtext">{product.barcode || 'No barcode'}</div></td>
                <td>{product.categoryName}</td>
                <td>
                  <div>{currency.format(product.finalRetailPrice ?? product.retailPrice)}</div>
                  {Number(product.retailDiscountAmount || 0) > 0 && (
                    <div className="product-subtext">
                      Orig: {formatRs(product.retailPrice)} ({formatPct(
                        product.retailDiscountType === DISCOUNT_TYPES.PERCENTAGE
                          ? product.retailDiscountValue
                          : (Number(product.retailPrice) > 0
                              ? (Number(product.retailDiscountAmount) / Number(product.retailPrice)) * 100
                              : 0),
                      )})
                    </div>
                  )}
                </td>
                <td>
                  <span className={product.currentStock <= product.minimumStock ? 'stock-badge low' : 'stock-badge'}>
                    {product.currentStock} {product.unit}
                  </span>
                </td>
                <td><span className="active-badge">{product.active ? 'Active' : 'Inactive'}</span></td>
                <td>
                  <div className="row-actions">
                    <button title="Edit product" aria-label={`Edit ${product.name}`} onClick={() => openEditProduct(product)}><Edit3 size={17} /></button>
                    {product.barcode && (
                      <button title="Print barcode" aria-label={`Print barcode for ${product.name}`} onClick={() => printProductLabels([product], labelCopies)}><Printer size={17} /></button>
                    )}
                    {product.active && <button title="Deactivate product" aria-label={`Deactivate ${product.name}`} onClick={() => deactivateProduct(product)}><X size={17} /></button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showProductForm && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setShowProductForm(false)
        }}>
          <section className="catalog-modal" role="dialog" aria-modal="true" aria-labelledby="product-modal-title">
            <div className="modal-heading">
              <div>
                <span className="eyebrow">{editingProduct ? 'Catalog item' : 'New catalog item'}</span>
                <h2 id="product-modal-title">{editingProduct ? 'Edit product' : 'Add product'}</h2>
              </div>
              <button className="modal-close" aria-label="Close dialog" onClick={() => setShowProductForm(false)}><X size={20} /></button>
            </div>
            <form className="catalog-form" onSubmit={saveProduct}>
              <label>Product name<input name="name" value={productForm.name} onChange={setField} required maxLength="200" /></label>
              <div className="form-grid">
                <label>SKU<input name="sku" value={productForm.sku} onChange={setField} required maxLength="80" /></label>
                <label>Barcode
                  <input
                    ref={barcodeInputRef}
                    name="barcode"
                    value={productForm.barcode}
                    onChange={setField}
                    maxLength="100"
                    placeholder="Scan, type, or generate"
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') event.preventDefault()
                    }}
                  />
                </label>
              </div>
              <div className="barcode-actions">
                <button type="button" className="secondary-button" onClick={generateBarcode} disabled={generatingBarcode}>
                  <ScanBarcode size={16} /> {generatingBarcode ? 'Generating...' : 'Generate barcode'}
                </button>
                <button type="button" className="secondary-button" onClick={() => setShowBarcodeCamera(true)}>
                  <Camera size={16} /> Scan with camera
                </button>
                {productForm.barcode && (
                  <button type="button" className="secondary-button" onClick={() => printProductLabels([{
                    ...productForm,
                    name: productForm.name || 'Product',
                  }], labelCopies)}>
                    <Printer size={16} /> Print barcode
                  </button>
                )}
                <small className="customer-input-hint">Optional. USB scanners type into this field and send Enter. Duplicate barcodes are rejected.</small>
              </div>
              <div className="form-grid">
                <label>Category
                  <div className="select-with-action">
                    <select name="categoryId" value={productForm.categoryId} onChange={setField} required>
                      <option value="">Select category</option>
                      {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                    </select>
                    <button type="button" className="inline-add" title="Add category" onClick={() => setShowCategoryForm(true)}><Plus size={16} /></button>
                  </div>
                </label>
                <label>Product brand
                  <select name="brandId" value={productForm.brandId} onChange={setField}>
                    <option value="">No brand</option>
                    {brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
                  </select>
                </label>
              </div>
              <div className="form-grid three">
                <label>Purchase price (LKR)<input type="number" name="purchasePrice" value={productForm.purchasePrice} onChange={setField} min="0" step="0.01" required /></label>
                <label>Retail price (LKR)<input type="number" name="retailPrice" value={productForm.retailPrice} onChange={setField} min="0" step="0.01" required /></label>
                <label>Wholesale price (LKR)<input type="number" name="wholesalePrice" value={productForm.wholesalePrice} onChange={setField} min="0" step="0.01" required /></label>
              </div>
              <div className="product-discount-panels">
                <div className={`product-discount-card${!retailCalc.isValid && productForm.retailPrice !== '' ? ' invalid' : ''}`}>
                  <strong>Retail discount</strong>
                  <div className="form-grid">
                    <label>Retail discount type
                      <select name="retailDiscountType" value={productForm.retailDiscountType} onChange={setField}>
                        <option value={DISCOUNT_TYPES.PERCENTAGE}>Percentage (%)</option>
                        <option value={DISCOUNT_TYPES.FIXED_AMOUNT}>Fixed amount (LKR)</option>
                      </select>
                    </label>
                    <label>Retail discount value ({productForm.retailDiscountType === DISCOUNT_TYPES.PERCENTAGE ? '%' : 'LKR'})
                      <input
                        type="number"
                        name="retailDiscountValue"
                        value={productForm.retailDiscountValue}
                        onChange={setField}
                        min="0"
                        max={productForm.retailDiscountType === DISCOUNT_TYPES.PERCENTAGE ? '100' : undefined}
                        step="0.01"
                      />
                    </label>
                  </div>
                  <div className="discount-summary-grid">
                    <div>
                      <span>Discount amount (LKR)</span>
                      <strong>{formatRs(retailCalc.discountAmount)} ({formatPct(retailCalc.equivalentPercentage)})</strong>
                    </div>
                    <div>
                      <span>Final retail price (LKR)</span>
                      <strong className={!retailCalc.isValid && productForm.retailPrice !== '' ? 'price-invalid' : 'price-final'}>
                        {formatRs(retailCalc.finalPrice)}
                      </strong>
                    </div>
                  </div>
                  {!retailCalc.isValid && productForm.retailPrice !== '' && (
                    <div className="discount-warning"><AlertCircle size={15} /><span>{retailCalc.warning}</span></div>
                  )}
                </div>
                <div className={`product-discount-card${!wholesaleCalc.isValid && productForm.wholesalePrice !== '' ? ' invalid' : ''}`}>
                  <strong>Wholesale discount</strong>
                  <div className="form-grid">
                    <label>Wholesale discount type
                      <select name="wholesaleDiscountType" value={productForm.wholesaleDiscountType} onChange={setField}>
                        <option value={DISCOUNT_TYPES.PERCENTAGE}>Percentage (%)</option>
                        <option value={DISCOUNT_TYPES.FIXED_AMOUNT}>Fixed amount (LKR)</option>
                      </select>
                    </label>
                    <label>Wholesale discount value ({productForm.wholesaleDiscountType === DISCOUNT_TYPES.PERCENTAGE ? '%' : 'LKR'})
                      <input
                        type="number"
                        name="wholesaleDiscountValue"
                        value={productForm.wholesaleDiscountValue}
                        onChange={setField}
                        min="0"
                        max={productForm.wholesaleDiscountType === DISCOUNT_TYPES.PERCENTAGE ? '100' : undefined}
                        step="0.01"
                      />
                    </label>
                  </div>
                  <div className="discount-summary-grid">
                    <div>
                      <span>Discount amount (LKR)</span>
                      <strong>{formatRs(wholesaleCalc.discountAmount)} ({formatPct(wholesaleCalc.equivalentPercentage)})</strong>
                    </div>
                    <div>
                      <span>Final wholesale price (LKR)</span>
                      <strong className={!wholesaleCalc.isValid && productForm.wholesalePrice !== '' ? 'price-invalid' : 'price-final'}>
                        {formatRs(wholesaleCalc.finalPrice)}
                      </strong>
                    </div>
                  </div>
                  {!wholesaleCalc.isValid && productForm.wholesalePrice !== '' && (
                    <div className="discount-warning"><AlertCircle size={15} /><span>{wholesaleCalc.warning}</span></div>
                  )}
                </div>
              </div>
              <div className="form-grid three">
                <label>Minimum stock<input type="number" name="minimumStock" value={productForm.minimumStock} onChange={setField} min="0" step="1" required /></label>
                {!editingProduct && <label>Opening stock<input type="number" name="initialStock" value={productForm.initialStock} onChange={setField} min="0" step="1" /></label>}
                <label>Unit<input name="unit" value={productForm.unit} onChange={setField} required maxLength="30" /></label>
              </div>
              <div className="form-grid">
                <label>Part number<input name="partNumber" value={productForm.partNumber} onChange={setField} maxLength="100" /></label>
                <label>Description<input name="description" value={productForm.description} onChange={setField} maxLength="5000" /></label>
              </div>
              <div className="vehicle-fitment-editor">
                <div className="form-section-heading">
                  <strong>Compatible vehicles</strong>
                  <button type="button" className="secondary-button" onClick={addCompatibleVehicle}><Plus size={15} /> Add vehicle</button>
                </div>
                {productForm.compatibleVehicles.map((vehicle, index) => {
                  const hasFitmentInput = Boolean(
                    (vehicle.make || '').trim()
                    || (vehicle.model || '').trim()
                    || (vehicle.engineType || '').trim()
                    || String(vehicle.yearFrom ?? '').trim()
                    || String(vehicle.yearTo ?? '').trim(),
                  )
                  return (
                    <div className="vehicle-fitment-row" key={`fitment-${index}`}>
                      <div className="form-grid three">
                        <label>Vehicle make<input value={vehicle.make || ''} onChange={(event) => updateCompatibleVehicle(index, 'make', event.target.value)} required={hasFitmentInput} maxLength="100" placeholder="e.g. Toyota" /></label>
                        <label>Vehicle model<input value={vehicle.model || ''} onChange={(event) => updateCompatibleVehicle(index, 'model', event.target.value)} required={hasFitmentInput} maxLength="100" placeholder="e.g. Corolla" /></label>
                        <label>Engine type<input value={vehicle.engineType || ''} onChange={(event) => updateCompatibleVehicle(index, 'engineType', event.target.value)} maxLength="100" placeholder="Any engine" /></label>
                      </div>
                      <div className="form-grid">
                        <label>Year from<input type="number" min="1886" max="2100" value={vehicle.yearFrom ?? ''} onChange={(event) => updateCompatibleVehicle(index, 'yearFrom', event.target.value)} placeholder="e.g. 2015" /></label>
                        <label>Year to<input type="number" min="1886" max="2100" value={vehicle.yearTo ?? ''} onChange={(event) => updateCompatibleVehicle(index, 'yearTo', event.target.value)} placeholder="e.g. 2020" /></label>
                      </div>
                      {(productForm.compatibleVehicles.length > 1 || hasFitmentInput) && (
                        <button type="button" className="text-button" onClick={() => removeCompatibleVehicle(index)}>Remove fitment</button>
                      )}
                    </div>
                  )
                })}
              </div>
              {error && <div className="error-message"><AlertCircle size={17} />{error}</div>}
              <div className="modal-actions">
                <button type="button" className="secondary-button" onClick={() => setShowProductForm(false)}>Cancel</button>
                <button type="submit" className="primary-button" disabled={saving}>{saving ? 'Saving...' : 'Save product'}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {showCategoryForm && (
        <div className="modal-backdrop nested-modal" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setShowCategoryForm(false)
        }}>
          <section className="catalog-modal category-modal" role="dialog" aria-modal="true" aria-labelledby="category-modal-title">
            <div className="modal-heading">
              <h2 id="category-modal-title">Add category</h2>
              <button className="modal-close" aria-label="Close dialog" onClick={() => setShowCategoryForm(false)}><X size={20} /></button>
            </div>
            <form className="catalog-form" onSubmit={createCategory}>
              <label>Category name<input value={categoryForm.name} onChange={(event) => setCategoryForm({ ...categoryForm, name: event.target.value })} required maxLength="120" /></label>
              <label>Description<input value={categoryForm.description} onChange={(event) => setCategoryForm({ ...categoryForm, description: event.target.value })} maxLength="500" /></label>
              <div className="modal-actions">
                <button type="button" className="secondary-button" onClick={() => setShowCategoryForm(false)}>Cancel</button>
                <button type="submit" className="primary-button" disabled={saving}>{saving ? 'Saving...' : 'Create category'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
      {showBarcodeCamera && (
        <BarcodeCameraScanner
          onDetected={(code) => {
            setProductForm((current) => ({ ...current, barcode: code }))
            setShowBarcodeCamera(false)
            window.setTimeout(() => barcodeInputRef.current?.focus(), 0)
          }}
          onClose={() => setShowBarcodeCamera(false)}
        />
      )}
    </section>
  )
}
