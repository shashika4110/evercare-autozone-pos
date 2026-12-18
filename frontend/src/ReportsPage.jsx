import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, Search, UsersRound } from 'lucide-react'

const money = new Intl.NumberFormat('en-LK', {
  style: 'currency',
  currency: 'LKR',
  maximumFractionDigits: 2,
})

export default function ReportsPage({ token, onViewCustomer }) {
  const [report, setReport] = useState(null)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadReport = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await fetch('/api/reports/customer-balances', {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(body.message || body.detail || `Request failed (${response.status})`)
      }
      setReport(await response.json())
    } catch (caught) {
      setError(caught.message)
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    const timeout = window.setTimeout(loadReport, 0)
    return () => window.clearTimeout(timeout)
  }, [loadReport])

  const customers = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query || !report) return report?.customers || []
    return report.customers.filter((customer) =>
      customer.name.toLowerCase().includes(query)
      || (customer.phone || '').toLowerCase().includes(query)
      || String(customer.customerId).includes(query.replace(/^#/, '')),
    )
  }, [report, search])

  return (
    <section className="dashboard report-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">Owner reports</span>
          <h1>Customer balances</h1>
          <p>Account credit, payments received, and current balances by customer.</p>
        </div>
      </div>
      {error && <div className="error-message"><AlertCircle size={17} />{error}</div>}
      {report && (
        <div className="metric-grid report-metrics">
          <article><span>Total credit sales</span><strong>{money.format(Number(report.totalCreditSales))}</strong></article>
          <article><span>Payments received</span><strong>{money.format(Number(report.totalPaymentsReceived))}</strong></article>
          <article><span>Current outstanding</span><strong>{money.format(Number(report.currentOutstandingBalance))}</strong></article>
        </div>
      )}
      <div className="catalog-toolbar">
        <label className="catalog-search">
          <Search size={18} />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, phone, or customer ID" />
        </label>
        <span className="catalog-count">{customers.length} customers</span>
      </div>
      <div className="catalog-table-wrap">
        <table className="catalog-table report-table">
          <thead>
            <tr><th>Customer</th><th>Phone</th><th>Total purchases</th><th>Credit sales</th><th>Paid</th><th>Outstanding</th><th>Account</th></tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="7" className="table-state">Loading customer balances...</td></tr>
            ) : customers.length === 0 ? (
              <tr><td colSpan="7" className="table-state"><UsersRound size={28} /><strong>No customer accounts found</strong></td></tr>
            ) : customers.map((customer) => (
              <tr key={customer.customerId}>
                <td><div className="product-name">{customer.name}</div><div className="product-subtext">ID #{customer.customerId}</div></td>
                <td>{customer.phone || '—'}</td>
                <td>{money.format(Number(customer.totalPurchases))}</td>
                <td>{money.format(Number(customer.totalCreditSales))}</td>
                <td>{money.format(Number(customer.totalPaid))}</td>
                <td className={Number(customer.outstandingBalance) > 0 ? 'amount-due' : ''}>
                  {money.format(Number(customer.outstandingBalance))}
                </td>
                <td><button className="adjust-button" type="button" onClick={() => onViewCustomer(customer.customerId)}>View account</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
