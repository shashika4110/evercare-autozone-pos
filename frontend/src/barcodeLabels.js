import JsBarcode from 'jsbarcode'

function hasValidGs1CheckDigit(digits, oddIndexWeight, evenIndexWeight) {
  let sum = 0
  for (let i = 0; i < digits.length - 1; i++) {
    sum += Number(digits[i]) * (i % 2 === 0 ? oddIndexWeight : evenIndexWeight)
  }
  const expected = (10 - (sum % 10)) % 10
  return expected === Number(digits[digits.length - 1])
}

export function selectBarcodeFormat(code) {
  if (/^\d{13}$/.test(code) && hasValidGs1CheckDigit(code, 1, 3)) return 'EAN13'
  if (/^\d{8}$/.test(code) && hasValidGs1CheckDigit(code, 3, 1)) return 'EAN8'
  if (/^\d{12}$/.test(code) && hasValidGs1CheckDigit(code, 3, 1)) return 'UPC'
  return 'CODE128'
}

function renderBarcodeSvg(code) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const options = {
    format: selectBarcodeFormat(code),
    displayValue: true,
    fontSize: 14,
    height: 56,
    margin: 8,
    width: 2,
  }
  try {
    JsBarcode(svg, code, options)
  } catch {
    JsBarcode(svg, code, { ...options, format: 'CODE128' })
  }
  return svg.outerHTML
}

function printViaIframe(html) {
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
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
    }, 500)
  }

  const doc = iframe.contentDocument
  const win = iframe.contentWindow
  if (!doc || !win) {
    iframe.remove()
    throw new Error('Unable to open print preview for barcode labels.')
  }

  doc.open()
  doc.write(html)
  doc.close()

  win.addEventListener('afterprint', cleanup, { once: true })
  window.setTimeout(() => {
    win.focus()
    win.print()
    window.setTimeout(cleanup, 60_000)
  }, 50)
}

export function printBarcodeLabels(items, copies = 1) {
  const count = Math.max(1, Math.min(100, Math.floor(Number(copies) || 1)))
  const sourceItems = items.filter((item) => item?.barcode && String(item.barcode).trim())
  if (sourceItems.length === 0) {
    throw new Error('Select products that have a barcode to print.')
  }

  const labels = sourceItems.flatMap((item) => {
    const code = String(item.barcode).trim()
    const svg = renderBarcodeSvg(code)
    return Array.from({ length: count }, () => ({ item, svg }))
  })

  const rows = labels.map(({ item, svg }) => `
    <article class="label">
      ${svg}
      <strong>${escapeHtml(item.name || item.productName || '')}</strong>
      <span>${escapeHtml(item.sku || '')}</span>
    </article>
  `).join('')

  const html = `<!DOCTYPE html>
<html>
<head>
  <title>Evercare Autozone barcode labels</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 16px; color: #111; }
    h1 { font-size: 16px; margin: 0 0 12px; }
    .sheet { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 16px; }
    .label { border: 1px solid #d0d0d0; padding: 12px; text-align: center; page-break-inside: avoid; break-inside: avoid; }
    .label svg { max-width: 100%; height: auto; }
    .label strong { display: block; margin-top: 8px; font-size: 13px; }
    .label span { display: block; margin-top: 4px; color: #555; font-size: 11px; }
    @media print { body { margin: 0; } h1 { display: none; } }
  </style>
</head>
<body>
  <h1>Evercare Autozone</h1>
  <div class="sheet">${rows}</div>
</body>
</html>`

  if (window.evercareDesktop?.printHtml) {
    window.evercareDesktop.printHtml({
      title: 'Evercare Autozone barcode labels',
      html,
    }).then((result) => {
      if (result && !result.ok && !result.canceled) {
        console.error(result.message || 'Unable to print barcode labels.')
      }
    }).catch((err) => {
      console.error(err)
    })
    return
  }

  const popup = window.open('', 'barcode-labels', 'width=720,height=900')
  if (!popup) {
    printViaIframe(html)
    return
  }

  popup.document.open()
  popup.document.write(html)
  popup.document.close()
  window.setTimeout(() => {
    popup.focus()
    popup.print()
  }, 50)
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
