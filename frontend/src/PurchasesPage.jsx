import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, ArrowDownToLine, Plus, RotateCcw, Search, X } from 'lucide-react'

const money = new Intl.NumberFormat('en-LK', {
  style: 'currency',
  currency: 'LKR',
  maximumFractionDigits: 2,
})

const dateTime = new Intl.DateTimeFormat('en-LK', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

export default function PurchasesPage({ token }) {
  const [receipts, setReceipts] = useState([])
  const [products, setProducts] = useState([])
  const [productSearch, setProductSearch] = useState('')
  const [supplierName, setSupplierName] = useState('')
  const [supplierPhone, setSupplierPhone] = useState('')
  const [notes, setNotes] = useState('')
  const [items, setItems] = useState([])
  const [selectedReceipt, setSelectedReceipt] = useState(null)
  const [returnNotes, setReturnNotes] = useState('')
  const [returnQuantities, setReturnQuantities] = useState({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const request = useCallback(async (url, options = {}) => {
    const response = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      throw new Error(body.message || body.detail || `Request failed (${response.status})`)
    }
    return response.status === 204 ? null : response.json()
  }, [token])

  const loadReceipts = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setReceipts(await request('/api/purchases'))
    } catch (caught) {
      setError(caught.message)
    } finally {
      setLoading(false)
    }
  }, [request])

  const loadProducts = useCallback(async () => {
    try {
      const params = new URLSearchParams()
      if (productSearch.trim()) params.set('search', productSearch.trim())
      const rows = await request(`/api/products?${params}`)
      setProducts(rows.filter((product) => product.active))
    } catch (caught) {
      setError(caught.message)
    }
  }, [productSearch, request])

  useEffect(() => {
    const timeout = window.setTimeout(loadReceipts, 0)
    return () => window.clearTimeout(timeout)
  }, [loadReceipts])
  useEffect(() => {
    const timeout = window.setTimeout(loadProducts, 200)
    return () => window.clearTimeout(timeout)
  }, [loadProducts])

  const total = useMemo(() => items.reduce(
    (sum, item) => sum + Number(item.unitCost || 0) * Number(item.quantity || 0), 0,
  ), [items])

  const addProduct = (product) => {
    setItems((current) => current.some((item) => item.productId === product.id)
      ? current.map((item) => item.productId === product.id
        ? { ...item, quantity: Number(item.quantity) + 1 }
        : item)
      : [...current, {
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          quantity: 1,
          unitCost: String(product.purchasePrice),
        }])
  }

  const updateItem = (productId, key, value) => {
    setItems((current) => current.map((item) =>
      item.productId === productId ? { ...item, [key]: value } : item))
  }

  const removeItem = (productId) => setItems((current) => current.filter((item) => item.productId !== productId))

  const receiveStock = async (event) => {
    event.preventDefault()
    if (!items.length || items.some((item) => !Number.isInteger(Number(item.quantity))
      || Number(item.quantity) <= 0 || !Number.isFinite(Number(item.unitCost))
      || Number(item.unitCost) < 0)) {
      setError('Add at least one product with a positive whole quantity and valid unit cost.')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const receipt = await request('/api/purchases', {
        method: 'POST',
        body: JSON.stringify({
          supplierName,
          supplierPhone,
          notes,
          items: items.map(({ productId, quantity, unitCost }) => ({
            productId,
            quantity: Number(quantity),
            unitCost: Number(unitCost),
          })),
        }),
      })
      setSupplierName('')
      setSupplierPhone('')
      setNotes('')
      setItems([])
      setNotice(`Stock received as ${receipt.receiptNo}. Weighted-average costs were updated.`)
      await loadReceipts()
    } catch (caught) {
      setError(caught.message)
    } finally {
      setSaving(false)
    }
  }

  const openReturn = (receipt) => {
    setSelectedReceipt(receipt)
    setReturnNotes('')
    setReturnQuantities(Object.fromEntries(receipt.items.map((item) => [
      item.id, Math.max(0, item.quantity - item.returnedQuantity),
    ])))
    setError('')
  }

  const returnToSupplier = async (event) => {
    event.preventDefault()
    const returnItems = selectedReceipt.items
      .filter((item) => Number(returnQuantities[item.id] || 0) > 0)
      .map((item) => ({ receiptItemId: item.id, quantity: Number(returnQuantities[item.id]) }))
    if (!returnItems.length || returnItems.some((item) => !Number.isInteger(item.quantity))) {
      setError('Enter at least one positive whole return quantity.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const result = await request(`/api/purchases/${selectedReceipt.id}/returns`, {
        method: 'POST',
        body: JSON.stringify({ notes: returnNotes, items: returnItems }),
      })
      setSelectedReceipt(null)
      setNotice(`Supplier return ${result.returnNo} recorded. Inventory cost history was preserved.`)
      await loadReceipts()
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
          <span className="eyebrow">Perpetual inventory</span>
          <h1>Purchases</h1>
          <p>Receive stock at its actual purchase cost and return items against their original receipt.</p>
        </div>
      </div>

      {notice && <div className="success-message">{notice}</div>}
      {error && <div className="error-message"><AlertCircle size={17} />{error}</div>}

      <section className="purchase-entry-panel">
        <h2><ArrowDownToLine size={19} /> Receive purchase</h2>
        <form className="catalog-form" onSubmit={receiveStock}>
          <div className="form-grid">
            <label>Supplier name<input value={supplierName} onChange={(event) => setSupplierName(event.target.value)} required maxLength="180" /></label>
            <label>Supplier phone<input value={supplierPhone} onChange={(event) => setSupplierPhone(event.target.value)} maxLength="50" /></label>
          </div>
          <label className="catalog-search">
            <Search size={18} />
            <input value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder="Find product by name, SKU, barcode, or part number" />
          </label>
          {products.length > 0 && (
            <div className="purchase-product-options">
              {products.slice(0, 6).map((product) => (
                <button type="button" className="secondary-button" key={product.id} onClick={() => addProduct(product)}>
                  <Plus size={15} /> {product.name} · {product.sku}
                </button>
              ))}
            </div>
          )}
          {items.map((item) => (
            <div className="purchase-line" key={item.productId}>
              <strong>{item.productName} · {item.sku}</strong>
              <label>Quantity<input type="number" min="1" step="1" value={item.quantity} onChange={(event) => updateItem(item.productId, 'quantity', event.target.value)} /></label>
              <label>Unit cost (LKR)<input type="number" min="0" step="0.000001" value={item.unitCost} onChange={(event) => updateItem(item.productId, 'unitCost', event.target.value)} /></label>
              <button type="button" className="text-button" onClick={() => removeItem(item.productId)}>Remove</button>
            </div>
          ))}
          <label>Receipt notes<input value={notes} onChange={(event) => setNotes(event.target.value)} maxLength="1000" /></label>
          <div className="purchase-total">Receipt total <strong>{money.format(total)}</strong></div>
          <button type="submit" className="primary-button" disabled={saving}>{saving ? 'Saving receipt...' : 'Save receipt and update stock'}</button>
        </form>
      </section>

      <section className="account-section purchase-history-section">
        <h2>Purchase receipts</h2>
        {loading ? <div className="table-state">Loading purchase history...</div> : receipts.length === 0 ? (
          <p className="account-empty">No purchase receipts recorded yet.</p>
        ) : (
          <div className="purchase-receipt-list">
            {receipts.map((receipt) => (
              <article className="account-invoice" key={receipt.id}>
                <div className="account-invoice-heading">
                  <div>
                    <strong>{receipt.receiptNo} · {receipt.supplierName}</strong>
                    <span>{dateTime.format(new Date(receipt.createdAt))}</span>
                  </div>
                  <div className="account-invoice-actions">
                    <strong>{money.format(Number(receipt.totalAmount))}</strong>
                    {receipt.items.some((item) => item.quantity > item.returnedQuantity) && (
                      <button className="adjust-button" type="button" onClick={() => openReturn(receipt)}>
                        <RotateCcw size={14} /> Return stock
                      </button>
                    )}
                  </div>
                </div>
                <div className="account-purchased-items">
                  {receipt.items.map((item) => (
                    <span key={item.id}>
                      {item.quantity - item.returnedQuantity}/{item.quantity} remaining · {item.productName} ·
                      {' '}{money.format(Number(item.unitCost))} each
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {selectedReceipt && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSelectedReceipt(null)
        }}>
          <section className="catalog-modal" role="dialog" aria-modal="true" aria-labelledby="purchase-return-title">
            <div className="modal-heading">
              <div><span className="eyebrow">{selectedReceipt.receiptNo}</span><h2 id="purchase-return-title">Return to supplier</h2></div>
              <button className="modal-close" aria-label="Close return form" onClick={() => setSelectedReceipt(null)}><X size={20} /></button>
            </div>
            <form className="catalog-form" onSubmit={returnToSupplier}>
              {selectedReceipt.items.filter((item) => item.quantity > item.returnedQuantity).map((item) => (
                <label key={item.id}>{item.productName} · {item.quantity - item.returnedQuantity} available to return
                  <input
                    type="number"
                    min="0"
                    max={item.quantity - item.returnedQuantity}
                    step="1"
                    value={returnQuantities[item.id] || 0}
                    onChange={(event) => setReturnQuantities((current) => ({ ...current, [item.id]: event.target.value }))}
                  />
                </label>
              ))}
              <label>Return notes<input value={returnNotes} onChange={(event) => setReturnNotes(event.target.value)} maxLength="1000" /></label>
              <div className="modal-actions">
                <button type="button" className="secondary-button" onClick={() => setSelectedReceipt(null)}>Cancel</button>
                <button type="submit" className="primary-button" disabled={saving}>{saving ? 'Saving return...' : 'Record supplier return'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  )
}
