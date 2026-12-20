import { company } from './company.js'
import { formatLineDiscountDisplay, formatRs } from './discountUtils.js'

const money = (value) => formatRs(value)

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export function buildInvoicePrintHtml(invoice) {
  const totalAmount = Number(invoice.totalAmount || 0)
  const paidAmount = Number(invoice.paidAmount || 0)
  const outstandingAmount = Number(invoice.outstandingAmount || 0)
  const previousBalance = Number(invoice.previousBalance || 0)
  const previousArrearsPaid = Number(invoice.previousArrearsPaid || 0)
  const totalPaymentReceived = Number(
    invoice.totalPaymentReceived ?? (paidAmount + previousArrearsPaid),
  )
  const totalBalanceAfter = Number(
    invoice.totalBalanceAfter ?? Math.max(0, previousBalance - previousArrearsPaid + outstandingAmount),
  )
  const hasPreviousBalance = previousBalance > 0 || previousArrearsPaid > 0

  const rows = (invoice.items || []).map((item) => {
    const discountText = formatLineDiscountDisplay(item.discountPercentage ?? 0, item.unitDiscountAmount ?? 0)
    const finalUnitPrice = item.finalUnitPrice ?? item.unitPrice
    return `
    <tr>
      <td>${escapeHtml(item.productName || '')}</td>
      <td class="num">${escapeHtml(item.quantity)}</td>
      <td class="num">${escapeHtml(money(item.unitPrice))}</td>
      <td class="num">${escapeHtml(discountText)}</td>
      <td class="num">${escapeHtml(money(finalUnitPrice))}</td>
      <td class="num">${escapeHtml(money(item.lineTotal))}</td>
    </tr>
  `
  }).join('')

  const totals = hasPreviousBalance
    ? [
        ['Subtotal', invoice.subtotal, false],
        ['Discount', invoice.discountAmount, false],
        ['Invoice total', totalAmount, false],
        ['Previous balance', previousBalance, false],
        ['Total due (all balance)', totalAmount + previousBalance, true],
        ['Paid (this invoice)', paidAmount, false],
        ...(previousArrearsPaid > 0 ? [['Previous balance paid', previousArrearsPaid, false]] : []),
        ['Total received', totalPaymentReceived, true],
        ['This invoice balance', outstandingAmount, false],
        ['Total remaining balance', totalBalanceAfter, true],
      ]
    : [
        ['Subtotal', invoice.subtotal, false],
        ['Discount', invoice.discountAmount, false],
        ['Total', totalAmount, true],
        ['Paid', paidAmount, false],
        ['Outstanding', outstandingAmount, false],
      ]

  const totalRows = totals.map(([label, amount, bold]) => `
    <tr class="${bold ? 'total-bold' : ''}">
      <td>${escapeHtml(label)}</td>
      <td class="num">${escapeHtml(money(amount))}</td>
    </tr>
  `).join('')

  const dateText = invoice.createdAt
    ? new Date(invoice.createdAt).toLocaleString(company.locale)
    : new Date().toLocaleString(company.locale)

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Invoice ${escapeHtml(invoice.invoiceNo || '')}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #111827;
      margin: 0;
      padding: 0;
      font-size: 13px;
      line-height: 1.45;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 1px solid #cbd5e1;
      padding-bottom: 14px;
      margin-bottom: 16px;
    }
    .brand {
      border-left: 4px solid #d92632;
      padding-left: 12px;
    }
    .brand-title {
      font-size: 20px;
      font-weight: 800;
      letter-spacing: 0.02em;
      margin: 0 0 4px;
    }
    .brand-title .accent { color: #d92632; }
    .meta { color: #475569; font-size: 12px; margin: 2px 0; }
    .invoice-meta { text-align: right; }
    .invoice-label {
      color: #d92632;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .invoice-no {
      font-size: 17px;
      font-weight: 700;
      margin: 2px 0 6px;
    }
    .customer {
      font-weight: 700;
      margin-bottom: 14px;
      font-size: 13.5px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    .items th {
      background: #eff4fa;
      text-align: left;
      padding: 8px 10px;
      font-size: 12px;
      border-bottom: 1px solid #cbd5e1;
    }
    .items td {
      padding: 8px 10px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
    }
    .num { text-align: right; white-space: nowrap; }
    .totals-wrap {
      margin-top: 16px;
      display: flex;
      justify-content: flex-end;
    }
    .totals {
      width: 300px;
    }
    .totals td {
      padding: 4px 0;
      font-size: 13px;
    }
    .totals tr.total-bold td {
      font-weight: 700;
      border-top: 1px solid #cbd5e1;
      padding-top: 6px;
    }
    .footer {
      margin-top: 28px;
      padding-top: 12px;
      border-top: 1px solid #e2e8f0;
      color: #64748b;
      font-size: 11.5px;
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand">
      <div class="brand-title"><span class="accent">EVERCARE</span> AUTOZONE</div>
      <div class="meta">${escapeHtml(company.legalName)}</div>
      <div class="meta">${escapeHtml(company.address)}, ${escapeHtml(company.country)}</div>
      <div class="meta">Phone: ${escapeHtml(company.phone)} · Email: ${escapeHtml(company.email)}</div>
    </div>
    <div class="invoice-meta">
      <div class="invoice-label">Invoice</div>
      <div class="invoice-no">${escapeHtml(invoice.invoiceNo || '')}</div>
      <div class="meta">Date: ${escapeHtml(dateText)}</div>
      ${invoice.paymentDate ? `<div class="meta">Payment date: ${escapeHtml(new Date(invoice.paymentDate).toLocaleString(company.locale))}</div>` : ''}
      <div class="meta">Sale type: ${escapeHtml(invoice.saleType || '')}</div>
    </div>
  </div>

  <div class="customer">Customer: ${escapeHtml(invoice.customerName || 'Walk-in customer')}</div>

  <table class="items">
    <thead>
      <tr>
        <th>Product</th>
        <th class="num">Qty</th>
        <th class="num">Orig. Price</th>
        <th class="num">Discount</th>
        <th class="num">Final Price</th>
        <th class="num">Line Total</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>

  <div class="totals-wrap">
    <table class="totals">
      <tbody>
        ${totalRows}
      </tbody>
    </table>
  </div>

  <div class="footer">
    <div>Thank you for your business.</div>
    <div>${escapeHtml(company.legalName)} · ${escapeHtml(company.phone)} · ${escapeHtml(company.address)}, ${escapeHtml(company.country)}</div>
  </div>
</body>
</html>`
}

export async function printInvoice(invoice) {
  if (window.evercareDesktop?.printHtml) {
    const html = buildInvoicePrintHtml(invoice)
    const result = await window.evercareDesktop.printHtml({
      title: `Invoice ${invoice?.invoiceNo || ''}`.trim(),
      html,
    })
    if (result && !result.ok && !result.canceled) {
      throw new Error(result.message || 'Unable to print invoice.')
    }
    return
  }
  window.print()
}
