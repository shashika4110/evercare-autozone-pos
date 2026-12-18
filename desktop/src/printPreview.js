const params = new URLSearchParams(window.location.search)
const previewId = params.get('id')

const printerSelect = document.getElementById('printerSelect')
const copiesInput = document.getElementById('copiesInput')
const orientationSelect = document.getElementById('orientationSelect')
const savePdfBtn = document.getElementById('savePdfBtn')
const systemBtn = document.getElementById('systemBtn')
const closeBtn = document.getElementById('closeBtn')
const printBtn = document.getElementById('printBtn')
const statusBar = document.getElementById('statusBar')
const pdfFrame = document.getElementById('pdfFrame')

function setStatus(message, type = '') {
  if (!message) {
    statusBar.textContent = ''
    statusBar.className = 'status'
    return
  }
  statusBar.textContent = message
  statusBar.className = `status visible ${type}`.trim()
}

function setBusy(busy) {
  printBtn.disabled = busy
  savePdfBtn.disabled = busy
  systemBtn.disabled = busy
  orientationSelect.disabled = busy
}

function loadPdfIntoFrame(pdfUrl) {
  if (!pdfUrl) return
  pdfFrame.src = `${pdfUrl}${pdfUrl.includes('#') ? '' : '#toolbar=0&navpanes=0'}`
}

async function init() {
  if (!previewId || !window.evercareDesktop?.getPrintPreviewState) {
    setStatus('Print preview session could not be initialized.', 'error')
    setBusy(true)
    return
  }
  const state = await window.evercareDesktop.getPrintPreviewState(previewId)
  if (!state?.ok) {
    setStatus(state?.message || 'Print preview data is unavailable.', 'error')
    setBusy(true)
    return
  }

  document.title = state.title ? `${state.title} — Print Preview` : 'Print Preview — Evercare Autozone'
  printerSelect.innerHTML = ''
  const printers = Array.isArray(state.printers) ? state.printers : []
  if (printers.length === 0) {
    const option = document.createElement('option')
    option.value = ''
    option.textContent = 'Default system printer'
    printerSelect.appendChild(option)
  } else {
    for (const printer of printers) {
      const option = document.createElement('option')
      option.value = printer.name
      option.textContent = printer.isDefault ? `${printer.displayName || printer.name} (Default)` : (printer.displayName || printer.name)
      if (printer.isDefault) option.selected = true
      printerSelect.appendChild(option)
    }
  }

  loadPdfIntoFrame(state.pdfUrl)
}

orientationSelect.addEventListener('change', async () => {
  setBusy(true)
  setStatus('Updating preview…')
  try {
    const result = await window.evercareDesktop.renderPrintPreview({
      previewId,
      landscape: orientationSelect.value === 'landscape',
    })
    if (!result?.ok) {
      setStatus(result?.message || 'Failed to update print preview.', 'error')
      return
    }
    loadPdfIntoFrame(result.pdfUrl)
    setStatus('')
  } finally {
    setBusy(false)
  }
})

printBtn.addEventListener('click', async () => {
  setBusy(true)
  setStatus('Sending document to printer…')
  try {
    const copies = Math.max(1, Math.min(99, Math.floor(Number(copiesInput.value) || 1)))
    copiesInput.value = String(copies)
    const result = await window.evercareDesktop.executePrint({
      previewId,
      deviceName: printerSelect.value,
      copies,
      landscape: orientationSelect.value === 'landscape',
    })
    if (result?.canceled) {
      setStatus('')
      return
    }
    if (!result?.ok) {
      setStatus(result?.message || 'Printing failed.', 'error')
      return
    }
    setStatus(result.savedPath ? `PDF saved to ${result.savedPath}` : 'Print job sent successfully.', 'success')
  } finally {
    setBusy(false)
  }
})

savePdfBtn.addEventListener('click', async () => {
  setBusy(true)
  setStatus('Preparing PDF…')
  try {
    const result = await window.evercareDesktop.savePrintPdf({
      previewId,
      landscape: orientationSelect.value === 'landscape',
    })
    if (result?.canceled) {
      setStatus('')
      return
    }
    if (!result?.ok) {
      setStatus(result?.message || 'Could not save PDF.', 'error')
      return
    }
    setStatus(`PDF saved to ${result.filePath}`, 'success')
  } finally {
    setBusy(false)
  }
})

systemBtn.addEventListener('click', async () => {
  setBusy(true)
  setStatus('Opening system print dialog…')
  try {
    const copies = Math.max(1, Math.min(99, Math.floor(Number(copiesInput.value) || 1)))
    const result = await window.evercareDesktop.openSystemPrintDialog({
      previewId,
      deviceName: printerSelect.value,
      copies,
      landscape: orientationSelect.value === 'landscape',
    })
    if (result?.canceled) {
      setStatus('')
      return
    }
    if (!result?.ok) {
      setStatus(result?.message || 'System print failed.', 'error')
      return
    }
    setStatus('Print job sent.', 'success')
  } finally {
    setBusy(false)
  }
})

closeBtn.addEventListener('click', () => {
  window.evercareDesktop?.closePrintPreview(previewId)
  window.close()
})

init()
