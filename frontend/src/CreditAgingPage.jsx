import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, ArrowUpDown, Clock, Eye, Search } from 'lucide-react'
import { company } from './company.js'

const money = new Intl.NumberFormat(company.locale, {
  style: 'currency',
  currency: company.currency,
  maximumFractionDigits: 2,
})

const dateFormat = new Intl.DateTimeFormat(company.locale, {
  dateStyle: 'medium',
  timeZone: company.timeZone,
})

const AGING_META = {
  NORMAL: { label: 'Normal (0–29d)', shortLabel: 'Normal', className: 'aging-badge normal' },
  WARNING: { label: 'Warning (30–59d)', shortLabel: 'Warning', className: 'aging-badge warning' },
  OVERDUE: { label: 'Overdue (60+d)', shortLabel: 'Overdue', className: 'aging-badge overdue' },
}

const FILTERS = [
  { id: 'ALL', label: 'All Customers' },
  { id: 'NORMAL', label: '0–29 Days' },
  { id: 'WARNING', label: '30–59 Days' },
  { id: 'OVERDUE', label: '60+ Days (Overdue)' },
]

export default function CreditAgingPage({ token, onViewCustomer, refreshKey = 0 }) {
  const [rows, setRows] = useState([])
  const [filter, setFilter] = useState('ALL')
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState('overdueDays')
  const [sortDir, setSortDir] = useState('desc')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadAging = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams()
      params.set('filter', filter)
      if (search.trim()) params.set('search', search.trim())
      params.set('sortBy', sortBy)
      params.set('sortDir', sortDir)
      const response = await fetch(`/api/credit-aging/customers?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(body.message || body.detail || `Request failed (${response.status})`)
      }
      setRows(await response.json())
    } catch (caught) {
      setError(caught.message)
    } finally {
      setLoading(false)
    }
  }, [filter, search, sortBy, sortDir, token])

  useEffect(() => {
    const timeout = window.setTimeout(loadAging, 180)
    return () => window.clearTimeout(timeout)
  }, [loadAging, refreshKey])

  const handleSortChange = (nextSortBy) => {
    if (sortBy === nextSortBy) {
      setSortDir((current) => (current === 'desc' ? 'asc' : 'desc'))
    } else {
      setSortBy(nextSortBy)
      setSortDir(nextSortBy === 'oldestDate' ? 'asc' : 'desc')
    }
  }

  return (
    <section className="dashboard report-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">Credit control</span>
          <h1>Customer credit aging</h1>
          <p>Track unpaid credit invoices by original transaction date and overdue threshold.</p>
        </div>
      </div>

      {error && <div className="error-message"><AlertCircle size={17} />{error}</div>}

      <div className="aging-filter-bar" role="tablist" aria-label="Aging category filters">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={filter === item.id}
            className={`aging-filter-pill ${item.id.toLowerCase()} ${filter === item.id ? 'active' : ''}`}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="catalog-toolbar aging-toolbar">
        <label className="catalog-search">
          <Search size={18} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search customer name, phone, or invoice #"
          />
        </label>
        <div className="aging-sort-group">
          <button
            type="button"
            className={`secondary-button ${sortBy === 'overdueDays' ? 'active-sort' : ''}`}
            onClick={() => handleSortChange('overdueDays')}
          >
            <ArrowUpDown size={15} />
            Overdue days ({sortBy === 'overdueDays' ? sortDir.toUpperCase() : 'DESC'})
          </button>
          <button
            type="button"
            className={`secondary-button ${sortBy === 'balance' ? 'active-sort' : ''}`}
            onClick={() => handleSortChange('balance')}
          >
            <ArrowUpDown size={15} />
            Balance ({sortBy === 'balance' ? sortDir.toUpperCase() : 'DESC'})
          </button>
          <button
            type="button"
            className={`secondary-button ${sortBy === 'oldestDate' ? 'active-sort' : ''}`}
            onClick={() => handleSortChange('oldestDate')}
          >
            <Clock size={15} />
            Oldest date ({sortBy === 'oldestDate' ? sortDir.toUpperCase() : 'ASC'})
          </button>
        </div>
      </div>

      <div className="catalog-table-wrap">
        {loading ? (
          <div className="table-state">Calculating customer credit aging...</div>
        ) : rows.length === 0 ? (
          <div className="table-state">No unpaid customer credit matches this filter.</div>
        ) : (
          <table className="catalog-table aging-table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Phone</th>
                <th>Total outstanding</th>
                <th>Oldest unpaid date</th>
                <th>Days overdue</th>
                <th>Aging status</th>
                <th>Unpaid invoices</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const meta = AGING_META[row.agingCategory] || AGING_META.NORMAL
                return (
                  <tr
                    key={row.customerId}
                    className="clickable-row"
                    onClick={() => onViewCustomer(row.customerId)}
                  >
                    <td>
                      <div className="product-name">{row.customerName}</div>
                      <div className="product-subtext">ID #{row.customerId}</div>
                    </td>
                    <td className="aging-nowrap">{row.phone || '—'}</td>
                    <td className="amount-due aging-nowrap"><strong>{money.format(Number(row.totalOutstanding))}</strong></td>
                    <td className="aging-nowrap">{row.oldestUnpaidDate ? dateFormat.format(new Date(row.oldestUnpaidDate)) : '—'}</td>
                    <td className="aging-nowrap"><strong>{row.overdueDays} days</strong></td>
                    <td><span className={meta.className}>{meta.label}</span></td>
                    <td>
                      <div className="aging-invoice-pills">
                        {(row.unpaidInvoices || []).map((inv) => {
                          const invMeta = AGING_META[inv.agingCategory] || AGING_META.NORMAL
                          return (
                            <span key={inv.saleId} className={`aging-invoice-chip ${inv.agingCategory.toLowerCase()}`}>
                              {inv.invoiceNo} · {money.format(Number(inv.outstandingAmount))} ({inv.daysOverdue}d · {invMeta.shortLabel})
                            </span>
                          )
                        })}
                      </div>
                    </td>
                    <td className="row-actions" onClick={(event) => event.stopPropagation()}>
                      <button
                        type="button"
                        title="View credit details"
                        onClick={() => onViewCustomer(row.customerId)}
                      >
                        <Eye size={17} />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}
