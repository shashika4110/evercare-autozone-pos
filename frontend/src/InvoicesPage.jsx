import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, Download, FileText, RotateCcw, Search, X } from 'lucide-react'
import { downloadInvoicePdf } from './invoicePdf.js'

const money = new Intl.NumberFormat('en-LK', {
  style: 'currency',
  currency: 'LKR',
  maximumFractionDigits: 2,
})

const dateTime = new Intl.DateTimeFormat('en-LK', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

export default function InvoicesPage({ token, onNewSale }) {
  const [invoices, setInvoices] = useState([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [downloadingId, setDownloadingId] = useState(null)
  const [selectedInvoice, setSelectedInvoice] = useState(null)
  const [returnQuantities, setReturnQuantities] = useState({})
  const [restockable, setRestockable] = useState({})
  const [refundMethod, setRefundMethod] = useState('CASH')
  const [returnNotes, setReturnNotes] = useState('')
  const [savingReturn, setSavingReturn] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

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
    return response.json()
  }, [token])

  const loadInvoices = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setInvoices(await request('/api/sales'))
    } catch (caught) {
      setError(caught.message)
    } finally {
      setLoading(false)
    }
  }, [request])

  useEffect(() => {
    const timeout = window.setTimeout(loadInvoices, 0)
    return () => window.clearTimeout(timeout)
  }, [loadInvoices])

  const filteredInvoices = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return invoices
    return invoices.filter((invoice) =>
      invoice.invoiceNo.toLowerCase().includes(query)
      || invoice.customerName.toLowerCase().includes(query),
    )
  }, [invoices, search])

  const download = async (invoice) => {
    setDownloadingId(invoice.id)
    setError('')
    try {
      const details = await request(`/api/sales/${invoice.id}`)
      downloadInvoicePdf(details)
    } catch (caught) {
      setError(caught.message)
    } finally {
      setDownloadingId(null)
    }
  }

  const openReturn = async (invoice) => {
    setError('')
    try {
      const details = await request(`/api/sales/${invoice.id}`)
      setSelectedInvoice(details)
      setReturnQuantities(Object.fromEntries(details.items.map((item) => [item.saleItemId, 0])))
      setRestockable(Object.fromEntries(details.items.map((item) => [item.saleItemId, true])))
      setRefundMethod(details.customerId === null ? 'CASH' : 'ACCOUNT_CREDIT')
      setReturnNotes('')
    } catch (caught) {
      setError(caught.message)
    }
  }

  const recordReturn = async (event) => {
    event.preventDefault()
    const items = selectedInvoice.items
      .filter((item) => Number(returnQuantities[item.saleItemId] || 0) > 0)
      .map((item) => ({
        saleItemId: item.saleItemId,
        quantity: Number(returnQuantities[item.saleItemId]),
        restockable: restockable[item.saleItemId],
      }))
    if (!items.length || items.some((item) => !Number.isInteger(item.quantity))) {
      setError('Enter at least one positive whole return quantity.')
      return
    }
    setSavingReturn(true)
    setError('')
    setNotice('')
    try {
      const result = await request(`/api/sales/${selectedInvoice.id}/returns`, {
        method: 'POST',
        body: JSON.stringify({ refundMethod, notes: returnNotes, items }),
      })
      setSelectedInvoice(null)
      setNotice(
        `Return ${result.returnNo} saved. Cash refund: ${money.format(Number(result.cashRefundAmount))}; `
        + `account credit: ${money.format(Number(result.accountCreditAmount))}.`,
      )
      await loadInvoices()
    } catch (caught) {
      setError(caught.message)
    } finally {
      setSavingReturn(false)
    }
  }

  return (
    <section className="dashboard invoice-page">
      <div className="page-heading product-heading">
        <div>
          <span className="eyebrow">Saved sales</span>
          <h1>Invoices</h1>
          <p>Find completed sales and download any saved invoice as a PDF.</p>
        </div>
        <button className="primary-button" type="button" onClick={onNewSale}>New sale</button>
      </div>

      {error && <div className="error-message"><AlertCircle size={17} />{error}</div>}
      {notice && <div className="success-message">{notice}</div>}

      <div className="catalog-toolbar">
        <label className="catalog-search">
          <Search size={18} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search invoice number or customer"
          />
        </label>
        <span className="catalog-count">{filteredInvoices.length} invoices</span>
      </div>

      <div className="catalog-table-wrap">
        <table className="catalog-table invoice-table">
          <thead>
            <tr>
              <th>Invoice</th><th>Date</th><th>Customer</th><th>Type</th>
              <th>Total</th><th>Paid</th><th>Balance</th><th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>              <td colSpan="8" className="table-state">Loading invoices...</td></tr>
            ) : filteredInvoices.length === 0 ? (
              <tr>
                <td colSpan="8" className="table-state">
                  <FileText size={28} />
                  <strong>{search ? 'No matching invoices' : 'No invoices yet'}</strong>
                  <span>Completed sales are saved here automatically.</span>
                </td>
              </tr>
            ) : filteredInvoices.map((invoice) => (
              <tr key={invoice.id}>
                <td><span className="sku-label">{invoice.invoiceNo}</span></td>
                <td>{dateTime.format(new Date(invoice.createdAt))}</td>
                <td>{invoice.customerName}</td>
                <td>{invoice.saleType === 'WHOLESALE' ? 'Wholesale' : 'Retail'}</td>
                <td><strong>{money.format(Number(invoice.totalAmount))}</strong></td>
                <td>{money.format(Number(invoice.paidAmount))}</td>
                <td>{money.format(Number(invoice.outstandingAmount))}</td>
                <td>
                  <div className="account-invoice-actions">
                    <button className="adjust-button invoice-download" type="button" disabled={downloadingId !== null} onClick={() => download(invoice)}>
                      <Download size={15} />{downloadingId === invoice.id ? 'Preparing...' : 'PDF'}
                    </button>
                    <button className="adjust-button" type="button" onClick={() => openReturn(invoice)}>
                      <RotateCcw size={14} /> Return
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selectedInvoice && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSelectedInvoice(null)
        }}>
          <section className="catalog-modal" role="dialog" aria-modal="true" aria-labelledby="sales-return-title">
            <div className="modal-heading">
              <div><span className="eyebrow">{selectedInvoice.invoiceNo}</span><h2 id="sales-return-title">Return sale items</h2></div>
              <button className="modal-close" aria-label="Close return form" onClick={() => setSelectedInvoice(null)}><X size={20} /></button>
            </div>
            <form className="catalog-form" onSubmit={recordReturn}>
              {selectedInvoice.items.filter((item) => item.quantity > item.returnedQuantity).map((item) => {
                const remaining = item.quantity - item.returnedQuantity
                return (
                  <div className="sales-return-item" key={item.saleItemId}>
                    <label>{item.productName} · {remaining} remaining
                      <input type="number" min="0" max={remaining} step="1" value={returnQuantities[item.saleItemId] || 0} onChange={(event) => setReturnQuantities((current) => ({ ...current, [item.saleItemId]: event.target.value }))} />
                    </label>
                    <label className="return-restock-toggle">
                      <input type="checkbox" checked={restockable[item.saleItemId]} onChange={(event) => setRestockable((current) => ({ ...current, [item.saleItemId]: event.target.checked }))} />
                      Resalable; add back to stock
                    </label>
                  </div>
                )
              })}
              <label>Refund method<select value={refundMethod} onChange={(event) => setRefundMethod(event.target.value)}>
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
                <option value="BANK_TRANSFER">Bank transfer</option>
                {selectedInvoice.customerId !== null && <option value="ACCOUNT_CREDIT">Customer account credit</option>}
              </select></label>
              <label>Return notes<input maxLength="1000" value={returnNotes} onChange={(event) => setReturnNotes(event.target.value)} /></label>
              <p className="payment-scope-note">Returned amounts reduce the invoice balance first. Any excess is refunded by the selected method or kept as customer account credit.</p>
              {error && <div className="error-message"><AlertCircle size={17} />{error}</div>}
              <div className="modal-actions">
                <button type="button" className="secondary-button" onClick={() => setSelectedInvoice(null)}>Cancel</button>
                <button type="submit" className="primary-button" disabled={savingReturn}>{savingReturn ? 'Saving return...' : 'Record return'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  )
}
