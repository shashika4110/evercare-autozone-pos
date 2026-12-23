import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, Download, FileSpreadsheet, Filter, RotateCcw, Search, UsersRound } from 'lucide-react'
import { formatRs } from './discountUtils.js'
import { downloadCreditReportPdf } from './creditReportPdf.js'
import PerformanceReportsSection from './PerformanceReportsSection.jsx'

const REPORT_TYPES = [
  { id: 'all-debtors', label: 'All Debtors' },
  { id: 'monthly', label: 'Monthly Credit' },
  { id: 'by-employee', label: 'Employee-wise Credit' },
  { id: 'by-customer', label: 'Customer-wise Credit' },
  { id: 'date-range', label: 'Date Range Credit' },
  { id: 'balances', label: 'Customer Balances' },
]

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const formatDate = (value) => {
  if (!value) return '—'
  return new Date(value).toLocaleDateString('en-LK', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  })
}

const formatDateTime = (value) => {
  if (!value) return '—'
  return new Date(value).toLocaleString('en-LK', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

export default function ReportsPage({ token, onViewCustomer }) {
  const [reportSection, setReportSection] = useState('performance')
  const [defaultYear] = useState(() => String(new Date().getFullYear()))
  const [defaultMonth] = useState(() => String(new Date().getMonth() + 1))
  const [reportType, setReportType] = useState('all-debtors')
  const [filtersMeta, setFiltersMeta] = useState({ employees: [], customers: [] })

  // Draft filter inputs
  const [search, setSearch] = useState('')
  const [year, setYear] = useState(defaultYear)
  const [month, setMonth] = useState(defaultMonth)
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [employeeId, setEmployeeId] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [customerQuery, setCustomerQuery] = useState('')

  // Applied filters used for fetching
  const [applied, setApplied] = useState({
    search: '',
    year: defaultYear,
    month: defaultMonth,
    fromDate: '',
    toDate: '',
    employeeId: '',
    customerId: '',
  })

  const [balanceReport, setBalanceReport] = useState(null)
  const [creditData, setCreditData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const request = useCallback(async (url) => {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      throw new Error(body.message || body.detail || `Request failed (${response.status})`)
    }
    return response.json()
  }, [token])

  useEffect(() => {
    let active = true
    request('/api/reports/credit/filters')
      .then((meta) => {
        if (!active) return
        setFiltersMeta(meta)
        if (!customerId && meta.customers?.length > 0) {
          const firstDebtor = meta.customers.find((c) => Number(c.outstandingBalance) > 0) || meta.customers[0]
          setCustomerId(String(firstDebtor.id))
          setApplied((prev) => ({ ...prev, customerId: prev.customerId || String(firstDebtor.id) }))
        }
      })
      .catch(() => {})
    return () => { active = false }
  }, [request, customerId])

  const loadActiveReport = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      if (reportType === 'balances') {
        setBalanceReport(await request('/api/reports/customer-balances'))
        return
      }
      if (reportType === 'all-debtors') {
        const params = new URLSearchParams()
        if (applied.search.trim()) params.set('search', applied.search.trim())
        setCreditData(await request(`/api/reports/credit/debtors?${params}`))
        return
      }
      if (reportType === 'monthly') {
        const params = new URLSearchParams()
        params.set('year', applied.year)
        params.set('month', applied.month)
        if (applied.fromDate) params.set('from', applied.fromDate)
        if (applied.toDate) params.set('to', applied.toDate)
        setCreditData(await request(`/api/reports/credit/monthly?${params}`))
        return
      }
      if (reportType === 'by-employee') {
        const params = new URLSearchParams()
        if (applied.employeeId) params.set('employeeId', applied.employeeId)
        if (applied.fromDate) params.set('from', applied.fromDate)
        if (applied.toDate) params.set('to', applied.toDate)
        setCreditData(await request(`/api/reports/credit/by-employee?${params}`))
        return
      }
      if (reportType === 'by-customer') {
        if (!applied.customerId) {
          setCreditData(null)
          return
        }
        const params = new URLSearchParams()
        params.set('customerId', applied.customerId)
        if (applied.fromDate) params.set('from', applied.fromDate)
        if (applied.toDate) params.set('to', applied.toDate)
        setCreditData(await request(`/api/reports/credit/by-customer?${params}`))
        return
      }
      if (reportType === 'date-range') {
        const params = new URLSearchParams()
        if (applied.fromDate) params.set('from', applied.fromDate)
        if (applied.toDate) params.set('to', applied.toDate)
        if (applied.employeeId) params.set('employeeId', applied.employeeId)
        if (applied.customerId) params.set('customerId', applied.customerId)
        setCreditData(await request(`/api/reports/credit/date-range?${params}`))
      }
    } catch (caught) {
      setError(caught.message)
    } finally {
      setLoading(false)
    }
  }, [applied, reportType, request])

  useEffect(() => {
    const timeout = window.setTimeout(loadActiveReport, 0)
    return () => window.clearTimeout(timeout)
  }, [loadActiveReport])

  const applyFilters = (event) => {
    event?.preventDefault()
    setApplied({ search, year, month, fromDate, toDate, employeeId, customerId })
  }

  const clearFilters = () => {
    const firstCustomer = filtersMeta.customers[0] ? String(filtersMeta.customers[0].id) : ''
    setSearch('')
    setYear(defaultYear)
    setMonth(defaultMonth)
    setFromDate('')
    setToDate('')
    setEmployeeId('')
    setCustomerQuery('')
    if (reportType !== 'by-customer') {
      setCustomerId('')
    }
    setApplied({
      search: '',
      year: defaultYear,
      month: defaultMonth,
      fromDate: '',
      toDate: '',
      employeeId: '',
      customerId: reportType === 'by-customer' ? (customerId || firstCustomer) : '',
    })
  }

  const filteredCustomerOptions = useMemo(() => {
    const q = customerQuery.trim().toLowerCase()
    if (!q) return filtersMeta.customers
    return filtersMeta.customers.filter((c) =>
      c.name.toLowerCase().includes(q) || (c.phone || '').toLowerCase().includes(q),
    )
  }, [customerQuery, filtersMeta.customers])

  const balanceCustomers = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query || !balanceReport) return balanceReport?.customers || []
    return balanceReport.customers.filter((customer) =>
      customer.name.toLowerCase().includes(query)
      || (customer.phone || '').toLowerCase().includes(query)
      || String(customer.customerId).includes(query.replace(/^#/, '')),
    )
  }, [balanceReport, search])

  const selectedEmployeeLabel = () => {
    if (!applied.employeeId) return 'All Employees'
    if (applied.employeeId === '-1') return 'Unknown'
    const emp = filtersMeta.employees.find((e) => String(e.id) === applied.employeeId)
    return emp ? (emp.displayName || emp.username) : `Employee #${applied.employeeId}`
  }

  const selectedCustomerLabel = () => {
    if (!applied.customerId) return 'All Customers'
    const cust = filtersMeta.customers.find((c) => String(c.id) === applied.customerId)
    return cust ? `${cust.name}${cust.phone ? ` (${cust.phone})` : ''}` : `Customer #${applied.customerId}`
  }

  const handleDownloadPdf = async () => {
    setError('')
    try {
      if (reportType === 'balances' && balanceReport) {
        await downloadCreditReportPdf({
          title: 'Customer Balance Report',
          filtersSummary: [applied.search ? `Search: ${applied.search}` : 'All Customers'],
          columns: [
            { key: 'name', label: 'Customer', width: 2.2 },
            { key: 'phone', label: 'Phone', width: 1.3 },
            { key: 'totalPurchases', label: 'Total Purchases', width: 1.4, align: 'right', format: 'money' },
            { key: 'totalCreditSales', label: 'Credit Sales', width: 1.4, align: 'right', format: 'money' },
            { key: 'totalPaid', label: 'Paid', width: 1.3, align: 'right', format: 'money' },
            { key: 'outstandingBalance', label: 'Outstanding', width: 1.4, align: 'right', format: 'money' },
          ],
          rows: balanceCustomers,
          totalsSummary: [
            { label: 'Total Credit Sales', amount: balanceReport.totalCreditSales },
            { label: 'Total Payments Received', amount: balanceReport.totalPaymentsReceived },
            { label: 'Grand Total Outstanding', amount: balanceReport.currentOutstandingBalance, bold: true },
          ],
          filenamePrefix: 'customer-balances-report',
        })
        return
      }

      if (reportType === 'all-debtors' && creditData) {
        await downloadCreditReportPdf({
          title: 'All Debtors Report',
          filtersSummary: [applied.search ? `Search: ${applied.search}` : 'All Customers with Outstanding Balance'],
          columns: [
            { key: 'customerName', label: 'Customer Name', width: 2.0 },
            { key: 'phone', label: 'Phone', width: 1.3 },
            { key: 'totalCreditAmount', label: 'Total Credit', width: 1.4, align: 'right', format: 'money' },
            { key: 'totalPayments', label: 'Total Paid', width: 1.4, align: 'right', format: 'money' },
            { key: 'outstandingBalance', label: 'Outstanding', width: 1.5, align: 'right', format: 'money' },
            { key: 'oldestUnpaidInvoiceDate', label: 'Oldest Unpaid', width: 1.3, format: 'date' },
            { key: 'daysOverdue', label: 'Days Overdue', width: 1.0, align: 'right' },
          ],
          rows: creditData.rows || [],
          totalsSummary: [
            { label: 'Total Credit Amount', amount: creditData.totalCreditAmount },
            { label: 'Total Payments', amount: creditData.totalPayments },
            { label: 'Grand Total Outstanding', amount: creditData.totalOutstanding, bold: true },
          ],
          filenamePrefix: 'all-debtors-report',
        })
        return
      }

      if (reportType === 'monthly' && creditData) {
        const monthTitle = `${MONTH_NAMES[Number(applied.month) - 1] || applied.month} ${applied.year}`
        await downloadCreditReportPdf({
          title: `Monthly Credit Report (${monthTitle})`,
          filtersSummary: [
            `Month: ${monthTitle}`,
            applied.fromDate ? `From: ${applied.fromDate}` : null,
            applied.toDate ? `To: ${applied.toDate}` : null,
          ].filter(Boolean),
          columns: [
            { key: 'monthLabel', label: 'Month', width: 0.9 },
            { key: 'invoiceNo', label: 'Invoice #', width: 1.5 },
            { key: 'customerName', label: 'Customer', width: 1.8 },
            { key: 'employeeName', label: 'Employee', width: 1.4 },
            { key: 'creditAmount', label: 'Credit Amount', width: 1.4, align: 'right', format: 'money' },
            { key: 'amountPaid', label: 'Amount Paid', width: 1.4, align: 'right', format: 'money' },
            { key: 'outstandingAmount', label: 'Outstanding', width: 1.4, align: 'right', format: 'money' },
          ],
          rows: creditData.rows || [],
          totalsSummary: [
            { label: 'Period Credit Created', amount: creditData.totalCreditCreated },
            { label: 'Period Amount Paid', amount: creditData.totalPaid },
            { label: 'Period Credit Outstanding', amount: creditData.totalOutstandingFromPeriod },
            { label: 'Current Total Customer Outstanding', amount: creditData.currentTotalCustomerOutstanding, bold: true },
          ],
          filenamePrefix: `monthly-credit-${applied.year}-${applied.month}`,
        })
        return
      }

      if (reportType === 'by-employee' && creditData) {
        await downloadCreditReportPdf({
          title: 'Employee-wise Credit Report',
          filtersSummary: [
            `Employee: ${selectedEmployeeLabel()}`,
            applied.fromDate ? `From: ${applied.fromDate}` : null,
            applied.toDate ? `To: ${applied.toDate}` : null,
          ].filter(Boolean),
          columns: [
            { key: 'employeeName', label: 'Employee', width: 1.4 },
            { key: 'invoiceNo', label: 'Invoice #', width: 1.5 },
            { key: 'invoiceDate', label: 'Invoice Date', width: 1.2, format: 'date' },
            { key: 'customerName', label: 'Customer', width: 1.8 },
            { key: 'creditAmount', label: 'Credit Amount', width: 1.4, align: 'right', format: 'money' },
            { key: 'amountPaid', label: 'Payments Received', width: 1.4, align: 'right', format: 'money' },
            { key: 'outstandingAmount', label: 'Outstanding', width: 1.4, align: 'right', format: 'money' },
          ],
          rows: creditData.rows || [],
          subtotalsSection: {
            title: 'Employee-wise Subtotals',
            rows: (creditData.subtotals || []).map((sub) => ({
              label: `${sub.employeeName} (${sub.invoiceCount} invoices)`,
              value: `Credit: ${formatRs(sub.totalCreditAmount)}  |  Paid: ${formatRs(sub.totalPaymentsReceived)}  |  Outstanding: ${formatRs(sub.totalOutstandingBalance)}`,
            })),
          },
          totalsSummary: [
            { label: 'Grand Total Credit', amount: creditData.grandTotalCredit },
            { label: 'Grand Total Payments Received', amount: creditData.grandTotalPaid },
            { label: 'Grand Total Outstanding', amount: creditData.grandTotalOutstanding, bold: true },
          ],
          filenamePrefix: 'employee-credit-report',
        })
        return
      }

      if (reportType === 'by-customer' && creditData) {
        const flatRows = (creditData.invoices || []).map((inv) => ({
          ...inv,
          paymentDatesSummary: inv.payments?.length
            ? inv.payments.map((p) => `${formatDate(p.paymentDate)} (${formatRs(p.amount)})`).join('; ')
            : 'No payments',
        }))
        await downloadCreditReportPdf({
          title: `Customer-wise Credit Report — ${creditData.customerName}`,
          filtersSummary: [
            `Customer: ${creditData.customerName}${creditData.phone ? ` (${creditData.phone})` : ''}`,
            applied.fromDate ? `From: ${applied.fromDate}` : null,
            applied.toDate ? `To: ${applied.toDate}` : null,
          ].filter(Boolean),
          columns: [
            { key: 'invoiceDate', label: 'Invoice Date', width: 1.1, format: 'date' },
            { key: 'invoiceNo', label: 'Invoice #', width: 1.4 },
            { key: 'originalInvoiceAmount', label: 'Invoice Amt', width: 1.3, align: 'right', format: 'money' },
            { key: 'creditAmount', label: 'Credit Amt', width: 1.3, align: 'right', format: 'money' },
            { key: 'paymentDatesSummary', label: 'Partial Payments (Date & Amt)', width: 2.3 },
            { key: 'amountPaid', label: 'Total Paid', width: 1.2, align: 'right', format: 'money' },
            { key: 'outstandingBalance', label: 'Outstanding', width: 1.3, align: 'right', format: 'money' },
          ],
          rows: flatRows,
          totalsSummary: [
            { label: 'Total Original Invoice Amount', amount: creditData.totalOriginalInvoiceAmount },
            { label: 'Total Credit Amount', amount: creditData.totalCreditAmount },
            { label: 'Total Payments', amount: creditData.totalPaidAmount },
            { label: 'Current Total Outstanding (Ledger)', amount: creditData.currentTotalOutstanding, bold: true },
          ],
          filenamePrefix: `customer-credit-${creditData.customerId}`,
        })
        return
      }

      if (reportType === 'date-range' && creditData) {
        await downloadCreditReportPdf({
          title: 'Date Range Credit Report',
          filtersSummary: [
            applied.fromDate ? `From: ${applied.fromDate}` : 'From: Beginning',
            applied.toDate ? `To: ${applied.toDate}` : 'To: Today',
            `Employee: ${selectedEmployeeLabel()}`,
            `Customer: ${selectedCustomerLabel()}`,
          ],
          columns: [
            { key: 'invoiceDate', label: 'Invoice Date', width: 1.2, format: 'date' },
            { key: 'invoiceNo', label: 'Invoice #', width: 1.5 },
            { key: 'customerName', label: 'Customer', width: 1.8 },
            { key: 'employeeName', label: 'Employee', width: 1.4 },
            { key: 'creditAmount', label: 'Credit Amount', width: 1.4, align: 'right', format: 'money' },
            { key: 'amountPaid', label: 'Amount Paid', width: 1.4, align: 'right', format: 'money' },
            { key: 'outstandingAmount', label: 'Outstanding', width: 1.4, align: 'right', format: 'money' },
          ],
          rows: creditData.rows || [],
          totalsSummary: [
            { label: 'Filtered Credit Amount', amount: creditData.totalCreditAmount },
            { label: 'Filtered Paid Amount', amount: creditData.totalPaidAmount },
            { label: 'Filtered Outstanding', amount: creditData.totalOutstandingAmount },
            { label: 'Current Total Customer Outstanding', amount: creditData.currentTotalCustomerOutstanding, bold: true },
          ],
          filenamePrefix: 'date-range-credit-report',
        })
      }
    } catch (caught) {
      setError(caught.message)
    }
  }

  const summaryCards = useMemo(() => {
    if (reportType === 'balances' && balanceReport) {
      return [
        { label: 'Total credit sales', value: balanceReport.totalCreditSales },
        { label: 'Payments received', value: balanceReport.totalPaymentsReceived },
        { label: 'Current outstanding', value: balanceReport.currentOutstandingBalance, due: true },
      ]
    }
    if (reportType === 'all-debtors' && creditData) {
      return [
        { label: 'Total credit amount', value: creditData.totalCreditAmount },
        { label: 'Total payments', value: creditData.totalPayments },
        { label: 'Total outstanding', value: creditData.totalOutstanding, due: true },
      ]
    }
    if (reportType === 'monthly' && creditData) {
      return [
        { label: 'Period credit created', value: creditData.totalCreditCreated },
        { label: 'Period payments', value: creditData.totalPaid },
        { label: 'Period credit outstanding', value: creditData.totalOutstandingFromPeriod, due: true },
        { label: 'Total customer debt today', value: creditData.currentTotalCustomerOutstanding, due: true },
      ]
    }
    if (reportType === 'by-employee' && creditData) {
      return [
        { label: 'Grand total credit', value: creditData.grandTotalCredit },
        { label: 'Grand total paid', value: creditData.grandTotalPaid },
        { label: 'Grand total outstanding', value: creditData.grandTotalOutstanding, due: true },
      ]
    }
    if (reportType === 'by-customer' && creditData) {
      return [
        { label: 'Total credit amount', value: creditData.totalCreditAmount },
        { label: 'Total paid amount', value: creditData.totalPaidAmount },
        { label: 'Current total outstanding', value: creditData.currentTotalOutstanding, due: true },
      ]
    }
    if (reportType === 'date-range' && creditData) {
      return [
        { label: 'Filtered credit amount', value: creditData.totalCreditAmount },
        { label: 'Filtered paid amount', value: creditData.totalPaidAmount },
        { label: 'Filtered outstanding', value: creditData.totalOutstandingAmount, due: true },
        { label: 'Total customer debt today', value: creditData.currentTotalCustomerOutstanding, due: true },
      ]
    }
    return []
  }, [balanceReport, creditData, reportType])

  return (
    <section className="dashboard report-page">
      <div className="page-heading product-heading">
        <div>
          <span className="eyebrow">Owner reports</span>
          <h1>{reportSection === 'performance' ? 'Daily, Monthly & Yearly Reports' : 'Customer Credit & Balance Reports'}</h1>
          <p>
            {reportSection === 'performance'
              ? 'Analyze daily, monthly, and yearly sales, profit, collections, purchases, returns, and trends.'
              : 'Analyze debtors, monthly credit sales, employee-wise credit, customer payment history, and custom date ranges.'}
          </p>
        </div>
        <div className="report-section-switch">
          <button
            type="button"
            className={reportSection === 'performance' ? 'primary-button' : 'secondary-button'}
            onClick={() => setReportSection('performance')}
          >
            Daily / Monthly / Yearly
          </button>
          <button
            type="button"
            className={reportSection === 'credit' ? 'primary-button' : 'secondary-button'}
            onClick={() => setReportSection('credit')}
          >
            Customer Credit Reports
          </button>
          {reportSection === 'credit' && (
            <button
              type="button"
              className="primary-button"
              onClick={handleDownloadPdf}
              disabled={loading || (reportType !== 'balances' && !creditData)}
            >
              <Download size={17} /> Download PDF
            </button>
          )}
        </div>
      </div>

      {reportSection === 'performance' ? (
        <PerformanceReportsSection token={token} />
      ) : (
        <>

      <div className="report-type-tabs" role="tablist" aria-label="Report types">
        {REPORT_TYPES.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={reportType === tab.id}
            className={reportType === tab.id ? 'report-tab active' : 'report-tab'}
            onClick={() => {
              setReportType(tab.id)
              if (tab.id === 'by-customer' && !customerId && filtersMeta.customers.length > 0) {
                const firstId = String(filtersMeta.customers[0].id)
                setCustomerId(firstId)
                setApplied((prev) => ({ ...prev, customerId: firstId }))
              }
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && <div className="error-message"><AlertCircle size={17} />{error}</div>}

      <form className="report-filter-bar" onSubmit={applyFilters}>
        {(reportType === 'all-debtors' || reportType === 'balances') && (
          <label className="report-filter-field wide">
            <span>Search customer</span>
            <div className="catalog-search">
              <Search size={16} />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Name, phone, or customer ID"
              />
            </div>
          </label>
        )}

        {reportType === 'monthly' && (
          <>
            <label className="report-filter-field">
              <span>Year</span>
              <input
                type="number"
                min="2000"
                max="2100"
                value={year}
                onChange={(event) => setYear(event.target.value)}
              />
            </label>
            <label className="report-filter-field">
              <span>Month</span>
              <select value={month} onChange={(event) => setMonth(event.target.value)}>
                {MONTH_NAMES.map((name, idx) => (
                  <option key={name} value={String(idx + 1)}>{name}</option>
                ))}
              </select>
            </label>
          </>
        )}

        {(reportType === 'monthly' || reportType === 'by-employee' || reportType === 'by-customer' || reportType === 'date-range') && (
          <>
            <label className="report-filter-field">
              <span>From date</span>
              <input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} />
            </label>
            <label className="report-filter-field">
              <span>To date</span>
              <input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} />
            </label>
          </>
        )}

        {(reportType === 'by-employee' || reportType === 'date-range') && (
          <label className="report-filter-field">
            <span>Employee</span>
            <select value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}>
              <option value="">All Employees</option>
              <option value="-1">Unknown (Historical)</option>
              {filtersMeta.employees.map((emp) => (
                <option key={emp.id} value={String(emp.id)}>
                  {emp.displayName ? `${emp.displayName} (${emp.username})` : emp.username}
                </option>
              ))}
            </select>
          </label>
        )}

        {(reportType === 'by-customer' || reportType === 'date-range') && (
          <>
            <label className="report-filter-field">
              <span>Filter customer list</span>
              <input
                value={customerQuery}
                onChange={(event) => setCustomerQuery(event.target.value)}
                placeholder="Type name or phone..."
              />
            </label>
            <label className="report-filter-field">
              <span>Customer</span>
              <select
                value={customerId}
                onChange={(event) => setCustomerId(event.target.value)}
                required={reportType === 'by-customer'}
              >
                {reportType === 'date-range' && <option value="">All Customers</option>}
                {filteredCustomerOptions.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}{c.phone ? ` · ${c.phone}` : ''}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}

        <div className="report-filter-actions">
          <button type="submit" className="primary-button">
            <Filter size={15} /> Apply Filters
          </button>
          <button type="button" className="secondary-button" onClick={clearFilters}>
            <RotateCcw size={15} /> Clear Filters
          </button>
        </div>
      </form>

      {summaryCards.length > 0 && (
        <div className="metric-grid report-metrics">
          {summaryCards.map((card) => (
            <article key={card.label}>
              <span>{card.label}</span>
              <strong className={card.due && Number(card.value) > 0 ? 'amount-due' : ''}>
                {formatRs(card.value)}
              </strong>
            </article>
          ))}
        </div>
      )}

      {reportType === 'all-debtors' && (
        <div className="catalog-table-wrap">
          <table className="catalog-table report-table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Phone</th>
                <th>Total Credit</th>
                <th>Total Payments</th>
                <th>Outstanding Balance</th>
                <th>Oldest Unpaid Date</th>
                <th>Days Overdue</th>
                <th aria-label="Account" />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="8" className="table-state">Loading debtors report...</td></tr>
              ) : !creditData?.rows?.length ? (
                <tr><td colSpan="8" className="table-state"><UsersRound size={28} /><strong>No customers with outstanding credit</strong></td></tr>
              ) : (
                <>
                  {creditData.rows.map((row) => (
                    <tr key={row.customerId}>
                      <td><div className="product-name">{row.customerName}</div><div className="product-subtext">ID #{row.customerId}</div></td>
                      <td>{row.phone || '—'}</td>
                      <td>{formatRs(row.totalCreditAmount)}</td>
                      <td>{formatRs(row.totalPayments)}</td>
                      <td className="amount-due"><strong>{formatRs(row.outstandingBalance)}</strong></td>
                      <td>{formatDate(row.oldestUnpaidInvoiceDate)}</td>
                      <td>
                        <span className={row.daysOverdue >= 60 ? 'stock-badge low' : 'stock-badge'}>
                          {row.daysOverdue} days
                        </span>
                      </td>
                      <td>
                        <button className="adjust-button" type="button" onClick={() => onViewCustomer(row.customerId)}>
                          View account
                        </button>
                      </td>
                    </tr>
                  ))}
                  <tr className="report-total-row">
                    <td colSpan="2"><strong>Total Outstanding</strong></td>
                    <td><strong>{formatRs(creditData.totalCreditAmount)}</strong></td>
                    <td><strong>{formatRs(creditData.totalPayments)}</strong></td>
                    <td className="amount-due"><strong>{formatRs(creditData.totalOutstanding)}</strong></td>
                    <td colSpan="3" />
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      )}

      {reportType === 'monthly' && (
        <div className="catalog-table-wrap">
          <table className="catalog-table report-table">
            <thead>
              <tr>
                <th>Month</th>
                <th>Invoice #</th>
                <th>Invoice Date</th>
                <th>Customer</th>
                <th>Employee</th>
                <th>Credit Amount</th>
                <th>Amount Paid</th>
                <th>Outstanding</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="8" className="table-state">Loading monthly credit report...</td></tr>
              ) : !creditData?.rows?.length ? (
                <tr><td colSpan="8" className="table-state"><FileSpreadsheet size={28} /><strong>No credit sales in this period</strong></td></tr>
              ) : (
                <>
                  {creditData.rows.map((row) => (
                    <tr key={row.saleId}>
                      <td>{row.monthLabel}</td>
                      <td><span className="sku-label">{row.invoiceNo}</span></td>
                      <td>{formatDate(row.invoiceDate)}</td>
                      <td>{row.customerName}</td>
                      <td>{row.employeeName}</td>
                      <td>{formatRs(row.creditAmount)}</td>
                      <td>{formatRs(row.amountPaid)}</td>
                      <td className={Number(row.outstandingAmount) > 0 ? 'amount-due' : ''}>
                        <strong>{formatRs(row.outstandingAmount)}</strong>
                      </td>
                    </tr>
                  ))}
                  <tr className="report-total-row">
                    <td colSpan="5"><strong>Monthly Totals</strong></td>
                    <td><strong>{formatRs(creditData.totalCreditCreated)}</strong></td>
                    <td><strong>{formatRs(creditData.totalPaid)}</strong></td>
                    <td className="amount-due"><strong>{formatRs(creditData.totalOutstandingFromPeriod)}</strong></td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      )}

      {reportType === 'by-employee' && (
        <>
          {creditData?.subtotals?.length > 0 && (
            <div className="catalog-table-wrap">
              <table className="catalog-table report-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Credit Invoices</th>
                    <th>Total Credit Amount</th>
                    <th>Payments Received</th>
                    <th>Outstanding Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {creditData.subtotals.map((sub) => (
                    <tr key={sub.employeeName}>
                      <td><strong>{sub.employeeName}</strong></td>
                      <td>{sub.invoiceCount}</td>
                      <td>{formatRs(sub.totalCreditAmount)}</td>
                      <td>{formatRs(sub.totalPaymentsReceived)}</td>
                      <td className={Number(sub.totalOutstandingBalance) > 0 ? 'amount-due' : ''}>
                        <strong>{formatRs(sub.totalOutstandingBalance)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="catalog-table-wrap">
            <table className="catalog-table report-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Invoice #</th>
                  <th>Invoice Date</th>
                  <th>Customer</th>
                  <th>Credit Amount</th>
                  <th>Payments Received</th>
                  <th>Outstanding Balance</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan="7" className="table-state">Loading employee credit report...</td></tr>
                ) : !creditData?.rows?.length ? (
                  <tr><td colSpan="7" className="table-state"><FileSpreadsheet size={28} /><strong>No credit invoices match these filters</strong></td></tr>
                ) : (
                  <>
                    {creditData.rows.map((row) => (
                      <tr key={row.saleId}>
                        <td>{row.employeeName}</td>
                        <td><span className="sku-label">{row.invoiceNo}</span></td>
                        <td>{formatDate(row.invoiceDate)}</td>
                        <td>{row.customerName}</td>
                        <td>{formatRs(row.creditAmount)}</td>
                        <td>{formatRs(row.amountPaid)}</td>
                        <td className={Number(row.outstandingAmount) > 0 ? 'amount-due' : ''}>
                          <strong>{formatRs(row.outstandingAmount)}</strong>
                        </td>
                      </tr>
                    ))}
                    <tr className="report-total-row">
                      <td colSpan="4"><strong>Grand Total</strong></td>
                      <td><strong>{formatRs(creditData.grandTotalCredit)}</strong></td>
                      <td><strong>{formatRs(creditData.grandTotalPaid)}</strong></td>
                      <td className="amount-due"><strong>{formatRs(creditData.grandTotalOutstanding)}</strong></td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {reportType === 'by-customer' && (
        <div className="catalog-table-wrap">
          <table className="catalog-table report-table">
            <thead>
              <tr>
                <th>Invoice Date</th>
                <th>Invoice #</th>
                <th>Original Invoice Amt</th>
                <th>Credit Amount</th>
                <th>Partial Payment History</th>
                <th>Total Paid</th>
                <th>Outstanding Balance</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="7" className="table-state">Loading customer credit history...</td></tr>
              ) : !creditData?.invoices?.length ? (
                <tr><td colSpan="7" className="table-state"><FileSpreadsheet size={28} /><strong>No credit invoices found for this customer</strong></td></tr>
              ) : (
                <>
                  {creditData.invoices.map((inv) => (
                    <Fragment key={inv.saleId}>
                      <tr>
                        <td>{formatDate(inv.invoiceDate)}</td>
                        <td>
                          <span className="sku-label">{inv.invoiceNo}</span>
                          <div className="product-subtext">By: {inv.employeeName} · {inv.status}</div>
                        </td>
                        <td>{formatRs(inv.originalInvoiceAmount)}</td>
                        <td>{formatRs(inv.creditAmount)}</td>
                        <td>
                          {inv.payments?.length > 0 ? (
                            <ul className="payment-history-list">
                              {inv.payments.map((p) => (
                                <li key={p.paymentId}>
                                  <span>{formatDateTime(p.paymentDate)}</span>
                                  <strong>{formatRs(p.amount)}</strong>
                                  <small>({p.method})</small>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <span className="product-subtext">No payments yet</span>
                          )}
                        </td>
                        <td>{formatRs(inv.amountPaid)}</td>
                        <td className={Number(inv.outstandingBalance) > 0 ? 'amount-due' : ''}>
                          <strong>{formatRs(inv.outstandingBalance)}</strong>
                        </td>
                      </tr>
                    </Fragment>
                  ))}
                  <tr className="report-total-row">
                    <td colSpan="2"><strong>Totals (Current Ledger Outstanding: {formatRs(creditData.currentTotalOutstanding)})</strong></td>
                    <td><strong>{formatRs(creditData.totalOriginalInvoiceAmount)}</strong></td>
                    <td><strong>{formatRs(creditData.totalCreditAmount)}</strong></td>
                    <td />
                    <td><strong>{formatRs(creditData.totalPaidAmount)}</strong></td>
                    <td className="amount-due"><strong>{formatRs(creditData.totalInvoiceOutstanding)}</strong></td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      )}

      {reportType === 'date-range' && (
        <div className="catalog-table-wrap">
          <table className="catalog-table report-table">
            <thead>
              <tr>
                <th>Invoice Date</th>
                <th>Invoice #</th>
                <th>Customer</th>
                <th>Employee</th>
                <th>Original Amt</th>
                <th>Credit Amount</th>
                <th>Amount Paid</th>
                <th>Outstanding</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="8" className="table-state">Loading date range credit report...</td></tr>
              ) : !creditData?.rows?.length ? (
                <tr><td colSpan="8" className="table-state"><FileSpreadsheet size={28} /><strong>No credit invoices match these filters</strong></td></tr>
              ) : (
                <>
                  {creditData.rows.map((row) => (
                    <tr key={row.saleId}>
                      <td>{formatDate(row.invoiceDate)}</td>
                      <td><span className="sku-label">{row.invoiceNo}</span></td>
                      <td>{row.customerName}</td>
                      <td>{row.employeeName}</td>
                      <td>{formatRs(row.originalInvoiceAmount)}</td>
                      <td>{formatRs(row.creditAmount)}</td>
                      <td>{formatRs(row.amountPaid)}</td>
                      <td className={Number(row.outstandingAmount) > 0 ? 'amount-due' : ''}>
                        <strong>{formatRs(row.outstandingAmount)}</strong>
                      </td>
                    </tr>
                  ))}
                  <tr className="report-total-row">
                    <td colSpan="5"><strong>Filtered Totals</strong></td>
                    <td><strong>{formatRs(creditData.totalCreditAmount)}</strong></td>
                    <td><strong>{formatRs(creditData.totalPaidAmount)}</strong></td>
                    <td className="amount-due"><strong>{formatRs(creditData.totalOutstandingAmount)}</strong></td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      )}

      {reportType === 'balances' && (
        <div className="catalog-table-wrap">
          <table className="catalog-table report-table">
            <thead>
              <tr><th>Customer</th><th>Phone</th><th>Total purchases</th><th>Credit sales</th><th>Paid</th><th>Outstanding</th><th>Account</th></tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="7" className="table-state">Loading customer balances...</td></tr>
              ) : balanceCustomers.length === 0 ? (
                <tr><td colSpan="7" className="table-state"><UsersRound size={28} /><strong>No customer accounts found</strong></td></tr>
              ) : balanceCustomers.map((customer) => (
                <tr key={customer.customerId}>
                  <td><div className="product-name">{customer.name}</div><div className="product-subtext">ID #{customer.customerId}</div></td>
                  <td>{customer.phone || '—'}</td>
                  <td>{formatRs(customer.totalPurchases)}</td>
                  <td>{formatRs(customer.totalCreditSales)}</td>
                  <td>{formatRs(customer.totalPaid)}</td>
                  <td className={Number(customer.outstandingBalance) > 0 ? 'amount-due' : ''}>
                    {formatRs(customer.outstandingBalance)}
                  </td>
                  <td><button className="adjust-button" type="button" onClick={() => onViewCustomer(customer.customerId)}>View account</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
        </>
      )}
    </section>
  )
}
