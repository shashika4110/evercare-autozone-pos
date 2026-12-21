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

export async function downloadInvoicePdf(invoice) {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF()
  const pageWidth = pdf.internal.pageSize.getWidth()
  const margin = 16
  let y = 16

  pdf.setProperties({
    title: `Invoice ${invoice.invoiceNo}`,
    author: company.legalName,
    subject: `Invoice from ${company.legalName}`,
  })

  // Clean print-friendly brand header (replaces dark promotional banner image)
  pdf.setFillColor(217, 38, 50)
  pdf.rect(margin, y - 4, 2.2, 22, 'F')

  const brandX = margin + 5.5
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(17)
  pdf.setTextColor(217, 38, 50)
  pdf.text('EVERCARE ', brandX, y + 1)
  const brandLeadWidth = pdf.getTextWidth('EVERCARE ')
  pdf.setTextColor(17, 24, 39)
  pdf.text('AUTOZONE', brandX + brandLeadWidth, y + 1)

  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(9)
  pdf.setTextColor(217, 38, 50)
  pdf.text('INVOICE', pageWidth - margin, y - 2, { align: 'right' })

  pdf.setFontSize(13)
  pdf.setTextColor(17, 24, 39)
  pdf.text(String(invoice.invoiceNo || ''), pageWidth - margin, y + 4, { align: 'right' })

  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(9.5)
  pdf.setTextColor(71, 85, 105)
  pdf.text(company.legalName, brandX, y + 7)
  pdf.text(`${company.address}, ${company.country}`, brandX, y + 12)
  pdf.text(`Phone: ${company.phone}  ·  Email: ${company.email}`, brandX, y + 17)

  pdf.text(`Date: ${new Date(invoice.createdAt).toLocaleString(company.locale)}`, pageWidth - margin, y + 11, { align: 'right' })
  if (invoice.paymentDate) {
    pdf.text(`Payment date: ${new Date(invoice.paymentDate).toLocaleString(company.locale)}`, pageWidth - margin, y + 16, { align: 'right' })
    pdf.text(`Sale type: ${invoice.saleType}`, pageWidth - margin, y + 21, { align: 'right' })
  } else {
    pdf.text(`Sale type: ${invoice.saleType}`, pageWidth - margin, y + 16, { align: 'right' })
  }

  y += 24
  pdf.setDrawColor(210, 220, 232)
  pdf.line(margin, y, pageWidth - margin, y)
  y += 8

  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(10)
  pdf.setTextColor(17, 24, 39)
  pdf.text(`Customer: ${invoice.customerName || 'Walk-in customer'}`, margin, y)
  y += 9

  const drawTableHeader = () => {
    pdf.setFillColor(239, 244, 250)
    pdf.rect(margin, y - 5, pageWidth - margin * 2, 9, 'F')
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(8.5)
    pdf.setTextColor(17, 24, 39)
    pdf.text('Product', margin + 2, y)
    pdf.text('Qty', 82, y, { align: 'right' })
    pdf.text('Orig. Price', 110, y, { align: 'right' })
    pdf.text('Discount', 142, y, { align: 'right' })
    pdf.text('Final Price', 167, y, { align: 'right' })
    pdf.text('Line Total', pageWidth - margin - 2, y, { align: 'right' })
    y += 8
    pdf.setFont('helvetica', 'normal')
  }

  drawTableHeader()
  for (const item of invoice.items || []) {
    const nameLines = pdf.splitTextToSize(item.productName || '', 50)
    const rowHeight = Math.max(7, nameLines.length * 4.5 + 3)
    if (y + rowHeight > 275) {
      pdf.addPage()
      y = 20
      drawTableHeader()
    }
    const discountText = formatLineDiscountDisplay(item.discountPercentage ?? 0, item.unitDiscountAmount ?? 0)
    const finalUnitPrice = item.finalUnitPrice ?? item.unitPrice
    pdf.setFontSize(8.5)
    pdf.setTextColor(17, 24, 39)
    pdf.text(nameLines, margin + 2, y)
    pdf.text(String(item.quantity), 82, y, { align: 'right' })
    pdf.text(money(item.unitPrice), 110, y, { align: 'right' })
    pdf.text(discountText, 142, y, { align: 'right' })
    pdf.text(money(finalUnitPrice), 167, y, { align: 'right' })
    pdf.text(money(item.lineTotal), pageWidth - margin - 2, y, { align: 'right' })
    y += rowHeight
  }

  if (y > 205) {
    pdf.addPage()
    y = 20
  }
  y += 5
  pdf.setDrawColor(210, 220, 232)
  pdf.line(margin, y, pageWidth - margin, y)
  y += 9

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

  for (const [label, amount, bold] of totals) {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal')
    pdf.setTextColor(17, 24, 39)
    pdf.text(label, pageWidth - 92, y)
    pdf.text(money(amount), pageWidth - margin, y, { align: 'right' })
    y += 7
  }

  y += 10
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(9)
  pdf.setTextColor(90, 102, 118)
  pdf.text('Thank you for your business.', margin, y)
  y += 5
  pdf.text(`${company.legalName}  ·  ${company.phone}  ·  ${company.address}, ${company.country}`, margin, y)

  const filename = `${String(invoice.invoiceNo || 'invoice').replace(/[^\w.-]/g, '_')}.pdf`
  pdf.save(filename)
}
