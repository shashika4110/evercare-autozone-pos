import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Calendar,
  CreditCard,
  PackageCheck,
  PackageSearch,
  ReceiptText,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

const money = new Intl.NumberFormat('en-LK', {
  style: 'currency',
  currency: 'LKR',
  maximumFractionDigits: 2,
})

const compactMoney = new Intl.NumberFormat('en-LK', {
  notation: 'compact',
  maximumFractionDigits: 1,
})

const currentMonthKey = () => {
  const now = new Date()
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now)
  const year = parts.find((part) => part.type === 'year')?.value || String(now.getFullYear())
  const month = parts.find((part) => part.type === 'month')?.value || String(now.getMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

const paymentLabel = (method) => {
  if (method === 'BANK_TRANSFER') return 'Bank transfer'
  if (method === 'CARD') return 'Card'
  return 'Cash'
}

const marginPercent = (sales, profit) => {
  const s = Number(sales || 0)
  const p = Number(profit || 0)
  if (s <= 0) return '0.0%'
  return `${((p / s) * 100).toFixed(1)}%`
}

export default function DashboardPage({ token, onNavigate, refreshKey = 0 }) {
  const [selectedMonth, setSelectedMonth] = useState(currentMonthKey)
  const [summary, setSummary] = useState(null)
  const [creditAging, setCreditAging] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadSummary = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams()
      if (selectedMonth) params.set('month', selectedMonth)
      const [summaryResponse, agingResponse] = await Promise.all([
        fetch(`/api/dashboard/summary?${params}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch('/api/credit-aging/summary', {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ])
      if (!summaryResponse.ok) {
        const body = await summaryResponse.json().catch(() => ({}))
        throw new Error(body.message || body.detail || `Request failed (${summaryResponse.status})`)
      }
      setSummary(await summaryResponse.json())
      if (agingResponse.ok) {
        setCreditAging(await agingResponse.json())
      }
    } catch (caught) {
      setError(caught.message)
    } finally {
      setLoading(false)
    }
  }, [selectedMonth, token])

  useEffect(() => {
    const timeout = window.setTimeout(loadSummary, 0)
    return () => window.clearTimeout(timeout)
  }, [loadSummary, refreshKey])

  const defaultMonth = currentMonthKey()
  const activeMonthLabel = summary?.monthlyTrend?.find((row) => row.monthKey === summary.selectedMonth)?.monthLabel
    || selectedMonth

  const performanceMetrics = summary ? [
    { label: "Today's sales", value: money.format(Number(summary.salesToday)), icon: ReceiptText },
    { label: "Today's profit", value: money.format(Number(summary.profitToday)), icon: BarChart3 },
    {
      label: `Sales (${activeMonthLabel})`,
      value: money.format(Number(summary.salesThisMonth)),
      hint: `${Number(summary.invoicesThisMonth)} invoices`,
      icon: TrendingUp,
    },
    {
      label: `Profit (${activeMonthLabel})`,
      value: money.format(Number(summary.profitThisMonth)),
      hint: `Margin ${marginPercent(summary.salesThisMonth, summary.profitThisMonth)}`,
      icon: BarChart3,
    },
    {
      label: `Purchases (${activeMonthLabel})`,
      value: money.format(Number(summary.purchasesThisMonth)),
      icon: PackageCheck,
    },
    {
      label: `Payments (${activeMonthLabel})`,
      value: money.format(Number(summary.paymentsThisMonth)),
      icon: Wallet,
    },
  ] : []

  const workshopMetrics = summary ? [
    { label: 'Total products', value: Number(summary.totalProducts).toLocaleString('en-LK'), icon: PackageSearch },
    {
      label: 'Low-stock alerts',
      value: Number(summary.lowStockCount).toLocaleString('en-LK'),
      alert: Number(summary.lowStockCount) > 0,
      icon: AlertTriangle,
    },
    { label: 'Inventory value', value: money.format(Number(summary.totalInventoryValue)), icon: PackageCheck },
    { label: 'Total credit sales', value: money.format(Number(summary.totalCreditSales)), icon: CreditCard },
    { label: 'All-time payments', value: money.format(Number(summary.paymentsReceived)), icon: Wallet },
    { label: 'Outstanding balances', value: money.format(Number(summary.outstandingBalance)), icon: CreditCard },
  ] : []

  const chartData = (summary?.monthlyTrend || []).map((row) => ({
    month: row.monthLabel,
    Sales: Number(row.sales || 0),
    Profit: Number(row.profit || 0),
    Purchases: Number(row.purchases || 0),
  }))

  const totalMonthPayments = (summary?.paymentBreakdown || []).reduce(
    (sum, item) => sum + Number(item.amount || 0),
    0,
  )

  return (
    <section className="dashboard dashboard-analytics">
      <div className="page-heading product-heading">
        <div>
          <span className="eyebrow">Today & monthly performance</span>
          <h1>Dashboard</h1>
          <p>Daily and monthly sales, profit, purchases, stock alerts, and credit balances.</p>
        </div>
        <div className="dashboard-month-filter">
          <label className="month-picker-label">
            <Calendar size={16} />
            <span>Month</span>
            <input
              type="month"
              value={selectedMonth}
              max={defaultMonth}
              onChange={(event) => setSelectedMonth(event.target.value || defaultMonth)}
              aria-label="Select dashboard month"
            />
          </label>
          {selectedMonth !== defaultMonth && (
            <button type="button" className="secondary-button" onClick={() => setSelectedMonth(defaultMonth)}>
              This month
            </button>
          )}
        </div>
      </div>

      {error && <div className="error-message"><AlertCircle size={17} />{error}</div>}
      {loading && !summary && <div className="loading-card">Loading business totals...</div>}

      {summary && (
        <>
          <div className="metric-grid">
            {performanceMetrics.map(({ label, value, hint, icon: Icon }) => (
              <article key={label}>
                <span>
                  <span className="metric-icon" aria-hidden="true">
                    <Icon size={16} />
                  </span>
                  {label}
                </span>
                <strong>{value}</strong>
                {hint && <small className="metric-hint">{hint}</small>}
              </article>
            ))}
          </div>

          <section className="dashboard-section">
            <div className="dashboard-section-head">
              <h2>Stock &amp; credit position</h2>
            </div>
            <div className="metric-grid">
              {workshopMetrics.map(({ label, value, alert, icon: Icon }) => (
                <article key={label} className={alert ? 'metric-alert' : undefined}>
                  <span>
                    <span className="metric-icon" aria-hidden="true">
                      <Icon size={16} />
                    </span>
                    {label}
                  </span>
                  <strong>{value}</strong>
                </article>
              ))}
            </div>
          </section>

          {creditAging && (
            <section className="dashboard-section">
              <div className="dashboard-section-head">
                <h2>Customer credit aging</h2>
                {onNavigate && (
                  <button type="button" className="text-button" onClick={() => onNavigate('credit-aging')}>
                    View credit aging
                  </button>
                )}
              </div>
              <div className="metric-grid aging-summary-grid">
                <article>
                  <span><span className="metric-icon" aria-hidden="true"><CreditCard size={16} /></span>Total outstanding credit</span>
                  <strong>{money.format(Number(creditAging.totalOutstandingCredit))}</strong>
                </article>
                <article className="aging-card-normal">
                  <span><span className="metric-icon" aria-hidden="true"><CreditCard size={16} /></span>Normal credit (0–29 days)</span>
                  <strong>{money.format(Number(creditAging.normalCreditAmount))}</strong>
                </article>
                <article className="aging-card-warning">
                  <span><span className="metric-icon" aria-hidden="true"><AlertTriangle size={16} /></span>Warning credit (30–59 days)</span>
                  <strong>{money.format(Number(creditAging.warningCreditAmount))}</strong>
                </article>
                <article className={`aging-card-overdue ${Number(creditAging.overdueCreditAmount) > 0 ? 'metric-alert' : ''}`}>
                  <span><span className="metric-icon" aria-hidden="true"><AlertCircle size={16} /></span>Overdue credit (60+ days)</span>
                  <strong>{money.format(Number(creditAging.overdueCreditAmount))}</strong>
                </article>
                <article className={Number(creditAging.overdueCustomerCount) > 0 ? 'metric-alert' : undefined}>
                  <span><span className="metric-icon" aria-hidden="true"><AlertTriangle size={16} /></span>Overdue customers</span>
                  <strong>{Number(creditAging.overdueCustomerCount).toLocaleString('en-LK')}</strong>
                </article>
                <article className={Number(creditAging.overdueTransactionCount) > 0 ? 'metric-alert' : undefined}>
                  <span><span className="metric-icon" aria-hidden="true"><ReceiptText size={16} /></span>Overdue transactions</span>
                  <strong>{Number(creditAging.overdueTransactionCount).toLocaleString('en-LK')}</strong>
                </article>
              </div>
            </section>
          )}

          <div className="dashboard-charts-grid">
            <section className="dashboard-panel">
              <div className="dashboard-panel-head">
                <div>
                  <span className="eyebrow">6-month trend</span>
                  <h2>Monthly sales, profit &amp; purchases</h2>
                </div>
              </div>
              <div className="dashboard-chart-box">
                <ResponsiveContainer width="100%" height={290}>
                  <BarChart data={chartData} margin={{ top: 10, right: 12, left: 4, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eadfce" />
                    <XAxis dataKey="month" tick={{ fill: '#6b645c', fontSize: 12 }} />
                    <YAxis
                      tickFormatter={(val) => compactMoney.format(val)}
                      tick={{ fill: '#6b645c', fontSize: 12 }}
                      width={64}
                    />
                    <Tooltip
                      formatter={(val) => money.format(Number(val || 0))}
                      contentStyle={{ borderRadius: 12, borderColor: '#e4d9c8', background: '#fffdf9' }}
                    />
                    <Legend />
                    <Bar dataKey="Sales" fill="#e11d2a" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="Profit" fill="#15803d" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="Purchases" fill="#d97706" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="dashboard-panel">
              <div className="dashboard-panel-head">
                <div>
                  <span className="eyebrow">6-month summary</span>
                  <h2>Monthly breakdown</h2>
                </div>
              </div>
              <div className="catalog-table-wrap">
                <table className="catalog-table dashboard-mini-table">
                  <thead>
                    <tr>
                      <th>Month</th><th>Invoices</th><th>Sales</th><th>Profit</th><th>Margin</th><th>Purchases</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...(summary.monthlyTrend || [])].reverse().map((row) => (
                      <tr key={row.monthKey} className={row.monthKey === summary.selectedMonth ? 'selected-month-row' : undefined}>
                        <td><strong>{row.monthLabel}</strong></td>
                        <td>{row.invoiceCount}</td>
                        <td>{money.format(Number(row.sales))}</td>
                        <td className={Number(row.profit) < 0 ? 'amount-due' : ''}>{money.format(Number(row.profit))}</td>
                        <td>{marginPercent(row.sales, row.profit)}</td>
                        <td>{money.format(Number(row.purchases))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <div className="dashboard-insights-grid">
            <section className="dashboard-panel">
              <div className="dashboard-panel-head">
                <div>
                  <span className="eyebrow">{activeMonthLabel}</span>
                  <h2>Top selling products</h2>
                </div>
                {onNavigate && (
                  <button type="button" className="text-button" onClick={() => onNavigate('invoices')}>
                    View invoices
                  </button>
                )}
              </div>
              {(summary.topProducts || []).length === 0 ? (
                <p className="account-empty">No product sales recorded for {activeMonthLabel}.</p>
              ) : (
                <div className="insight-list">
                  {summary.topProducts.map((item) => (
                    <div className="insight-row" key={item.productId}>
                      <div>
                        <strong>{item.productName}</strong>
                        <span>{item.sku} · {item.unitsSold} sold</span>
                      </div>
                      <div className="insight-figures">
                        <strong>{money.format(Number(item.revenue))}</strong>
                        <span>Profit {money.format(Number(item.profit))}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="dashboard-panel">
              <div className="dashboard-panel-head">
                <div>
                  <span className="eyebrow">Reorder watch</span>
                  <h2>Low stock alerts</h2>
                </div>
                {onNavigate && (
                  <button type="button" className="text-button" onClick={() => onNavigate('inventory')}>
                    Open inventory
                  </button>
                )}
              </div>
              {(summary.lowStockItems || []).length === 0 ? (
                <p className="account-empty">All active products are above minimum stock levels.</p>
              ) : (
                <div className="insight-list">
                  {summary.lowStockItems.map((item) => (
                    <div className="insight-row" key={item.productId}>
                      <div>
                        <strong>{item.productName}</strong>
                        <span>{item.sku} · Min {item.minimumStock} {item.unit}</span>
                      </div>
                      <span className="stock-badge low">{item.currentStock} {item.unit}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="dashboard-panel">
              <div className="dashboard-panel-head">
                <div>
                  <span className="eyebrow">{activeMonthLabel}</span>
                  <h2>Payment methods</h2>
                </div>
                {onNavigate && (
                  <button type="button" className="text-button" onClick={() => onNavigate('reports')}>
                    Customer balances
                  </button>
                )}
              </div>
              {(summary.paymentBreakdown || []).length === 0 ? (
                <p className="account-empty">No payments recorded for {activeMonthLabel}.</p>
              ) : (
                <div className="payment-mix-list">
                  {summary.paymentBreakdown.map((entry) => {
                    const share = totalMonthPayments > 0
                      ? Math.round((Number(entry.amount) / totalMonthPayments) * 100)
                      : 0
                    return (
                      <div className="payment-mix-item" key={entry.method}>
                        <div className="payment-mix-head">
                          <span>{paymentLabel(entry.method)}</span>
                          <strong>{money.format(Number(entry.amount))} ({share}%)</strong>
                        </div>
                        <div className="payment-mix-bar">
                          <div style={{ width: `${share}%` }} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </section>
  )
}
