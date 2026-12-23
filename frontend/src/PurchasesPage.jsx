
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, ArrowDownToLine, Plus, RotateCcw, Search, X, CreditCard } from 'lucide-react'

const money = new Intl.NumberFormat('en-LK', {
  style: 'currency',
  currency: 'LKR',
  maximumFractionDigits: 2,
})

const dateTime = new Intl.DateTimeFormat('en-LK', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

const paymentMethods = [
  { value: 'CASH', label: 'Cash' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
]

const getPaymentStatus = (receipt) => {
  const paid = Number(receipt.paidAmount || 0)
  const total = Number(receipt.totalAmount || 0)

  if (paid >= total && total > 0) return 'Paid'
  if (paid > 0) return 'Partially Paid'
  return 'Unpaid'
}

export default function PurchasesPage({ token }) {
  const [receipts, setReceipts] = useState([])
  const [products, setProducts] = useState([])
  const [productSearch, setProductSearch] = useState('')
  const [supplierName, setSupplierName] = useState('')
  const [supplierPhone, setSupplierPhone] = useState('')
  const [notes, setNotes] = useState('')
  const [items, setItems] = useState([])

  const [initialPaymentAmount, setInitialPaymentAmount] = useState('0')
  const [initialPaymentMethod, setInitialPaymentMethod] = useState('CASH')
  const [initialPaymentNotes, setInitialPaymentNotes] = useState('')

  const [selectedReceipt, setSelectedReceipt] = useState(null)
  const [selectedPaymentReceipt, setSelectedPaymentReceipt] = useState(null)
  const [paymentAmount, setPaymentAmount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('CASH')
  const [paymentNotes, setPaymentNotes] = useState('')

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
    (sum, item) => sum + Number(item.unitCost || 0) * Number(item.quantity || 0),
    0,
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

  const removeItem = (productId) => {
    setItems((current) => current.filter((item) => item.productId !== productId))
  }

  const receiveStock = async (event) => {
    event.preventDefault()

    const initialAmount = Number(initialPaymentAmount || 0)

    if (!items.length || items.some((item) =>
      !Number.isInteger(Number(item.quantity))
      || Number(item.quantity) <= 0
      || !Number.isFinite(Number(item.unitCost))
      || Number(item.unitCost) < 0
    )) {
      setError('Add at least one product with a positive whole quantity and valid unit cost.')
      return
    }

    if (!Number.isFinite(initialAmount) || initialAmount < 0 || initialAmount > total) {
      setError('Initial payment must be between zero and the receipt total.')
      return
    }

    if (initialAmount > 0 && !initialPaymentMethod) {
      setError('Select a payment method for the initial payment.')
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
          initialPaymentAmount: initialAmount,
          initialPaymentMethod: initialAmount > 0 ? initialPaymentMethod : null,
          initialPaymentNotes,
        }),
      })

      setSupplierName('')
      setSupplierPhone('')
      setNotes('')
      setItems([])
      setInitialPaymentAmount('0')
      setInitialPaymentMethod('CASH')
      setInitialPaymentNotes('')

      setNotice(`Stock received as ${receipt.receiptNo}. Payment details were recorded.`)
      await loadReceipts()
    } catch (caught) {
      setError(caught.message)
    } finally {
      setSaving(false)
    }
  }

  const openPayment = (receipt) => {
    setSelectedPaymentReceipt(receipt)
    setPaymentAmount('')
    setPaymentMethod('CASH')
    setPaymentNotes('')
    setError('')
  }

  const addPayment = async (event) => {
    event.preventDefault()

    if (!selectedPaymentReceipt) return

    const amount = Number(paymentAmount)
    const outstanding = Number(selectedPaymentReceipt.outstandingAmount || 0)

    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter a valid payment amount greater than zero.')
      return
    }

    if (amount > outstanding) {
      setError('Payment cannot exceed the outstanding balance.')
      return
    }

    setSaving(true)
    setError('')

    try {
      const result = await request(
        `/api/purchases/${selectedPaymentReceipt.id}/payments`,
        {
          method: 'POST',
          body: JSON.stringify({
            amount,
            paymentMethod,
            notes: paymentNotes,
          }),
        },
      )

      setSelectedPaymentReceipt(null)
      setNotice(`Payment of ${money.format(amount)} recorded for ${result.receiptNo}.`)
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
      item.id,
      Math.max(0, item.quantity - item.returnedQuantity),
    ])))
    setError('')
  }

  const returnToSupplier = async (event) => {
    event.preventDefault()

    const returnItems = selectedReceipt.items
      .filter((item) => Number(returnQuantities[item.id] || 0) > 0)
      .map((item) => ({
        receiptItemId: item.id,
        quantity: Number(returnQuantities[item.id]),
      }))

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
          <p>Receive stock at its actual purchase cost and manage supplier payments and returns.</p>
        </div>
      </div>

      {notice && <div className="success-message">{notice}</div>}
      {error && <div className="error-message"><AlertCircle size={17} />{error}</div>}

      <section className="purchase-entry-panel">
        <h2><ArrowDownToLine size={19} /> Receive purchase</h2>

        <form className="catalog-form" onSubmit={receiveStock}>
          <div className="form-grid">
            <label>
              Supplier name
              <input
                value={supplierName}
                onChange={(event) => setSupplierName(event.target.value)}
                required
                maxLength="180"
              />
            </label>

            <label>
              Supplier phone
              <input
                value={supplierPhone}
                onChange={(event) => setSupplierPhone(event.target.value)}
                maxLength="50"
              />
            </label>
          </div>

          <label className="catalog-search">
            <Search size={18} />
            <input
              value={productSearch}
              onChange={(event) => setProductSearch(event.target.value)}
              placeholder="Find product by name, SKU, barcode, or part number"
            />
          </label>

          {products.length > 0 && (
            <div className="purchase-product-options">
              {products.slice(0, 6).map((product) => (
                <button
                  type="button"
                  className="secondary-button"
                  key={product.id}
                  onClick={() => addProduct(product)}
                >
                  <Plus size={15} /> {product.name} · {product.sku}
                </button>
              ))}
            </div>
          )}

          {items.map((item) => (
            <div className="purchase-line" key={item.productId}>
              <strong>{item.productName} · {item.sku}</strong>

              <label>
                Quantity
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={item.quantity}
                  onChange={(event) => updateItem(item.productId, 'quantity', event.target.value)}
                />
              </label>

              <label>
                Unit cost (LKR)
                <input
                  type="number"
                  min="0"
                  step="0.000001"
                  value={item.unitCost}
                  onChange={(event) => updateItem(item.productId, 'unitCost', event.target.value)}
                />
              </label>

              <button
                type="button"
                className="text-button"
                onClick={() => removeItem(item.productId)}
              >
                Remove
              </button>
            </div>
          ))}

          <label>
            Receipt notes
            <input
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength="1000"
            />
          </label>

          <div className="purchase-total">
            Receipt total <strong>{money.format(total)}</strong>
          </div>

          <div className="form-grid">
            <label>
              Initial payment (LKR)
              <input
                type="number"
                min="0"
                max={total}
                step="0.01"
                value={initialPaymentAmount}
                onChange={(event) => setInitialPaymentAmount(event.target.value)}
              />
            </label>

            <label>
              Payment method
              <select
                value={initialPaymentMethod}
                onChange={(event) => setInitialPaymentMethod(event.target.value)}
                disabled={Number(initialPaymentAmount || 0) <= 0}
              >
                {paymentMethods.map((method) => (
                  <option key={method.value} value={method.value}>{method.label}</option>
                ))}
              </select>
            </label>
          </div>

          <label>
            Initial payment notes
            <input
              value={initialPaymentNotes}
              onChange={(event) => setInitialPaymentNotes(event.target.value)}
              maxLength="500"
              placeholder="Optional payment reference or note"
            />
          </label>

          <button type="submit" className="primary-button" disabled={saving}>
            {saving ? 'Saving receipt...' : 'Save receipt and update stock'}
          </button>
        </form>
      </section>

      <section className="account-section purchase-history-section">
        <h2>Purchase receipts</h2>

        {loading ? (
          <div className="table-state">Loading purchase history...</div>
        ) : receipts.length === 0 ? (
          <p className="account-empty">No purchase receipts recorded yet.</p>
        ) : (
          <div className="purchase-receipt-list">
            {receipts.map((receipt) => {
              const paid = Number(receipt.paidAmount || 0)
              const outstanding = Number(
                receipt.outstandingAmount ?? (Number(receipt.totalAmount) - paid),
              )
              const status = getPaymentStatus(receipt)

              return (
                <article className="account-invoice" key={receipt.id}>
                  <div className="account-invoice-heading">
                    <div>
                      <strong>{receipt.receiptNo} · {receipt.supplierName}</strong>
                      <span>{dateTime.format(new Date(receipt.createdAt))}</span>
                    </div>

                    <div className="account-invoice-actions">
                      <strong>{money.format(Number(receipt.totalAmount))}</strong>

                      {receipt.items.some((item) => item.quantity > item.returnedQuantity) && (
                        <button
                          className="adjust-button"
                          type="button"
                          onClick={() => openReturn(receipt)}
                        >
                          <RotateCcw size={14} /> Return stock
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="account-purchased-items">
                    {receipt.items.map((item) => (
                      <span key={item.id}>
                        {item.quantity - item.returnedQuantity}/{item.quantity} remaining · {item.productName} ·{' '}
                        {money.format(Number(item.unitCost))} each
                      </span>
                    ))}
                  </div>

                  <div className="purchase-payment-summary">
                    <div>
                      <span>Paid</span>
                      <strong>{money.format(paid)}</strong>
                    </div>

                    <div>
                      <span>Outstanding</span>
                      <strong>{money.format(outstanding)}</strong>
                    </div>

                    <div>
                      <span>Status</span>
                      <strong className={`purchase-payment-status ${status.toLowerCase().replace(' ', '-')}`}>
                        {status}
                      </strong>
                    </div>

                    {outstanding > 0 && (
                      <button
                        className="adjust-button"
                        type="button"
                        onClick={() => openPayment(receipt)}
                      >
                        <CreditCard size={14} /> Add payment
                      </button>
                    )}
                  </div>

                  {receipt.payments?.length > 0 && (
                    <details className="purchase-payment-history">
                      <summary>Payment history ({receipt.payments.length})</summary>

                      <div className="purchase-payment-list">
                        {receipt.payments.map((payment) => (
                          <div key={payment.id} className="purchase-payment-row">
                            <strong>{money.format(Number(payment.amount))}</strong>
                            <span>{payment.paymentMethod.replace('_', ' ')}</span>
                            <span>{dateTime.format(new Date(payment.paidAt))}</span>
                            {payment.notes && <span>{payment.notes}</span>}
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </section>

      {selectedPaymentReceipt && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedPaymentReceipt(null)
          }}
        >
          <section className="catalog-modal" role="dialog" aria-modal="true" aria-labelledby="purchase-payment-title">
            <div className="modal-heading">
              <div>
                <span className="eyebrow">{selectedPaymentReceipt.receiptNo}</span>
                <h2 id="purchase-payment-title">Add supplier payment</h2>
              </div>

              <button
                className="modal-close"
                type="button"
                aria-label="Close payment form"
                onClick={() => setSelectedPaymentReceipt(null)}
              >
                <X size={20} />
              </button>
            </div>

            <form className="catalog-form" onSubmit={addPayment}>
              <div className="purchase-payment-modal-balance">
                <span>Outstanding balance</span>
                <strong>{money.format(Number(selectedPaymentReceipt.outstandingAmount || 0))}</strong>
              </div>

              <label>
                Payment amount (LKR)
                <input
                  type="number"
                  min="0.01"
                  max={Number(selectedPaymentReceipt.outstandingAmount || 0)}
                  step="0.01"
                  value={paymentAmount}
                  onChange={(event) => setPaymentAmount(event.target.value)}
                  required
                />
              </label>

              <label>
                Payment method
                <select
                  value={paymentMethod}
                  onChange={(event) => setPaymentMethod(event.target.value)}
                  required
                >
                  {paymentMethods.map((method) => (
                    <option key={method.value} value={method.value}>{method.label}</option>
                  ))}
                </select>
              </label>

              <label>
                Payment notes
                <input
                  value={paymentNotes}
                  onChange={(event) => setPaymentNotes(event.target.value)}
                  maxLength="500"
                  placeholder="Optional reference or note"
                />
              </label>

              <div className="modal-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setSelectedPaymentReceipt(null)}
                >
                  Cancel
                </button>

                <button type="submit" className="primary-button" disabled={saving}>
                  {saving ? 'Saving payment...' : 'Record payment'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {selectedReceipt && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedReceipt(null)
          }}
        >
          <section className="catalog-modal" role="dialog" aria-modal="true" aria-labelledby="purchase-return-title">
            <div className="modal-heading">
              <div>
                <span className="eyebrow">{selectedReceipt.receiptNo}</span>
                <h2 id="purchase-return-title">Return to supplier</h2>
              </div>

              <button
                className="modal-close"
                type="button"
                aria-label="Close return form"
                onClick={() => setSelectedReceipt(null)}
              >
                <X size={20} />
              </button>
            </div>

            <form className="catalog-form" onSubmit={returnToSupplier}>
              {selectedReceipt.items
                .filter((item) => item.quantity > item.returnedQuantity)
                .map((item) => (
                  <label key={item.id}>
                    {item.productName} · {item.quantity - item.returnedQuantity} available to return
                    <input
                      type="number"
                      min="0"
                      max={item.quantity - item.returnedQuantity}
                      step="1"
                      value={returnQuantities[item.id] || 0}
                      onChange={(event) => setReturnQuantities((current) => ({
                        ...current,
                        [item.id]: event.target.value,
                      }))}
                    />
                  </label>
                ))}

              <label>
                Return notes
                <input
                  value={returnNotes}
                  onChange={(event) => setReturnNotes(event.target.value)}
                  maxLength="1000"
                />
              </label>

              <div className="modal-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setSelectedReceipt(null)}
                >
                  Cancel
                </button>

                <button type="submit" className="primary-button" disabled={saving}>
                  {saving ? 'Saving return...' : 'Record supplier return'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  )
}
