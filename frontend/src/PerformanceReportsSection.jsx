import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  Calendar,
  Download,
  FileSpreadsheet,
  Printer,
  RefreshCw,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatRs, round2 } from './discountUtils.js'
import { downloadCreditReportPdf } from './creditReportPdf.js'

const PERIOD_TABS = [
  { id: 'daily', label: 'Daily' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'yearly', label: 'Yearly' },
]

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const compactMoney = new Intl.NumberFormat('en-LK', {
  notation: 'compact',
  maximumFractionDigits: 1,
})

function todayColombo() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function escapeCsv(value) {
  const s = String(value ?? '')
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function printPerformanceReport(data, cashFlowView = null) {
  if (!data) return
  const s = data.summary
  const cf = cashFlowView || data.cashFlow
  const metrics = [
    ['Total Sales', formatRs(s.totalSales)],
    ['Total Invoices', String(s.totalInvoices)],
    ['COGS', formatRs(s.costOfGoodsSold)],
    ['Gross Profit', formatRs(s.grossProfit)],
    ['Cash Collected', formatRs(s.cashCollected)],
    ['Card Collected', formatRs(s.cardCollected)],
    ['Bank Collected', formatRs(s.bankCollected)],
    ['Customer Payments', formatRs(s.totalCustomerPayments)],
    ['Credit Sales', formatRs(s.totalCreditSales)],
    ['Credit Outstanding (Period)', formatRs(s.outstandingCreditGenerated)],
    [`Purchases (${s.purchasedQuantity} units)`, formatRs(s.totalPurchases)],
    ['Sales Returns', formatRs(s.salesReturns)],
    ['Purchase Returns', formatRs(s.purchaseReturns)],
  ]

  const metricHtml = metrics.map(([label, val]) => `
    <div class="metric"><span>${escapeHtml(label)}</span><strong>${escapeHtml(val)}</strong></div>
  `).join('')

  const seriesHtml = data.series?.length > 0 ? `
    <h3>${data.periodType === 'YEARLY' ? '12-Month Breakdown' : 'Daily Breakdown'}</h3>
    <table>
      <thead><tr><th>Period</th><th class="num">Invoices</th><th class="num">Sales</th><th class="num">Cash Sales</th><th class="num">Credit Sales</th><th class="num">Purchases</th><th class="num">COGS</th><th class="num">Gross Profit</th></tr></thead>
      <tbody>
        ${data.series.map((r) => `
          <tr>
            <td>${escapeHtml(r.key)}</td>
            <td class="num">${escapeHtml(r.invoiceCount)}</td>
            <td class="num">${escapeHtml(formatRs(r.totalSales))}</td>
            <td class="num">${escapeHtml(formatRs(r.cashSales))}</td>
            <td class="num">${escapeHtml(formatRs(r.creditSales))}</td>
            <td class="num">${escapeHtml(formatRs(r.purchases))}</td>
            <td class="num">${escapeHtml(formatRs(r.costOfGoodsSold))}</td>
            <td class="num">${escapeHtml(formatRs(r.grossProfit))}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  ` : ''

  const invoicesHtml = data.periodType === 'DAILY' && data.invoices?.length > 0 ? `
    <h3>Invoice-wise Details</h3>
    <table>
      <thead><tr><th>Invoice #</th><th>Customer</th><th>Type</th><th>Employee</th><th class="num">Total</th><th class="num">Credit</th><th class="num">Paid</th><th class="num">Profit</th></tr></thead>
      <tbody>
        ${data.invoices.map((inv) => `
          <tr>
            <td>${escapeHtml(inv.invoiceNo)}</td>
            <td>${escapeHtml(inv.customerName)}</td>
            <td>${escapeHtml(inv.saleType)}</td>
            <td>${escapeHtml(inv.employeeName)}</td>
            <td class="num">${escapeHtml(formatRs(inv.totalAmount))}</td>
            <td class="num">${escapeHtml(formatRs(inv.creditAmount))}</td>
            <td class="num">${escapeHtml(formatRs(inv.paidAmount))}</td>
            <td class="num">${escapeHtml(formatRs(inv.profitAmount))}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  ` : ''

  const productsHtml = data.products?.length > 0 ? `
    <h3>Product-wise Sales &amp; Profit</h3>
    <table>
      <thead><tr><th>Product</th><th>SKU</th><th class="num">Qty Sold</th><th class="num">Revenue</th><th class="num">COGS</th><th class="num">Gross Profit</th></tr></thead>
      <tbody>
        ${data.products.map((p) => `
          <tr>
            <td>${escapeHtml(p.productName)}</td>
            <td>${escapeHtml(p.sku)}</td>
            <td class="num">${escapeHtml(p.quantitySold)}</td>
            <td class="num">${escapeHtml(formatRs(p.revenue))}</td>
            <td class="num">${escapeHtml(formatRs(p.costOfGoodsSold))}</td>
            <td class="num">${escapeHtml(formatRs(p.grossProfit))}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  ` : ''

  const cashFlowHtml = data.periodType === 'DAILY' && cf ? `
    <h3>Daily Cash Flow &amp; Cash-in-Hand Summary</h3>
    <table>
      <tbody>
        <tr><td>Opening Cash Balance</td><td class="num">${escapeHtml(formatRs(cf.openingCashBalance))}</td></tr>
        <tr><td>Today's Cash Sales</td><td class="num">${escapeHtml(formatRs(cf.cashSales))}</td></tr>
        <tr><td>Customer Cash Payments</td><td class="num">${escapeHtml(formatRs(cf.cashCustomerPayments))}</td></tr>
        <tr><td>Cash Refunds</td><td class="num">- ${escapeHtml(formatRs(cf.cashRefunds))}</td></tr>
        <tr><td>Cash Paid for Stock Purchases</td><td class="num">- ${escapeHtml(formatRs(cf.cashPurchasesPaid))}</td></tr>
        <tr><td>Other Cash Expenses</td><td class="num">- ${escapeHtml(formatRs(cf.otherCashExpenses))}</td></tr>
        <tr><td>Cash Deposits</td><td class="num">- ${escapeHtml(formatRs(cf.cashDeposits))}</td></tr>
        <tr><td>Cash Withdrawals</td><td class="num">+ ${escapeHtml(formatRs(cf.cashWithdrawals))}</td></tr>
        <tr><td><strong>Expected Closing Cash Balance</strong></td><td class="num"><strong>${escapeHtml(formatRs(cf.expectedClosingCash))}</strong></td></tr>
        <tr><td>Actual Cash Count</td><td class="num">${cf.actualCashCount === null || cf.actualCashCount === undefined ? 'Not entered' : escapeHtml(formatRs(cf.actualCashCount))}</td></tr>
        <tr><td><strong>Cash Shortage / Excess</strong></td><td class="num"><strong>${cf.shortageOrExcess === null || cf.shortageOrExcess === undefined ? '—' : escapeHtml(formatRs(cf.shortageOrExcess))}</strong></td></tr>
      </tbody>
    </table>
  ` : ''

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><title>${escapeHtml(data.periodType)} Report - ${escapeHtml(data.periodLabel)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #111827; font-size: 11.5px; margin: 0; }
  .header { display: flex; justify-content: space-between; border-bottom: 2px solid #cbd5e1; padding-bottom: 10px; margin-bottom: 12px; }
  .title { font-size: 16px; font-weight: 800; color: #d92632; }
  .meta { color: #475569; font-size: 11px; }
  .metrics { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
  .metric { border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 8px; }
  .metric span { display: block; font-size: 10px; color: #475569; }
  .metric strong { font-size: 12px; }
  h3 { margin: 14px 0 6px; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
  th { background: #eff4fa; text-align: left; padding: 5px 6px; font-size: 10.5px; border-bottom: 1px solid #cbd5e1; }
  td { padding: 5px 6px; border-bottom: 1px solid #e2e8f0; font-size: 10.5px; }
  .num, th.num { text-align: right; white-space: nowrap; }
  tr { page-break-inside: avoid; }
</style></head><body>
  <div class="header">
    <div>
      <div class="title">EVERCARE AUTOZONE PVT LTD</div>
      <div class="meta">Phone: 0742208220 · Gohagoda, Katugasthota</div>
    </div>
    <div style="text-align:right">
      <div><strong>${escapeHtml(data.periodType)} PERFORMANCE REPORT</strong></div>
      <div class="meta">Period: ${escapeHtml(data.periodLabel)}</div>
      <div class="meta">Generated: ${escapeHtml(new Date().toLocaleString('en-LK'))}</div>
    </div>
  </div>
  <div class="metrics">${metricHtml}</div>
  ${cashFlowHtml}
  ${invoicesHtml}
  ${seriesHtml}
  ${productsHtml}
</body></html>`

  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  document.body.appendChild(iframe)
  const doc = iframe.contentWindow?.document
  if (!doc) {
    iframe.remove()
    window.print()
    return
  }
  doc.open()
  doc.write(html)
  doc.close()
  iframe.contentWindow.focus()
  iframe.contentWindow.print()
  window.setTimeout(() => iframe.remove(), 1000)
}

export default function PerformanceReportsSection({ token }) {
  const [todayDefault] = useState(() => todayColombo())
  const [defaultYear] = useState(() => todayDefault.slice(0, 4))
  const [defaultMonth] = useState(() => String(Number(todayDefault.slice(5, 7))))

  const [periodTab, setPeriodTab] = useState('daily')
  const [selectedDate, setSelectedDate] = useState(todayDefault)
  const [selectedYear, setSelectedYear] = useState(defaultYear)
  const [selectedMonth, setSelectedMonth] = useState(defaultMonth)

  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [openingCashInput, setOpeningCashInput] = useState('0')
  const [actualCashInput, setActualCashInput] = useState('')
  const [cashNotes, setCashNotes] = useState('')
  const [savingClosing, setSavingClosing] = useState(false)
  const [closingNotice, setClosingNotice] = useState('')

  const generateReport = useCallback(async (tab = periodTab) => {
    setLoading(true)
    setError('')
    setClosingNotice('')
    try {
      let url = `/api/reports/performance/daily?date=${encodeURIComponent(selectedDate)}`
      if (tab === 'monthly') {
        url = `/api/reports/performance/monthly?year=${encodeURIComponent(selectedYear)}&month=${encodeURIComponent(selectedMonth)}`
      } else if (tab === 'yearly') {
        url = `/api/reports/performance/yearly?year=${encodeURIComponent(selectedYear)}`
      }
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(body.message || body.detail || `Request failed (${response.status})`)
      }
      const json = await response.json()
      setData(json)
      if (json.cashFlow) {
        setOpeningCashInput(String(json.cashFlow.openingCashBalance ?? 0))
        setActualCashInput(json.cashFlow.actualCashCount != null ? String(json.cashFlow.actualCashCount) : '')
        setCashNotes(json.cashFlow.notes || '')
      }
    } catch (caught) {
      setError(caught.message)
    } finally {
      setLoading(false)
    }
  }, [periodTab, selectedDate, selectedMonth, selectedYear, token])

  const liveCashFlow = (() => {
    const cf = data?.cashFlow
    if (!cf) return null
    const opening = Math.max(0, round2(openingCashInput === '' ? 0 : openingCashInput))
    const expected = round2(
      opening
      + Number(cf.cashSales || 0)
      + Number(cf.cashCustomerPayments || 0)
      + Number(cf.cashWithdrawals || 0)
      - Number(cf.cashRefunds || 0)
      - Number(cf.cashPurchasesPaid || 0)
      - Number(cf.otherCashExpenses || 0)
      - Number(cf.cashDeposits || 0),
    )
    const hasActual = actualCashInput !== '' && Number.isFinite(Number(actualCashInput))
    const actual = hasActual ? Math.max(0, round2(actualCashInput)) : null
    const shortageOrExcess = actual === null ? null : round2(actual - expected)
    return {
      ...cf,
      openingCashBalance: opening,
      expectedClosingCash: expected,
      actualCashCount: actual,
      shortageOrExcess,
    }
  })()

  const saveCashClosing = async (event) => {
    event.preventDefault()
    if (!liveCashFlow) return
    if (actualCashInput === '' || Number(actualCashInput) < 0) {
      setError('Enter a valid non-negative Actual Cash Count.')
      return
    }
    setSavingClosing(true)
    setError('')
    setClosingNotice('')
    try {
      const response = await fetch('/api/reports/cash-flow/closing', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          businessDate: liveCashFlow.businessDate || selectedDate,
          openingCashBalance: liveCashFlow.openingCashBalance,
          actualCashCount: liveCashFlow.actualCashCount,
          notes: cashNotes.trim() || null,
        }),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(body.message || body.detail || `Request failed (${response.status})`)
      }
      const saved = await response.json()
      setData((prev) => (prev ? { ...prev, cashFlow: saved } : prev))
      setClosingNotice('Daily cash closing saved.')
    } catch (caught) {
      setError(caught.message)
    } finally {
      setSavingClosing(false)
    }
  }

  useEffect(() => {
    const t = window.setTimeout(() => generateReport(periodTab), 0)
    return () => window.clearTimeout(t)
  }, [periodTab, generateReport])

  const exportExcelCsv = () => {
    if (!data) return
    const s = data.summary
    const lines = [
      ['Evercare Autozone Pvt Ltd', `${data.periodType} Report`, data.periodLabel],
      [],
      ['Metric', 'Value'],
      ['Total Sales', s.totalSales],
      ['Total Invoices', s.totalInvoices],
      ['Cash Collected', s.cashCollected],
      ['Card Collected', s.cardCollected],
      ['Bank Transfer Collected', s.bankCollected],
      ['Total Customer Payments', s.totalCustomerPayments],
      ['Total Credit Sales', s.totalCreditSales],
      ['Outstanding Credit Generated', s.outstandingCreditGenerated],
      ['Total Purchases', s.totalPurchases],
      ['Purchased Quantity', s.purchasedQuantity],
      ['Supplier Payments', s.supplierPayments],
      ['Sales Returns', s.salesReturns],
      ['Purchase Returns', s.purchaseReturns],
      ['Cost of Goods Sold', s.costOfGoodsSold],
      ['Gross Profit', s.grossProfit],
    ]

    if (data.periodType === 'DAILY' && liveCashFlow) {
      lines.push(
        [],
        ['Daily Cash Flow & Cash-in-Hand Summary', 'Amount (LKR)'],
        ['Opening Cash Balance', liveCashFlow.openingCashBalance],
        ['Today Cash Sales', liveCashFlow.cashSales],
        ['Customer Cash Payments', liveCashFlow.cashCustomerPayments],
        ['Cash Refunds', -liveCashFlow.cashRefunds],
        ['Cash Paid for Stock Purchases', -liveCashFlow.cashPurchasesPaid],
        ['Other Cash Expenses', -liveCashFlow.otherCashExpenses],
        ['Cash Deposits', -liveCashFlow.cashDeposits],
        ['Cash Withdrawals', liveCashFlow.cashWithdrawals],
        ['Expected Closing Cash Balance', liveCashFlow.expectedClosingCash],
        ['Actual Cash Count', liveCashFlow.actualCashCount ?? ''],
        ['Cash Shortage / Excess', liveCashFlow.shortageOrExcess ?? ''],
      )
    }

    if (data.series?.length > 0) {
      lines.push([], ['Period Breakdown', 'Invoices', 'Sales', 'Cash Sales', 'Credit Sales', 'Purchases', 'COGS', 'Gross Profit'])
      for (const r of data.series) {
        lines.push([r.key, r.invoiceCount, r.totalSales, r.cashSales, r.creditSales, r.purchases, r.costOfGoodsSold, r.grossProfit])
      }
    }
    if (data.products?.length > 0) {
      lines.push([], ['Product', 'SKU', 'Qty Sold', 'Revenue', 'COGS', 'Gross Profit'])
      for (const p of data.products) {
        lines.push([p.productName, p.sku, p.quantitySold, p.revenue, p.costOfGoodsSold, p.grossProfit])
      }
    }
    if (data.customers?.length > 0) {
      lines.push([], ['Customer', 'Invoices', 'Total Sales', 'Credit Sales', 'Payments Collected', 'Outstanding Generated'])
      for (const c of data.customers) {
        lines.push([c.customerName, c.invoiceCount, c.totalSales, c.creditSales, c.paymentsCollected, c.outstandingGenerated])
      }
    }

    const csv = `\uFEFF${lines.map((row) => row.map(escapeCsv).join(',')).join('\n')}`
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `evercare-${data.periodType.toLowerCase()}-report-${data.periodLabel.replace(/\s+/g, '-')}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const handleDownloadPdf = async () => {
    if (!data) return
    const s = data.summary
    const isDaily = data.periodType === 'DAILY'
    const columns = isDaily
      ? [
          { key: 'invoiceNo', label: 'Invoice #', width: 1.5 },
          { key: 'customerName', label: 'Customer', width: 1.8 },
          { key: 'employeeName', label: 'Employee', width: 1.2 },
          { key: 'totalAmount', label: 'Total', width: 1.3, align: 'right', format: 'money' },
          { key: 'creditAmount', label: 'Credit', width: 1.3, align: 'right', format: 'money' },
          { key: 'paidAmount', label: 'Paid', width: 1.3, align: 'right', format: 'money' },
          { key: 'profitAmount', label: 'Profit', width: 1.3, align: 'right', format: 'money' },
        ]
      : [
          { key: 'label', label: 'Period', width: 1.0 },
          { key: 'invoiceCount', label: 'Invoices', width: 0.9, align: 'right' },
          { key: 'totalSales', label: 'Sales', width: 1.4, align: 'right', format: 'money' },
          { key: 'cashSales', label: 'Cash Sales', width: 1.3, align: 'right', format: 'money' },
          { key: 'creditSales', label: 'Credit Sales', width: 1.3, align: 'right', format: 'money' },
          { key: 'purchases', label: 'Purchases', width: 1.3, align: 'right', format: 'money' },
          { key: 'grossProfit', label: 'Gross Profit', width: 1.4, align: 'right', format: 'money' },
        ]

    await downloadCreditReportPdf({
      title: `${data.periodType} Performance Report — ${data.periodLabel}`,
      filtersSummary: [
        `Period: ${data.periodLabel}`,
        `Invoices: ${s.totalInvoices}`,
        `Purchases: ${formatRs(s.totalPurchases)} (${s.purchasedQuantity} units)`,
        `Sales Returns: ${formatRs(s.salesReturns)}`,
      ],
      columns,
      rows: isDaily ? (data.invoices || []) : (data.series || []),
      subtotalsSection: isDaily && liveCashFlow
        ? {
            title: 'Daily Cash Flow & Cash-in-Hand Summary',
            rows: [
              { label: 'Opening Cash Balance', value: formatRs(liveCashFlow.openingCashBalance) },
              { label: "Today's Cash Sales", value: formatRs(liveCashFlow.cashSales) },
              { label: 'Customer Cash Payments', value: formatRs(liveCashFlow.cashCustomerPayments) },
              { label: 'Cash Refunds', value: `- ${formatRs(liveCashFlow.cashRefunds)}` },
              { label: 'Cash Paid for Stock Purchases', value: `- ${formatRs(liveCashFlow.cashPurchasesPaid)}` },
              { label: 'Other Cash Expenses', value: `- ${formatRs(liveCashFlow.otherCashExpenses)}` },
              { label: 'Cash Deposits', value: `- ${formatRs(liveCashFlow.cashDeposits)}` },
              { label: 'Cash Withdrawals', value: `+ ${formatRs(liveCashFlow.cashWithdrawals)}` },
              { label: 'Expected Closing Cash Balance', value: formatRs(liveCashFlow.expectedClosingCash) },
              {
                label: 'Actual Cash Count',
                value: liveCashFlow.actualCashCount === null ? 'Not entered' : formatRs(liveCashFlow.actualCashCount),
              },
              {
                label: 'Cash Shortage / Excess',
                value: liveCashFlow.shortageOrExcess === null ? '—' : formatRs(liveCashFlow.shortageOrExcess),
              },
            ],
          }
        : null,
      totalsSummary: [
        { label: 'Total Sales', amount: s.totalSales, bold: true },
        { label: 'Cash / Card / Bank Collections', amount: s.totalCustomerPayments },
        { label: 'Total Credit Sales', amount: s.totalCreditSales },
        { label: 'Cost of Goods Sold', amount: s.costOfGoodsSold },
        { label: 'Gross Profit', amount: s.grossProfit, bold: true },
      ],
      filenamePrefix: `performance-${data.periodType.toLowerCase()}-${data.periodLabel.replace(/\s+/g, '-')}`,
    })
  }

  const s = data?.summary

  return (
    <section className="performance-reports-section">
      <div className="report-type-tabs" role="tablist" aria-label="Reporting periods">
        {PERIOD_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={periodTab === tab.id}
            className={periodTab === tab.id ? 'report-tab active' : 'report-tab'}
            onClick={() => setPeriodTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <form
        className="report-filter-bar"
        onSubmit={(event) => {
          event.preventDefault()
          generateReport(periodTab)
        }}
      >
        {periodTab === 'daily' && (
          <label className="report-filter-field">
            <span><Calendar size={13} /> Select date</span>
            <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} />
          </label>
        )}
        {periodTab === 'monthly' && (
          <>
            <label className="report-filter-field">
              <span>Year</span>
              <input type="number" min="2000" max="2100" value={selectedYear} onChange={(e) => setSelectedYear(e.target.value)} />
            </label>
            <label className="report-filter-field">
              <span>Month</span>
              <select value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)}>
                {MONTH_NAMES.map((name, idx) => (
                  <option key={name} value={String(idx + 1)}>{name}</option>
                ))}
              </select>
            </label>
          </>
        )}
        {periodTab === 'yearly' && (
          <label className="report-filter-field">
            <span>Year</span>
            <input type="number" min="2000" max="2100" value={selectedYear} onChange={(e) => setSelectedYear(e.target.value)} />
          </label>
        )}
        <div className="report-filter-actions">
          <button type="submit" className="primary-button" disabled={loading}>
            <RefreshCw size={15} /> Generate Report
          </button>
          <button type="button" className="secondary-button" onClick={() => printPerformanceReport(data, liveCashFlow)} disabled={!data}>
            <Printer size={15} /> Print Report
          </button>
          <button type="button" className="secondary-button" onClick={handleDownloadPdf} disabled={!data}>
            <Download size={15} /> Download PDF
          </button>
          <button type="button" className="secondary-button" onClick={exportExcelCsv} disabled={!data}>
            <FileSpreadsheet size={15} /> Export to Excel
          </button>
        </div>
      </form>

      {error && <div className="error-message"><AlertCircle size={17} />{error}</div>}

      {s && (
        <>
          <div className="metric-grid report-metrics">
            <article><span>Total sales</span><strong>{formatRs(s.totalSales)}</strong></article>
            <article><span>Total invoices</span><strong>{s.totalInvoices}</strong></article>
            <article><span>COGS</span><strong>{formatRs(s.costOfGoodsSold)}</strong></article>
            <article><span>Gross profit</span><strong>{formatRs(s.grossProfit)}</strong></article>
            <article><span>Cash collected</span><strong>{formatRs(s.cashCollected)}</strong></article>
            <article><span>Card collected</span><strong>{formatRs(s.cardCollected)}</strong></article>
            <article><span>Bank collected</span><strong>{formatRs(s.bankCollected)}</strong></article>
            <article><span>Customer payments</span><strong>{formatRs(s.totalCustomerPayments)}</strong></article>
            <article><span>Credit sales</span><strong>{formatRs(s.totalCreditSales)}</strong></article>
            <article><span>Credit outstanding (period)</span><strong className={Number(s.outstandingCreditGenerated) > 0 ? 'amount-due' : ''}>{formatRs(s.outstandingCreditGenerated)}</strong></article>
            <article><span>Purchases ({s.purchasedQuantity} units)</span><strong>{formatRs(s.totalPurchases)}</strong></article>
            <article><span>Supplier payments</span><strong>{formatRs(s.supplierPayments)}</strong></article>
            <article><span>Sales returns</span><strong>{formatRs(s.salesReturns)}</strong></article>
            <article><span>Purchase returns</span><strong>{formatRs(s.purchaseReturns)}</strong></article>
          </div>

          {periodTab === 'daily' && liveCashFlow && (
            <form className="catalog-table-wrap cash-flow-card" onSubmit={saveCashClosing}>
              <div className="cash-flow-header">
                <div>
                  <h3>Daily Cash Flow &amp; Cash-in-Hand Summary</h3>
                  <small>Actual cash movements only (excludes unpaid/credit purchases and non-cash payments).</small>
                </div>
                <button type="submit" className="primary-button" disabled={savingClosing}>
                  {savingClosing ? 'Saving...' : 'Save Cash Closing'}
                </button>
              </div>
              {closingNotice && <div className="success-message">{closingNotice}</div>}
              <div className="cash-flow-grid">
                <label className="cash-flow-input">
                  <span>Opening Cash Balance (LKR)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={openingCashInput}
                    onChange={(e) => setOpeningCashInput(e.target.value)}
                  />
                </label>
                <div className="cash-flow-stat"><span>Today&apos;s Cash Sales</span><strong>+ {formatRs(liveCashFlow.cashSales)}</strong></div>
                <div className="cash-flow-stat"><span>Customer Cash Payments</span><strong>+ {formatRs(liveCashFlow.cashCustomerPayments)}</strong></div>
                <div className="cash-flow-stat"><span>Cash Refunds</span><strong>- {formatRs(liveCashFlow.cashRefunds)}</strong></div>
                <div className="cash-flow-stat"><span>Cash Paid for Stock Purchases</span><strong>- {formatRs(liveCashFlow.cashPurchasesPaid)}</strong></div>
                <div className="cash-flow-stat"><span>Other Cash Expenses</span><strong>- {formatRs(liveCashFlow.otherCashExpenses)}</strong></div>
                <div className="cash-flow-stat"><span>Cash Deposits</span><strong>- {formatRs(liveCashFlow.cashDeposits)}</strong></div>
                <div className="cash-flow-stat"><span>Cash Withdrawals</span><strong>+ {formatRs(liveCashFlow.cashWithdrawals)}</strong></div>
                <div className="cash-flow-stat highlight"><span>Expected Closing Cash Balance</span><strong>{formatRs(liveCashFlow.expectedClosingCash)}</strong></div>
                <label className="cash-flow-input">
                  <span>Actual Cash Count (LKR)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Enter counted cash"
                    value={actualCashInput}
                    onChange={(e) => setActualCashInput(e.target.value)}
                  />
                </label>
                <div className={`cash-flow-stat variance${liveCashFlow.shortageOrExcess !== null && liveCashFlow.shortageOrExcess < 0 ? ' shortage' : liveCashFlow.shortageOrExcess > 0 ? ' excess' : ''}`}>
                  <span>
                    Cash Shortage / Excess
                    {liveCashFlow.shortageOrExcess !== null
                      ? liveCashFlow.shortageOrExcess < 0
                        ? ' (Shortage)'
                        : liveCashFlow.shortageOrExcess > 0
                          ? ' (Excess)'
                          : ' (Balanced)'
                      : ''}
                  </span>
                  <strong>{liveCashFlow.shortageOrExcess === null ? '—' : formatRs(liveCashFlow.shortageOrExcess)}</strong>
                </div>
                <label className="cash-flow-input wide">
                  <span>Closing Notes (optional)</span>
                  <input
                    type="text"
                    maxLength="1000"
                    placeholder="Optional drawer / variance notes"
                    value={cashNotes}
                    onChange={(e) => setCashNotes(e.target.value)}
                  />
                </label>
              </div>
            </form>
          )}

          {data.comparison && (
            <div className="comparison-strip">
              <div>
                <span>Sales vs {data.comparison.previousPeriodLabel}: </span>
                <strong>{formatRs(data.comparison.salesDelta)} ({Number(data.comparison.salesDeltaPercent).toFixed(1)}%)</strong>
              </div>
              <div>
                <span>Profit vs {data.comparison.previousPeriodLabel}: </span>
                <strong>{formatRs(data.comparison.profitDelta)} ({Number(data.comparison.profitDeltaPercent).toFixed(1)}%)</strong>
              </div>
            </div>
          )}

          <div className="performance-charts-grid">
            {data.series?.length > 0 && (
              <div className="chart-card">
                <h3>{periodTab === 'yearly' ? '12-Month Sales & Profit Trend' : 'Daily Sales & Profit Trend'}</h3>
                <ResponsiveContainer width="100%" height={240}>
                  <LineChart data={data.series}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="label" />
                    <YAxis tickFormatter={(v) => compactMoney.format(v)} />
                    <Tooltip formatter={(v) => formatRs(v)} />
                    <Legend />
                    <Line type="monotone" dataKey="totalSales" name="Sales" stroke="#d92632" strokeWidth={2} />
                    <Line type="monotone" dataKey="grossProfit" name="Gross Profit" stroke="#0f766e" strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}

            {data.series?.length > 0 && (
              <div className="chart-card">
                <h3>Cash vs Credit Sales &amp; Purchases</h3>
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={data.series}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="label" />
                    <YAxis tickFormatter={(v) => compactMoney.format(v)} />
                    <Tooltip formatter={(v) => formatRs(v)} />
                    <Legend />
                    <Bar dataKey="cashSales" name="Cash Sales" fill="#0f766e" />
                    <Bar dataKey="creditSales" name="Credit Sales" fill="#d92632" />
                    <Bar dataKey="purchases" name="Purchases" fill="#3b82f6" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="chart-card">
              <h3>Payment Method Breakdown</h3>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={data.paymentBreakdown || []}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="method" />
                  <YAxis tickFormatter={(v) => compactMoney.format(v)} />
                  <Tooltip formatter={(v) => formatRs(v)} />
                  <Bar dataKey="amount" name="Collected" fill="#1e293b" />
                </BarChart>
              </ResponsiveContainer>
            </div>

            {data.topProducts?.length > 0 && (
              <div className="chart-card">
                <h3>Top-Selling Products</h3>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={data.topProducts}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="productName" />
                    <YAxis tickFormatter={(v) => compactMoney.format(v)} />
                    <Tooltip formatter={(v) => formatRs(v)} />
                    <Legend />
                    <Bar dataKey="revenue" name="Revenue" fill="#d92632" />
                    <Bar dataKey="grossProfit" name="Profit" fill="#0f766e" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            {data.topCustomers?.length > 0 && (
              <div className="chart-card">
                <h3>Top Customers by Sales</h3>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={data.topCustomers}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="customerName" />
                    <YAxis tickFormatter={(v) => compactMoney.format(v)} />
                    <Tooltip formatter={(v) => formatRs(v)} />
                    <Bar dataKey="totalSales" name="Total Sales" fill="#2563eb" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {periodTab === 'daily' && (
            <div className="catalog-table-wrap">
              <h3>Invoice-wise Details ({data.invoices?.length || 0})</h3>
              <table className="catalog-table report-table">
                <thead>
                  <tr><th>Invoice #</th><th>Customer</th><th>Type</th><th>Employee</th><th>Total</th><th>Credit</th><th>Paid</th><th>Outstanding</th><th>Profit</th></tr>
                </thead>
                <tbody>
                  {!data.invoices?.length ? (
                    <tr><td colSpan="9" className="table-state">No invoices on {data.periodLabel}</td></tr>
                  ) : data.invoices.map((inv) => (
                    <tr key={inv.saleId}>
                      <td><span className="sku-label">{inv.invoiceNo}</span></td>
                      <td>{inv.customerName}</td>
                      <td>{inv.saleType}</td>
                      <td>{inv.employeeName}</td>
                      <td>{formatRs(inv.totalAmount)}</td>
                      <td>{formatRs(inv.creditAmount)}</td>
                      <td>{formatRs(inv.paidAmount)}</td>
                      <td className={Number(inv.outstandingAmount) > 0 ? 'amount-due' : ''}>{formatRs(inv.outstandingAmount)}</td>
                      <td>{formatRs(inv.profitAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data.series?.length > 0 && (
            <div className="catalog-table-wrap">
              <h3>{periodTab === 'yearly' ? '12-Month Breakdown' : 'Daily Breakdown'}</h3>
              <table className="catalog-table report-table">
                <thead>
                  <tr><th>Period</th><th>Invoices</th><th>Total Sales</th><th>Cash Sales</th><th>Credit Sales</th><th>Purchases</th><th>COGS</th><th>Gross Profit</th></tr>
                </thead>
                <tbody>
                  {data.series.map((row) => (
                    <tr key={row.key}>
                      <td><strong>{row.key}</strong></td>
                      <td>{row.invoiceCount}</td>
                      <td>{formatRs(row.totalSales)}</td>
                      <td>{formatRs(row.cashSales)}</td>
                      <td>{formatRs(row.creditSales)}</td>
                      <td>{formatRs(row.purchases)}</td>
                      <td>{formatRs(row.costOfGoodsSold)}</td>
                      <td><strong>{formatRs(row.grossProfit)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="catalog-table-wrap">
            <h3>Customer-wise Sales &amp; Credit ({data.customers?.length || 0})</h3>
            <table className="catalog-table report-table">
              <thead>
                <tr><th>Customer</th><th>Invoices</th><th>Total Sales</th><th>Credit Sales</th><th>Payments Collected</th><th>Outstanding Generated</th></tr>
              </thead>
              <tbody>
                {!data.customers?.length ? (
                  <tr><td colSpan="6" className="table-state">No customer activity in this period</td></tr>
                ) : data.customers.map((c, idx) => (
                  <tr key={`${c.customerId ?? 'guest'}-${idx}`}>
                    <td><strong>{c.customerName}</strong></td>
                    <td>{c.invoiceCount}</td>
                    <td>{formatRs(c.totalSales)}</td>
                    <td>{formatRs(c.creditSales)}</td>
                    <td>{formatRs(c.paymentsCollected)}</td>
                    <td className={Number(c.outstandingGenerated) > 0 ? 'amount-due' : ''}>{formatRs(c.outstandingGenerated)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="catalog-table-wrap">
            <h3>Product-wise Sales &amp; Profit ({data.products?.length || 0})</h3>
            <table className="catalog-table report-table">
              <thead>
                <tr><th>Product</th><th>SKU</th><th>Qty Sold</th><th>Revenue</th><th>COGS</th><th>Gross Profit</th></tr>
              </thead>
              <tbody>
                {!data.products?.length ? (
                  <tr><td colSpan="6" className="table-state">No product sales in this period</td></tr>
                ) : data.products.map((p) => (
                  <tr key={p.productId}>
                    <td><strong>{p.productName}</strong></td>
                    <td><span className="sku-label">{p.sku}</span></td>
                    <td>{p.quantitySold}</td>
                    <td>{formatRs(p.revenue)}</td>
                    <td>{formatRs(p.costOfGoodsSold)}</td>
                    <td><strong>{formatRs(p.grossProfit)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
