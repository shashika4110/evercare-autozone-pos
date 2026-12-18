import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, CreditCard, Download, FileText, X } from 'lucide-react'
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

const localDateValue = (date) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const csvCell = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`

const AGING_LABELS = {
  NORMAL: 'Normal (0–29d)',
  WARNING: 'Warning (30–59d)',
  OVERDUE: 'Overdue (60+d)',
}

export default function CustomerAccountModal({ token, customerId, onClose, onPaymentRecorded }) {
  const [account, setAccount] = useState(null)
  const [aging, setAging] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [paymentInvoiceId, setPaymentInvoiceId] = useState(null)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('CASH')
  const [notes, setNotes] = useState('')
  const [statementFrom, setStatementFrom] = useState(() => {
    const now = new Date()
    return localDateValue(new Date(now.getFullYear(), now.getMonth(), 1))
  })
  const [statementTo, setStatementTo] = useState(() => localDateValue(new Date()))
  const [adjustmentOpen, setAdjustmentOpen] = useState(false)
  const [adjustmentDirection, setAdjustmentDirection] = useState('DEBIT')
  const [adjustmentAmount, setAdjustmentAmount] = useState('')
  const [adjustmentDescription, setAdjustmentDescription] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [exportingStatement, setExportingStatement] = useState(false)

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

  const loadAccount = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [accountData, agingResponse] = await Promise.all([
        request(`/api/customers/${customerId}/account`),
        fetch(`/api/credit-aging/customers/${customerId}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ])
      setAccount(accountData)
      if (agingResponse.ok && agingResponse.status !== 204) {
        setAging(await agingResponse.json())
      } else {
        setAging(null)
      }
    } catch (caught) {
      setError(caught.message)
    } finally {
      setLoading(false)
    }
  }, [customerId, request, token])

  useEffect(() => {
    const timeout = window.setTimeout(loadAccount, 0)
    return () => window.clearTimeout(timeout)
  }, [loadAccount])

  const openPayment = (invoice) => {
    setPaymentInvoiceId(invoice.id)
    setAmount(String(invoice.outstandingAmount))
    setMethod('CASH')
    setNotes('')
    setError('')
    setNotice('')
  }

  const recordPayment = async (event) => {
    event.preventDefault()
    const invoice = account?.invoices.find((item) => item.id === paymentInvoiceId)
    const paymentAmount = Number(amount)
    if (!invoice || !Number.isFinite(paymentAmount) || paymentAmount <= 0
      || paymentAmount > Number(invoice.outstandingAmount)) {
      setError('Enter an amount greater than zero and no more than this invoice balance.')
      return
    }

    setSaving(true)
    setError('')
    setNotice('')
    try {
      const result = await request(`/api/customers/${customerId}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          saleId: invoice.id,
          amount: paymentAmount,
          method,
          notes,
        }),
      })
      setPaymentInvoiceId(null)
      setNotice(`Payment recorded. Invoice balance: ${money.format(Number(result.invoiceOutstanding))}.`)
      onPaymentRecorded?.(result)
      await loadAccount()
    } catch (caught) {
      setError(caught.message)
    } finally {
      setSaving(false)
    }
  }

  const downloadStatement = async () => {
    setExportingStatement(true)
    setError('')
    try {
      const statement = await request(
        `/api/customers/${customerId}/statement?from=${encodeURIComponent(statementFrom)}&to=${encodeURIComponent(statementTo)}`,
      )
      const rows = [
        ['Customer', statement.customerName],
        ['Customer ID', statement.customerId],
        ['Period', `${statement.fromDate} to ${statement.toDate}`],
        ['Opening balance', statement.openingBalance],
        [],
        ['Date', 'Type', 'Reference', 'Description', 'Debit (LKR)', 'Credit (LKR)', 'Balance (LKR)'],
        ...statement.transactions.map((entry) => [
          dateTime.format(new Date(entry.createdAt)),
          entry.transactionType,
          `${entry.referenceType} #${entry.referenceId}`,
          entry.description,
          entry.debitAmount,
          entry.creditAmount,
          entry.balanceAfter,
        ]),
        ['Closing balance', statement.closingBalance],
      ]
      const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n')
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `customer-${customerId}-statement-${statementFrom}-${statementTo}.csv`
      link.click()
      URL.revokeObjectURL(url)
    } catch (caught) {
      setError(caught.message)
    } finally {
      setExportingStatement(false)
    }
  }

  const recordAdjustment = async (event) => {
    event.preventDefault()
    const numericAmount = Number(adjustmentAmount)
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || !adjustmentDescription.trim()) {
      setError('Enter an adjustment amount and reason.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await request(`/api/customers/${customerId}/ledger/adjustments`, {
        method: 'POST',
        body: JSON.stringify({
          direction: adjustmentDirection,
          amount: numericAmount,
          description: adjustmentDescription.trim(),
        }),
      })
      setAdjustmentOpen(false)
      setAdjustmentAmount('')
      setAdjustmentDescription('')
      setNotice('Adjustment added to the permanent customer ledger.')
      onPaymentRecorded?.()
      await loadAccount()
    } catch (caught) {
      setError(caught.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-backdrop account-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="catalog-modal customer-account-modal" role="dialog" aria-modal="true" aria-labelledby="account-title">
        <div className="modal-heading">
          <div>
            <span className="eyebrow">Permanent customer account · ID #{customerId}</span>
            <h2 id="account-title">{account?.customer.name || 'Customer account'}</h2>
          </div>
          <button className="modal-close" aria-label="Close customer account" onClick={onClose}><X size={20} /></button>
        </div>

        {error && <div className="error-message"><AlertCircle size={17} />{error}</div>}
        {notice && <div className="success-message">{notice}</div>}

        {loading ? <div className="table-state">Loading account history...</div> : account && (
          <>
            <div className="account-contact">
              <span><strong>Phone</strong>{account.customer.phone || 'Not provided'}</span>
              <span><strong>Email</strong>{account.customer.email || 'Not provided'}</span>
              <span><strong>Address</strong>{account.customer.address || 'Not provided'}</span>
              <span><strong>Account type</strong>{account.customer.customerType}</span>
              <span><strong>Credit limit</strong>{money.format(Number(account.customer.creditLimit))}</span>
            </div>

            <div className="account-summary">
              <article><span>Opening balance</span><strong>{money.format(Number(account.openingBalance))}</strong></article>
              <article><span>Total purchases</span><strong>{money.format(Number(account.totalPurchases))}</strong></article>
              <article><span>Total credit sales</span><strong>{money.format(Number(account.totalCreditSales))}</strong></article>
              <article><span>Total paid</span><strong>{money.format(Number(account.totalPaid))}</strong></article>
              <article className={Number(account.outstandingBalance) > 0 ? 'due' : ''}>
                <span>Current outstanding</span>
                <strong>{money.format(Number(account.outstandingBalance))}</strong>
              </article>
              {aging && (
                <article className={aging.agingCategory === 'OVERDUE' ? 'due' : ''}>
                  <span>Credit aging ({aging.overdueDays}d)</span>
                  <strong>{AGING_LABELS[aging.agingCategory] || aging.agingCategory}</strong>
                </article>
              )}
            </div>

            <section className="account-section account-ledger-actions">
              <div className="form-section-heading">
                <h3>Account statement and adjustments</h3>
                <button type="button" className="adjust-button" onClick={() => setAdjustmentOpen((open) => !open)}>
                  {adjustmentOpen ? 'Cancel adjustment' : 'Record adjustment'}
                </button>
              </div>
              <div className="statement-download-form">
                <label>From<input type="date" value={statementFrom} onChange={(event) => setStatementFrom(event.target.value)} /></label>
                <label>To<input type="date" value={statementTo} onChange={(event) => setStatementTo(event.target.value)} /></label>
                <button type="button" className="secondary-button" disabled={exportingStatement} onClick={downloadStatement}>
                  {exportingStatement ? 'Preparing...' : 'Download statement CSV'}
                </button>
              </div>
              {adjustmentOpen && (
                <form className="account-adjustment-form" onSubmit={recordAdjustment}>
                  <label>Direction<select value={adjustmentDirection} onChange={(event) => setAdjustmentDirection(event.target.value)}>
                    <option value="DEBIT">Debit - increase amount due</option>
                    <option value="CREDIT">Credit - reduce amount due</option>
                  </select></label>
                  <label>Amount (LKR)<input type="number" min="0.01" step="0.01" required value={adjustmentAmount} onChange={(event) => setAdjustmentAmount(event.target.value)} /></label>
                  <label>Reason<input maxLength="300" required value={adjustmentDescription} onChange={(event) => setAdjustmentDescription(event.target.value)} /></label>
                  <button type="submit" className="primary-button" disabled={saving}>{saving ? 'Saving...' : 'Add ledger adjustment'}</button>
                </form>
              )}
            </section>

            <section className="account-section">
              <h3><FileText size={17} /> Previous invoices and purchases</h3>
              {account.invoices.length === 0 ? <p className="account-empty">No purchases on this account yet.</p> : (
                <div className="account-invoice-list">
                  {account.invoices.map((invoice) => {
                    const invoiceAging = aging?.unpaidInvoices?.find((item) => item.saleId === invoice.id)
                    return (
                    <article className="account-invoice" key={invoice.id}>
                      <div className="account-invoice-heading">
                        <div>
                          <strong>{invoice.invoiceNo}</strong>
                          <span>Original credit date: {dateTime.format(new Date(invoice.createdAt))}</span>
                          {invoiceAging ? (
                            <span className={`aging-badge ${invoiceAging.agingCategory.toLowerCase()}`}>
                              {invoiceAging.daysOverdue} days · {AGING_LABELS[invoiceAging.agingCategory]}
                            </span>
                          ) : Number(invoice.outstandingAmount) === 0 ? (
                            <span className="aging-badge paid">Fully paid</span>
                          ) : null}
                        </div>
                        <div className="account-invoice-actions">
                          <button className="adjust-button" type="button" onClick={async () => {
                            try {
                              await downloadInvoicePdf(invoice)
                            } catch (caught) {
                              setError(caught.message)
                            }
                          }}><Download size={14} /> PDF</button>
                          {Number(invoice.outstandingAmount) > 0 && (
                            <button className="adjust-button" type="button" onClick={() => openPayment(invoice)}>
                              <CreditCard size={14} /> Receive payment
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="account-invoice-totals">
                        <span>Original amount {money.format(Number(invoice.totalAmount))}</span>
                        <span>Paid {money.format(Number(invoice.paidAmount))}</span>
                        <strong>Remaining unpaid {money.format(Number(invoice.outstandingAmount))}</strong>
                      </div>
                      <div className="account-purchased-items">
                        {invoice.items.map((item) => (
                          <span key={`${invoice.id}-${item.productId}`}>
                            {item.quantity - item.returnedQuantity} of {item.quantity} × {item.productName}
                            {item.returnedQuantity > 0 && ` · ${item.returnedQuantity} returned`}
                            {' · '}{money.format(Number(item.lineTotal))}
                          </span>
                        ))}
                      </div>
                      {paymentInvoiceId === invoice.id && (
                        <form className="account-payment-form" onSubmit={recordPayment}>
                          <label>Amount received (LKR)
                            <input
                              type="number"
                              min="0.01"
                              max={invoice.outstandingAmount}
                              step="0.01"
                              required
                              value={amount}
                              onChange={(event) => setAmount(event.target.value)}
                            />
                          </label>
                          <label>Method
                            <select value={method} onChange={(event) => setMethod(event.target.value)}>
                              <option value="CASH">Cash</option>
                              <option value="CARD">Card</option>
                              <option value="BANK_TRANSFER">Bank transfer</option>
                            </select>
                          </label>
                          <label>Notes
                            <input value={notes} maxLength="300" onChange={(event) => setNotes(event.target.value)} />
                          </label>
                          <div className="modal-actions">
                            <button type="button" className="secondary-button" onClick={() => setPaymentInvoiceId(null)}>Cancel</button>
                            <button type="submit" className="primary-button" disabled={saving}>
                              {saving ? 'Saving payment...' : 'Record payment'}
                            </button>
                          </div>
                        </form>
                      )}
                    </article>
                    )
                  })}
                </div>
              )}
            </section>

            <section className="account-section">
              <h3><CreditCard size={17} /> Payment history</h3>
              {account.payments.length === 0 ? <p className="account-empty">No payments recorded.</p> : (
                <div className="account-history-list">
                  {account.payments.map((payment) => (
                    <div className="account-history-row" key={payment.id}>
                      <span>{dateTime.format(new Date(payment.createdAt))}</span>
                      <span>{payment.invoiceNo || 'Account payment'} · {payment.method}</span>
                      <strong>{money.format(Number(payment.amount))}</strong>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="account-section">
              <h3>Credit transaction history</h3>
              {account.creditHistory.length === 0 ? <p className="account-empty">No credit transactions recorded.</p> : (
                <div className="account-history-list">
                  {account.creditHistory.map((entry) => (
                    <div className="account-history-row" key={entry.id}>
                      <span>{dateTime.format(new Date(entry.createdAt))}</span>
                      <span>{entry.description}</span>
                      <span>Debit {money.format(Number(entry.debitAmount))} · Credit {money.format(Number(entry.creditAmount))}</span>
                      <strong>Balance {money.format(Number(entry.balanceAfter))}</strong>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </section>
    </div>
  )
}
