import { company } from './company.js'
import { formatLineDiscountDisplay, formatRs } from './discountUtils.js'

const money = (value) => formatRs(value)

const METHOD_LABELS = {
  CASH: 'Cash',
  CARD: 'Card',
  BANK_TRANSFER: 'Bank Transfer',
}

function formatPaymentMethods(invoice) {
  const methods = Array.isArray(invoice.paymentMethods)
    ? [...new Set(invoice.paymentMethods.filter(Boolean))]
    : invoice.paymentMethod
      ? [invoice.paymentMethod]
      : []
  if (methods.length === 0) return ''
  return methods.map((m) => METHOD_LABELS[m] || m).join(', ')
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function resolveLogoUrl() {
  const path = '/evercare-print-logo.jpg'
  if (typeof window !== 'undefined' && window.location?.href) {
    try {
      return new URL(path, window.location.href).href
    } catch {
      return path
    }
  }
  return path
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
  const totalDue = hasPreviousBalance ? (totalAmount + previousBalance) : totalAmount
  const customerPaid = Number(invoice.customerPaidAmount ?? totalPaymentReceived)
  const changeReturned = Number(
    invoice.changeReturned ?? Math.max(0, customerPaid - totalDue),
  )
  const methodLabel = formatPaymentMethods(invoice)
  const customerPaidLabel = methodLabel ? `Customer Paid (${methodLabel})` : 'Customer Paid'
  const customerPhone = String(invoice.customerPhone || '').trim()
  const logoUrl = resolveLogoUrl()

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
        ['Invoice Total', totalAmount, false],
        ['Previous balance', previousBalance, false],
        ['Total due (all balance)', totalAmount + previousBalance, true],
        ['Paid (this invoice)', paidAmount, false],
        ...(previousArrearsPaid > 0 ? [['Previous balance paid', previousArrearsPaid, false]] : []),
        [customerPaidLabel, customerPaid, true],
        ['Balance Due (this invoice)', outstandingAmount, false],
        ['Total remaining balance', totalBalanceAfter, true],
        ['Change Returned', changeReturned, true],
      ]
    : [
        ['Subtotal', invoice.subtotal, false],
        ['Discount', invoice.discountAmount, false],
        ['Invoice Total', totalAmount, true],
        [customerPaidLabel, customerPaid, false],
        ['Balance Due', outstandingAmount, false],
        ['Change Returned', changeReturned, true],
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
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #111827;
      margin: 0;
      padding: 0;
      font-size: 12.5px;
      line-height: 1.4;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      border-bottom: 2px solid #cbd5e1;
      padding-bottom: 12px;
      margin-bottom: 12px;
      page-break-inside: avoid;
    }
    .brand {
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }
    .brand-logo {
      max-height: 60px;
      max-width: 175px;
      width: auto;
      height: auto;
      object-fit: contain;
      display: block;
    }
    .brand-details {
      border-left: 3px solid #d92632;
      padding-left: 10px;
    }
    .brand-title {
      font-size: 18px;
      font-weight: 800;
      letter-spacing: 0.02em;
      margin: 0 0 2px;
    }
    .brand-title .accent { color: #d92632; }
    .meta { color: #475569; font-size: 11.5px; margin: 1.5px 0; }
    .invoice-meta { text-align: right; white-space: nowrap; }
    .invoice-label {
      color: #d92632;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .invoice-no {
      font-size: 16px;
      font-weight: 700;
      margin: 2px 0 4px;
    }
    .customer-box {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px 18px;
      padding: 8px 10px;
      margin-bottom: 12px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      page-break-inside: avoid;
    }
    .customer-box .field {
      font-size: 12.5px;
    }
    .customer-box .field strong {
      color: #334155;
      margin-right: 4px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    .items th {
      text-align: left;
      background: #eff4fa;
      padding: 7px 6px;
      font-size: 11.5px;
      border-bottom: 1px solid #cbd5e1;
    }
    .items th.num {
      text-align: right;
    }
    .items td {
      padding: 6px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
      font-size: 12px;
    }
    .items tr {
      page-break-inside: avoid;
    }
    .num { text-align: right; white-space: nowrap; }
    .totals-wrap {
      margin-top: 14px;
      display: flex;
      justify-content: flex-end;
      page-break-inside: avoid;
    }
    .totals {
      width: 310px;
    }
    .totals td {
      padding: 3.5px 0;
      font-size: 12.5px;
    }
    .totals tr.total-bold td {
      font-weight: 700;
      border-top: 1px solid #cbd5e1;
      padding-top: 5px;
    }
    .footer {
      margin-top: 20px;
      padding-top: 10px;
      border-top: 1px solid #e2e8f0;
      color: #64748b;
      font-size: 11px;
      page-break-inside: avoid;
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand">
      <img class="brand-logo" src="${escapeHtml(logoUrl)}" alt="Evercare Autozone Logo" onerror="this.style.display='none'" />
      <div class="brand-details">
        <div class="brand-title"><span class="accent">Evercare Autozone</span> Pvt Ltd</div>
        <div class="meta">Phone: 0742208220</div>
        <div class="meta">Address: Gohagoda, Katugasthota</div>
      </div>
    </div>
    <div class="invoice-meta">
      <div class="invoice-label">Sales Bill</div>
      <div class="invoice-no">${escapeHtml(invoice.invoiceNo || '')}</div>
      <div class="meta">Date: ${escapeHtml(dateText)}</div>
      ${invoice.paymentDate ? `<div class="meta">Payment date: ${escapeHtml(new Date(invoice.paymentDate).toLocaleString(company.locale))}</div>` : ''}
      <div class="meta">Sale type: ${escapeHtml(invoice.saleType || '')}</div>
    </div>
  </div>

  <div class="customer-box">
    <div class="field"><strong>Customer:</strong> ${escapeHtml(invoice.customerName || 'Walk-in customer')}</div>
    ${customerPhone ? `<div class="field"><strong>Phone:</strong> ${escapeHtml(customerPhone)}</div>` : ''}
  </div>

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
    <div>Evercare Autozone Pvt Ltd · Phone: 0742208220 · Gohagoda, Katugasthota</div>
  </div>
</body>
</html>`
}

export async function printInvoice(invoice) {
  const html = buildInvoicePrintHtml(invoice)
  if (window.evercareDesktop?.printHtml) {
    const result = await window.evercareDesktop.printHtml({
      title: `Invoice ${invoice?.invoiceNo || ''}`.trim(),
      html,
    })
    if (result && !result.ok && !result.canceled) {
      throw new Error(result.message || 'Unable to print invoice.')
    }
    return
  }

  await new Promise((resolve) => {
    const iframe = document.createElement('iframe')
    iframe.style.position = 'fixed'
    iframe.style.right = '0'
    iframe.style.bottom = '0'
    iframe.style.width = '0'
    iframe.style.height = '0'
    iframe.style.border = '0'
    document.body.appendChild(iframe)

    const cleanup = () => {
      window.setTimeout(() => {
        iframe.remove()
        resolve()
      }, 500)
    }

    const doc = iframe.contentWindow?.document
    if (!doc) {
      iframe.remove()
      window.print()
      resolve()
      return
    }

    doc.open()
    doc.write(html)
    doc.close()

    const triggerPrint = () => {
      const imgs = Array.from(doc.images || [])
      Promise.all(
        imgs.map((img) => (
          img.complete
            ? Promise.resolve()
            : new Promise((res) => {
                img.onload = res
                img.onerror = res
                window.setTimeout(res, 1500)
              })
        )),
      ).then(() => {
        iframe.contentWindow.focus()
        iframe.contentWindow.print()
        cleanup()
      })
    }

    if (doc.readyState === 'complete') {
      triggerPrint()
    } else {
      iframe.onload = triggerPrint
    }
  })
}
