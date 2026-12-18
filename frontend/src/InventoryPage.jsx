import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, ArrowDownUp, Camera, History, Plus, Printer, ScanBarcode, Search, X } from 'lucide-react'
import BarcodeCameraScanner from './BarcodeCameraScanner.jsx'
import { printBarcodeLabels } from './barcodeLabels.js'
import useHidBarcodeScanner from './useHidBarcodeScanner.js'

const money = new Intl.NumberFormat('en-LK', {
  style: 'currency',
  currency: 'LKR',
  maximumFractionDigits: 2,
})

const dateTime = new Intl.DateTimeFormat('en-LK', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

const createRequestId = () => (
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`
)

const blankReceiveForm = {
  quantity: '1',
  purchasePrice: '',
  supplier: '',
  referenceNumber: '',
}

export default function InventoryPage({ token, onCreateProductWithBarcode }) {
  const [inventory, setInventory] = useState([])
  const [history, setHistory] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [search, setSearch] = useState('')
  const [lowStockOnly, setLowStockOnly] = useState(false)
  const [selected, setSelected] = useState(null)
  const [quantityChange, setQuantityChange] = useState('')
  const [reason, setReason] = useState('')
  const [loading, setLoading] = useState(true)
  const [historyLoading, setHistoryLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [showAddStock, setShowAddStock] = useState(false)
  const [showCameraScanner, setShowCameraScanner] = useState(false)
  const [barcodeInput, setBarcodeInput] = useState('')
  const [lookingUp, setLookingUp] = useState(false)
  const [matchedProduct, setMatchedProduct] = useState(null)
  const [unknownBarcode, setUnknownBarcode] = useState('')
  const [receiveForm, setReceiveForm] = useState(blankReceiveForm)
  const [receiveError, setReceiveError] = useState('')
  const [receiveSaving, setReceiveSaving] = useState(false)
  const [clientRequestId, setClientRequestId] = useState(createRequestId)

  const barcodeInputRef = useRef(null)
  const quantityInputRef = useRef(null)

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
      throw new Error(body.detail || body.message || `Request failed (${response.status})`)
    }
    return response.status === 204 ? null : response.json()
  }, [token])

  const loadInventory = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams()
      if (search.trim()) params.set('search', search.trim())
      if (lowStockOnly) params.set('lowStockOnly', 'true')
      setInventory(await request(`/api/inventory?${params}`))
    } catch (caught) {
      setError(caught.message)
    } finally {
      setLoading(false)
    }
  }, [lowStockOnly, request, search])

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true)
    try {
      const params = new URLSearchParams()
      if (search.trim()) params.set('search', search.trim())
      setHistory(await request(`/api/inventory/receiving-history?${params}`))
    } catch (caught) {
      setError(caught.message)
    } finally {
      setHistoryLoading(false)
    }
  }, [request, search])

  const loadSuppliers = useCallback(async () => {
    try {
      setSuppliers(await request('/api/inventory/suppliers'))
    } catch {
      /* supplier autocomplete is optional */
    }
  }, [request])

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      loadInventory()
      loadHistory()
    }, 200)
    return () => window.clearTimeout(timeout)
  }, [loadHistory, loadInventory])

  useEffect(() => {
    if (showAddStock) {
      loadSuppliers()
      window.setTimeout(() => barcodeInputRef.current?.focus(), 0)
    }
  }, [loadSuppliers, showAddStock])

  const openAddStockModal = () => {
    setShowAddStock(true)
    setBarcodeInput('')
    setMatchedProduct(null)
    setUnknownBarcode('')
    setReceiveForm(blankReceiveForm)
    setReceiveError('')
    setClientRequestId(createRequestId())
    setError('')
  }

  const closeAddStockModal = () => {
    setShowAddStock(false)
    setShowCameraScanner(false)
    setReceiveError('')
  }

  const lookupBarcode = useCallback(async (rawCode) => {
    const code = String(rawCode || '').trim()
    if (!code) {
      setReceiveError('Scan or enter a barcode.')
      return { ok: false, message: 'Scan or enter a barcode.' }
    }
    setBarcodeInput(code)
    setLookingUp(true)
    setReceiveError('')
    setUnknownBarcode('')
    try {
      const product = await request(`/api/products/lookup?barcode=${encodeURIComponent(code)}`)
      if (!product.active) {
        const message = `${product.name} is inactive and cannot receive stock.`
        setMatchedProduct(null)
        setReceiveError(message)
        return { ok: false, message }
      }
      setMatchedProduct(product)
      setReceiveForm((current) => ({
        ...current,
        quantity: '1',
        purchasePrice: String(product.purchasePrice ?? ''),
      }))
      setClientRequestId(createRequestId())
      window.setTimeout(() => {
        quantityInputRef.current?.focus()
        quantityInputRef.current?.select()
      }, 0)
      return { ok: true, message: `Found ${product.name} (${product.barcode})` }
    } catch (caught) {
      setMatchedProduct(null)
      const isUnknown = caught.message && caught.message.toLowerCase().includes('unknown')
      const message = isUnknown
        ? `No product found for barcode "${code}".`
        : (caught.message || `No product found for barcode "${code}".`)
      if (isUnknown) {
        setUnknownBarcode(code)
      }
      setReceiveError(message)
      return { ok: false, message }
    } finally {
      setLookingUp(false)
    }
  }, [request])

  useHidBarcodeScanner({
    enabled: showAddStock && !showCameraScanner,
    onScan: lookupBarcode,
    allowFrom: barcodeInputRef,
  })

  const receiveStock = async (event) => {
    event.preventDefault()
    if (!matchedProduct) {
      setReceiveError('Scan or look up a product barcode first.')
      return
    }
    const quantity = Number(receiveForm.quantity)
    const purchasePrice = Number(receiveForm.purchasePrice)
    if (!Number.isInteger(quantity) || quantity <= 0) {
      setReceiveError('Quantity to add must be a positive whole number.')
      return
    }
    if (!Number.isFinite(purchasePrice) || purchasePrice < 0) {
      setReceiveError('Purchase price must be zero or greater.')
      return
    }
    if (receiveSaving) return

    setReceiveSaving(true)
    setReceiveError('')
    setNotice('')
    try {
      const saved = await request('/api/inventory/receive-by-barcode', {
        method: 'POST',
        body: JSON.stringify({
          barcode: matchedProduct.barcode,
          quantity,
          purchasePrice,
          supplier: receiveForm.supplier.trim() || null,
          referenceNumber: receiveForm.referenceNumber.trim() || null,
          clientRequestId,
        }),
      })
      setNotice(
        `Added ${saved.quantityReceived} ${saved.unit} to ${saved.productName}. `
        + `Stock updated: ${saved.previousStock} → ${saved.newStock} ${saved.unit}.`,
      )
      setBarcodeInput('')
      setMatchedProduct(null)
      setUnknownBarcode('')
      setReceiveForm({ ...blankReceiveForm, supplier: receiveForm.supplier })
      setClientRequestId(createRequestId())
      await Promise.all([loadInventory(), loadHistory(), loadSuppliers()])
      window.setTimeout(() => barcodeInputRef.current?.focus(), 0)
    } catch (caught) {
      setReceiveError(caught.message)
    } finally {
      setReceiveSaving(false)
    }
  }

  const adjustStock = async (event) => {
    event.preventDefault()
    const quantity = Number(quantityChange)
    if (!Number.isInteger(quantity) || quantity === 0) {
      setError('Enter a non-zero whole number. Use a negative number to reduce stock.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await request(`/api/inventory/${selected.productId}/adjustments`, {
        method: 'POST',
        body: JSON.stringify({ quantityChange: quantity, reason }),
      })
      setNotice(`Stock updated for ${selected.productName}.`)
      setSelected(null)
      setQuantityChange('')
      setReason('')
      await loadInventory()
    } catch (caught) {
      setError(caught.message)
    } finally {
      setSaving(false)
    }
  }

  const lowCount = inventory.filter((item) => item.lowStock).length
  const parsedReceiveQty = Number(receiveForm.quantity)
  const previewNewStock = matchedProduct && Number.isInteger(parsedReceiveQty) && parsedReceiveQty > 0
    ? matchedProduct.currentStock + parsedReceiveQty
    : null

  return (
    <section className="dashboard products-page">
      <div className="page-heading product-heading">
        <div>
          <span className="eyebrow">Stock control</span>
          <h1>Inventory</h1>
          <p>Receive stock by barcode, view stock on hand, and record controlled stock adjustments.</p>
        </div>
        <div className="inventory-heading-actions">
          <span className="inventory-alert">{lowCount} low-stock items</span>
          <button type="button" className="primary-button" onClick={openAddStockModal}>
            <Plus size={18} /> Add Stock
          </button>
        </div>
      </div>

      {notice && <div className="success-message">{notice}</div>}
      {error && <div className="error-message"><AlertCircle size={17} />{error}</div>}

      <div className="catalog-toolbar">
        <label className="catalog-search">
          <Search size={18} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search product, SKU, or barcode"
          />
        </label>
        <label className="low-stock-toggle">
          <input type="checkbox" checked={lowStockOnly} onChange={(event) => setLowStockOnly(event.target.checked)} />
          Low stock only
        </label>
        <span className="catalog-count">{inventory.length} items</span>
      </div>

      <div className="catalog-table-wrap">
        <table className="catalog-table">
          <thead>
            <tr>
              <th>Product</th><th>SKU / Barcode</th><th>Category</th><th>Quantity</th>
              <th>Average cost</th><th>Stock value</th><th>Minimum</th><th>Stock status</th><th>Action</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="9" className="table-state">Loading stock...</td></tr>
            ) : inventory.length === 0 ? (
              <tr><td colSpan="9" className="table-state"><ArrowDownUp size={28} /><strong>No inventory records found</strong><span>Product stock appears here once products are added.</span></td></tr>
            ) : inventory.map((item) => (
              <tr key={item.productId}>
                <td>
                  <div className="product-name">{item.productName}</div>
                </td>
                <td>
                  <span className="sku-label">{item.sku}</span>
                  <div className="product-subtext">{item.barcode || 'No barcode'}</div>
                </td>
                <td>{item.categoryName}</td>
                <td><strong>{item.quantityOnHand} {item.unit}</strong></td>
                <td>{money.format(Number(item.averageUnitCost || 0))}</td>
                <td>{money.format(Number(item.inventoryValue || 0))}</td>
                <td>{item.minimumStock} {item.unit}</td>
                <td><span className={item.lowStock ? 'stock-badge low' : 'stock-badge'}>{item.lowStock ? 'Low stock' : 'In stock'}</span></td>
                <td>
                  <div className="row-actions inventory-row-actions">
                    {item.barcode && (
                      <button className="adjust-button" onClick={() => {
                        try { printBarcodeLabels([{ ...item, name: item.productName }]) } catch (caught) { setError(caught.message) }
                      }}><Printer size={16} /> Print</button>
                    )}
                    <button className="adjust-button" onClick={() => { setSelected(item); setError('') }}><ArrowDownUp size={16} /> Adjust</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="account-section purchase-history-section">
        <div className="form-section-heading">
          <h2><History size={19} /> Stock Receiving History</h2>
          <span className="catalog-count">{history.length} records</span>
        </div>
        <div className="catalog-table-wrap">
          <table className="catalog-table">
            <thead>
              <tr>
                <th>Date & time</th><th>Product</th><th>Barcode</th><th>Qty received</th>
                <th>Stock change</th><th>Purchase price</th><th>Supplier</th><th>Reference</th><th>User</th>
              </tr>
            </thead>
            <tbody>
              {historyLoading ? (
                <tr><td colSpan="9" className="table-state">Loading stock receiving history...</td></tr>
              ) : history.length === 0 ? (
                <tr>
                  <td colSpan="9" className="table-state">
                    <ScanBarcode size={28} />
                    <strong>No barcode stock receipts yet</strong>
                    <span>Use Add Stock to scan a product barcode and record incoming inventory.</span>
                  </td>
                </tr>
              ) : history.map((entry) => (
                <tr key={entry.id}>
                  <td>{dateTime.format(new Date(entry.createdAt))}</td>
                  <td>
                    <div className="product-name">{entry.productName}</div>
                    <div className="product-subtext">{entry.sku}{entry.brandName ? ` · ${entry.brandName}` : ''}</div>
                  </td>
                  <td><span className="sku-label">{entry.barcode || '—'}</span></td>
                  <td><span className="stock-badge">+{entry.quantityReceived} {entry.unit}</span></td>
                  <td>{entry.previousStock} → <strong>{entry.newStock} {entry.unit}</strong></td>
                  <td>{money.format(Number(entry.purchasePrice || 0))}</td>
                  <td>{entry.supplier || '—'}</td>
                  <td>{entry.referenceNumber || '—'}</td>
                  <td>{entry.performedBy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {showAddStock && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeAddStockModal()
        }}>
          <section className="catalog-modal" role="dialog" aria-modal="true" aria-labelledby="add-stock-modal-title">
            <div className="modal-heading">
              <div>
                <span className="eyebrow">Barcode stock receiving</span>
                <h2 id="add-stock-modal-title">Add Stock</h2>
              </div>
              <button className="modal-close" aria-label="Close Add Stock dialog" onClick={closeAddStockModal}><X size={20} /></button>
            </div>

            <div className="catalog-form">
              <div className="barcode-lookup-row">
                <label>Barcode
                  <input
                    ref={barcodeInputRef}
                    value={barcodeInput}
                    onChange={(event) => setBarcodeInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        lookupBarcode(barcodeInput)
                      }
                    }}
                    placeholder="Scan or enter product barcode"
                    autoComplete="off"
                  />
                </label>
                <div className="barcode-lookup-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={lookingUp || !barcodeInput.trim()}
                    onClick={() => lookupBarcode(barcodeInput)}
                  >
                    <ScanBarcode size={16} /> {lookingUp ? 'Finding...' : 'Find product'}
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setShowCameraScanner(true)}
                  >
                    <Camera size={16} /> Scan with Camera
                  </button>
                </div>
              </div>

              {receiveError && (
                <div className="error-message unknown-barcode-box">
                  <div>
                    <AlertCircle size={17} />
                    <span>{receiveError}</span>
                  </div>
                  {unknownBarcode && onCreateProductWithBarcode && (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => {
                        const code = unknownBarcode
                        closeAddStockModal()
                        onCreateProductWithBarcode(code)
                      }}
                    >
                      <Plus size={15} /> Add product with barcode {unknownBarcode}
                    </button>
                  )}
                </div>
              )}

              {matchedProduct && (
                <form className="catalog-form" onSubmit={receiveStock}>
                  <div className="matched-product-card">
                    <div>
                      <span className="eyebrow">Matched product</span>
                      <h3>{matchedProduct.name}</h3>
                    </div>
                    <div className="matched-product-grid">
                      <div><span>Brand</span><strong>{matchedProduct.brandName || 'No brand'}</strong></div>
                      <div><span>Product code</span><strong>{matchedProduct.sku}{matchedProduct.partNumber ? ` · ${matchedProduct.partNumber}` : ''}</strong></div>
                      <div><span>Barcode</span><strong>{matchedProduct.barcode}</strong></div>
                      <div>
                        <span>Current stock</span>
                        <strong>
                          {matchedProduct.currentStock} {matchedProduct.unit}
                          {previewNewStock !== null && ` → ${previewNewStock} ${matchedProduct.unit}`}
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="form-grid">
                    <label>Quantity to add
                      <input
                        ref={quantityInputRef}
                        type="number"
                        min="1"
                        step="1"
                        required
                        value={receiveForm.quantity}
                        onChange={(event) => setReceiveForm((current) => ({ ...current, quantity: event.target.value }))}
                      />
                    </label>
                    <label>Purchase price (LKR)
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        value={receiveForm.purchasePrice}
                        onChange={(event) => setReceiveForm((current) => ({ ...current, purchasePrice: event.target.value }))}
                      />
                    </label>
                  </div>

                  <div className="form-grid">
                    <label>Supplier
                      <input
                        list="inventory-suppliers"
                        maxLength="180"
                        placeholder="Supplier name (optional)"
                        value={receiveForm.supplier}
                        onChange={(event) => setReceiveForm((current) => ({ ...current, supplier: event.target.value }))}
                      />
                      <datalist id="inventory-suppliers">
                        {suppliers.map((name) => <option key={name} value={name} />)}
                      </datalist>
                    </label>
                    <label>Reference number (optional)
                      <input
                        maxLength="100"
                        placeholder="Invoice / GRN / delivery note"
                        value={receiveForm.referenceNumber}
                        onChange={(event) => setReceiveForm((current) => ({ ...current, referenceNumber: event.target.value }))}
                      />
                    </label>
                  </div>

                  <div className="modal-actions">
                    <button type="button" className="secondary-button" onClick={closeAddStockModal}>Cancel</button>
                    <button type="submit" className="primary-button" disabled={receiveSaving}>
                      {receiveSaving ? 'Saving stock...' : 'Save Stock'}
                    </button>
                  </div>
                </form>
              )}

              {!matchedProduct && (
                <div className="modal-actions">
                  <button type="button" className="secondary-button" onClick={closeAddStockModal}>Close</button>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {showCameraScanner && (
        <BarcodeCameraScanner
          onDetected={async (code) => {
            const result = await lookupBarcode(code)
            if (result.ok) {
              setShowCameraScanner(false)
            }
            return result
          }}
          onClose={() => setShowCameraScanner(false)}
        />
      )}

      {selected && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSelected(null)
        }}>
          <section className="catalog-modal category-modal" role="dialog" aria-modal="true" aria-labelledby="stock-modal-title">
            <div className="modal-heading">
              <div>
                <span className="eyebrow">Current stock: {selected.quantityOnHand} {selected.unit}</span>
                <h2 id="stock-modal-title">Adjust {selected.productName}</h2>
                <p className="product-subtext">{selected.sku}{selected.barcode ? ` · Barcode ${selected.barcode}` : ' · No barcode'}</p>
              </div>
              <button className="modal-close" aria-label="Close dialog" onClick={() => setSelected(null)}><X size={20} /></button>
            </div>
            <form className="catalog-form" onSubmit={adjustStock}>
              <label>Quantity change
                <input type="number" step="1" value={quantityChange} onChange={(event) => setQuantityChange(event.target.value)} placeholder="e.g. 5 to add, -2 to remove" required />
              </label>
              <label>Reason
                <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength="300" placeholder="Reason for stock adjustment" required />
              </label>
              {error && <div className="error-message"><AlertCircle size={17} />{error}</div>}
              <div className="modal-actions">
                <button type="button" className="secondary-button" onClick={() => setSelected(null)}>Cancel</button>
                <button type="submit" className="primary-button" disabled={saving}>{saving ? 'Saving...' : 'Record adjustment'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  )
}
