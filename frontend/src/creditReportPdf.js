import { company } from './company.js'
import { formatRs } from './discountUtils.js'

const formatDate = (value) => {
  if (!value) return '—'
  return new Date(value).toLocaleDateString(company.locale, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  })
}

export async function downloadCreditReportPdf({
  title,
  filtersSummary = [],
  columns = [],
  rows = [],
  subtotalsSection = null,
  totalsSummary = [],
  filenamePrefix = 'credit-report',
}) {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ orientation: columns.length > 6 ? 'landscape' : 'portrait' })
  const pageWidth = pdf.internal.pageSize.getWidth()
  const pageHeight = pdf.internal.pageSize.getHeight()
  const margin = 14
  const usableWidth = pageWidth - margin * 2
  const bottomLimit = pageHeight - 18

  const totalWeight = columns.reduce((sum, col) => sum + (col.width || 1), 0)
  const colPositions = []
  let cursorX = margin
  for (const col of columns) {
    const w = ((col.width || 1) / totalWeight) * usableWidth
    colPositions.push({ ...col, x: cursorX, w })
    cursorX += w
  }

  let y = 15

  // Header
  pdf.setFillColor(217, 38, 50)
  pdf.rect(margin, y - 3, 2.2, 18, 'F')

  const brandX = margin + 5.5
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(14)
  pdf.setTextColor(217, 38, 50)
  pdf.text('EVERCARE ', brandX, y + 1)
  const leadW = pdf.getTextWidth('EVERCARE ')
  pdf.setTextColor(17, 24, 39)
  pdf.text('AUTOZONE', brandX + leadW, y + 1)

  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(8.5)
  pdf.setTextColor(71, 85, 105)
  pdf.text(company.legalName, brandX, y + 6.5)
  pdf.text(`${company.address}, ${company.country}  ·  ${company.phone}  ·  ${company.email}`, brandX, y + 11.5)

  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(12)
  pdf.setTextColor(17, 24, 39)
  pdf.text(title, pageWidth - margin, y + 2, { align: 'right' })

  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(8)
  pdf.setTextColor(71, 85, 105)
  pdf.text(`Generated: ${new Date().toLocaleString(company.locale)}`, pageWidth - margin, y + 7.5, { align: 'right' })

  y += 19
  pdf.setDrawColor(210, 220, 232)
  pdf.line(margin, y, pageWidth - margin, y)
  y += 5

  if (filtersSummary.length > 0) {
    pdf.setFontSize(8.5)
    pdf.setTextColor(51, 65, 85)
    const filterText = `Filters: ${filtersSummary.join('  |  ')}`
    const wrappedFilters = pdf.splitTextToSize(filterText, usableWidth)
    pdf.text(wrappedFilters, margin, y)
    y += wrappedFilters.length * 4.2 + 2
  }

  const drawTableHeader = () => {
    pdf.setFillColor(239, 244, 250)
    pdf.rect(margin, y - 4, usableWidth, 7.5, 'F')
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(8)
    pdf.setTextColor(17, 24, 39)
    for (const col of colPositions) {
      const tx = col.align === 'right' ? col.x + col.w - 1.5 : col.x + 1.5
      pdf.text(col.label, tx, y + 0.5, { align: col.align === 'right' ? 'right' : 'left' })
    }
    y += 7
    pdf.setFont('helvetica', 'normal')
  }

  const ensureSpace = (neededHeight, redrawHeader = true) => {
    if (y + neededHeight > bottomLimit) {
      pdf.addPage()
      y = 16
      if (redrawHeader) drawTableHeader()
    }
  }

  drawTableHeader()
  pdf.setFontSize(8)
  for (const row of rows) {
    const cellLines = colPositions.map((col) => {
      const raw = row[col.key]
      const str = col.format === 'money'
        ? formatRs(raw)
        : col.format === 'date'
          ? formatDate(raw)
          : String(raw ?? '—')
      return pdf.splitTextToSize(str, Math.max(10, col.w - 3))
    })
    const maxLines = Math.max(1, ...cellLines.map((l) => l.length))
    const rowHeight = maxLines * 4 + 2.5
    ensureSpace(rowHeight, true)

    pdf.setTextColor(17, 24, 39)
    colPositions.forEach((col, idx) => {
      const tx = col.align === 'right' ? col.x + col.w - 1.5 : col.x + 1.5
      pdf.text(cellLines[idx], tx, y, { align: col.align === 'right' ? 'right' : 'left' })
    })
    y += rowHeight
    pdf.setDrawColor(236, 240, 245)
    pdf.line(margin, y - 1.5, pageWidth - margin, y - 1.5)
  }

  if (subtotalsSection && subtotalsSection.rows?.length > 0) {
    ensureSpace(18, false)
    y += 4
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(9.5)
    pdf.setTextColor(17, 24, 39)
    pdf.text(subtotalsSection.title || 'Subtotals', margin, y)
    y += 5
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(8)
    for (const subRow of subtotalsSection.rows) {
      ensureSpace(6, false)
      pdf.text(subRow.label, margin + 2, y)
      pdf.text(subRow.value, pageWidth - margin - 2, y, { align: 'right' })
      y += 5
    }
  }

  if (totalsSummary.length > 0) {
    ensureSpace(totalsSummary.length * 6 + 10, false)
    y += 4
    pdf.setDrawColor(203, 213, 225)
    pdf.line(pageWidth - margin - 95, y, pageWidth - margin, y)
    y += 5
    for (const item of totalsSummary) {
      pdf.setFont('helvetica', item.bold ? 'bold' : 'normal')
      pdf.setFontSize(item.bold ? 9.5 : 8.5)
      pdf.setTextColor(17, 24, 39)
      pdf.text(item.label, pageWidth - margin - 95, y)
      pdf.text(formatRs(item.amount), pageWidth - margin, y, { align: 'right' })
      y += 5.5
    }
  }

  const totalPages = pdf.internal.getNumberOfPages()
  for (let p = 1; p <= totalPages; p++) {
    pdf.setPage(p)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(8)
    pdf.setTextColor(100, 116, 139)
    pdf.text(`${company.legalName} · Customer Credit Report`, margin, pageHeight - 8)
    pdf.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 8, { align: 'right' })
  }

  const stamp = new Date().toISOString().slice(0, 10)
  pdf.save(`${filenamePrefix}-${stamp}.pdf`)
}
