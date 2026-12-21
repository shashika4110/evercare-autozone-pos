import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Camera, CreditCard, Download, History, Minus, Plus, Printer, Search, ShoppingCart, Trash2, X } from 'lucide-react'
import CustomerAccountModal from './CustomerAccountModal.jsx'
import BarcodeCameraScanner from './BarcodeCameraScanner.jsx'
import { downloadInvoicePdf } from './invoicePdf.js'
import { printInvoice } from './invoicePrint.js'
import useHidBarcodeScanner from './useHidBarcodeScanner.js'
import {
  DISCOUNT_TYPES,
  calculateDiscount,
  formatLineDiscountDisplay,
  formatRs,
  round2,
} from './discountUtils.js'

const money = new Intl.NumberFormat('en-LK', {
  style: 'currency',
  currency: 'LKR',
  maximumFractionDigits: 2,
})

const dateTime = new Intl.DateTimeFormat('en-LK', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

const phoneDigits = (value) => value.replace(/\D/g, '')
const isGenericGuestIdentity = (value) => ['guest customer', 'walk-in customer'].includes(value.trim().toLowerCase())
const looksLikeBarcode = (value) => {
  const code = value.trim()
  return code.length >= 4 && !/\s/.test(code) && /^[\x21-\x7E]+$/.test(code)
}

export default function PosPage({ token }) {
  const [products, setProducts] = useState([])
  const [customers, setCustomers] = useState([])
  const [search, setSearch] = useState('')
  const [vehicleFilters, setVehicleFilters] = useState({ make: '', model: '', year: '', engineType: '' })
  const [customerSearch, setCustomerSearch] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [newCustomerPhone, setNewCustomerPhone] = useState('')
  const [saleType, setSaleType] = useState('RETAIL')
  const [cart, setCart] = useState([])
  const [payments, setPayments] = useState([{ method: 'CASH', amount: '' }])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState(null)
  const [accountCustomerId, setAccountCustomerId] = useState(null)
  const [guestAccount, setGuestAccount] = useState(null)
  const [guestAccountLoading, setGuestAccountLoading] = useState(false)
  const [guestAccountError, setGuestAccountError] = useState('')
  const [guestAccountVersion, setGuestAccountVersion] = useState(0)
  const [guestPaymentInvoiceId, setGuestPaymentInvoiceId] = useState(null)
  const [guestPaymentAmount, setGuestPaymentAmount] = useState('')
  const [guestPaymentMethod, setGuestPaymentMethod] = useState('CASH')
  const [guestPaymentSaving, setGuestPaymentSaving] = useState(false)
  const [arrearsPaymentAmount, setArrearsPaymentAmount] = useState('')
  const [arrearsPaymentMethod, setArrearsPaymentMethod] = useState('CASH')
  const [arrearsPaymentSaving, setArrearsPaymentSaving] = useState(false)
  const [guestPaymentNotice, setGuestPaymentNotice] = useState('')
  const [selectedCustomerInvoices, setSelectedCustomerInvoices] = useState([])
  const [customerArrearsNotice, setCustomerArrearsNotice] = useState('')
  const [showCameraScanner, setShowCameraScanner] = useState(false)
  const searchRef = useRef(null)
  const cartRef = useRef(cart)
  const searchTimingRef = useRef({ lastKeyAt: 0, burstCount: 0 })

  useEffect(() => {
    cartRef.current = cart
  }, [cart])

  const request = useCallback(async (url, options = {}) => {
    const response = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      throw new Error(body.detail || body.message || `Request failed (${response.status})`)
    }
    return response.status === 204 ? null : response.json()
  }, [token])

  const loadProducts = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams()
      if (search.trim()) params.set('search', search.trim())
      Object.entries(vehicleFilters).forEach(([key, value]) => {
        if (value.trim()) params.set(key, value.trim())
      })
      const rows = await request(`/api/products?${params}`)
      setProducts(rows.filter((product) => product.active && product.currentStock > 0))
      setCustomers(await request('/api/customers'))
    } catch (caught) {
      setError(caught.message)
    } finally {
      setLoading(false)
    }
  }, [request, search, vehicleFilters])

  useEffect(() => {
    const timeout = window.setTimeout(loadProducts, 200)
    return () => window.clearTimeout(timeout)
  }, [loadProducts])

  const customerMatches = useMemo(() => {
    const query = customerSearch.trim().toLowerCase()
    return customers.filter((customer) =>
      !query || customer.name.toLowerCase().includes(query)
      || (customer.phone || '').toLowerCase().includes(query)
      || String(customer.id).includes(query.replace(/^#/, '')),
    )
  }, [customerSearch, customers])

  const selectedCustomer = customers.find((customer) => String(customer.id) === customerId)
  const guestIdentity = customerSearch.trim()

  useEffect(() => {
    if (!selectedCustomer || Number(selectedCustomer.outstandingBalance || 0) <= 0) {
      setSelectedCustomerInvoices([])
      return undefined
    }
    let active = true
    request(`/api/customers/${selectedCustomer.id}/account`)
      .then((account) => {
        if (!active) return
        const unpaid = (account.invoices || [])
          .filter((inv) => Number(inv.outstandingAmount || 0) > 0)
          .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
        setSelectedCustomerInvoices(unpaid)
      })
      .catch(() => {
        if (active) setSelectedCustomerInvoices([])
      })
    return () => {
      active = false
    }
  }, [selectedCustomer, request])
  useEffect(() => {
    if (customerId || guestIdentity.length < 3 || isGenericGuestIdentity(guestIdentity)) {
      return undefined
    }

    let active = true
    const timeout = window.setTimeout(async () => {
      setGuestAccountLoading(true)
      setGuestAccountError('')
      try {
        const account = await request(`/api/sales/guest-account?identity=${encodeURIComponent(guestIdentity)}`)
        if (active) setGuestAccount(account)
      } catch (caught) {
        if (active) {
          setGuestAccount(null)
          setGuestAccountError(caught.message)
        }
      } finally {
        if (active) setGuestAccountLoading(false)
      }
    }, 300)

    return () => {
      active = false
      window.clearTimeout(timeout)
    }
  }, [customerId, guestIdentity, guestAccountVersion, request])

  const buildLinePricing = (product, targetSaleType, overrideType = null, overrideValue = null) => {
    const isWholesale = targetSaleType === 'WHOLESALE'
    const originalPrice = Number(isWholesale ? product.wholesalePrice : product.retailPrice)
    const discountType = overrideType ?? (isWholesale
      ? (product.wholesaleDiscountType || DISCOUNT_TYPES.PERCENTAGE)
      : (product.retailDiscountType || DISCOUNT_TYPES.PERCENTAGE))
    const discountValue = overrideValue ?? (isWholesale
      ? (product.wholesaleDiscountValue ?? 0)
      : (product.retailDiscountValue ?? 0))
    const calc = calculateDiscount({
      originalPrice,
      discountType,
      discountValue,
      purchasePrice: product.purchasePrice,
    })
    return {
      originalPrice: calc.originalPrice,
      discountType: calc.discountType,
      discountValueInput: String(discountValue),
      discountValue: calc.discountValue,
      discountAmount: calc.discountAmount,
      equivalentPercentage: calc.equivalentPercentage,
      finalPrice: calc.finalPrice,
      isDiscountValid: calc.isValid,
      discountWarning: calc.warning,
    }
  }

  const subtotal = round2(cart.reduce((sum, row) => sum + row.originalPrice * row.quantity, 0))
  const discountAmount = round2(cart.reduce((sum, row) => sum + row.discountAmount * row.quantity, 0))
  const total = round2(Math.max(0, cart.reduce((sum, row) => sum + row.finalPrice * row.quantity, 0)))
  const hasInvalidDiscountLine = cart.some((row) => !row.isDiscountValid)
  const enteredPaymentAmount = cart.length === 0
    ? 0
    : payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
  const previousOutstanding = selectedCustomer
    ? Number(selectedCustomer.outstandingBalance || 0)
    : Number(guestAccount?.outstandingBalance || 0)
  const totalIncludingArrears = previousOutstanding + total
  const hasGuestIdentity = !selectedCustomer && guestIdentity.length >= 3 && !isGenericGuestIdentity(guestIdentity)
  const hasRegisteredArrears = Boolean(selectedCustomer && previousOutstanding > 0)
  const paymentLimit = (hasGuestIdentity || hasRegisteredArrears) ? totalIncludingArrears : total
  const guestArrearsPaid = hasGuestIdentity ? Math.min(enteredPaymentAmount, previousOutstanding) : 0
  const registeredArrearsPaid = hasRegisteredArrears
    ? Math.min(Math.max(0, round2(enteredPaymentAmount - total)), previousOutstanding)
    : 0
  const arrearsPaidPreview = hasGuestIdentity ? guestArrearsPaid : registeredArrearsPaid
  const paid = hasGuestIdentity
    ? Math.min(total, Math.max(0, enteredPaymentAmount - previousOutstanding))
    : Math.min(total, enteredPaymentAmount)
  const changeReturned = Math.max(0, round2(enteredPaymentAmount - paymentLimit))
  const outstanding = Math.max(0, total - paid)
  const remainingPreviousOutstanding = Math.max(0, round2(previousOutstanding - arrearsPaidPreview))
  const outstandingAfterSale = round2(remainingPreviousOutstanding + outstanding)
  const hasGuestArrears = hasGuestIdentity && previousOutstanding > 0
  const exceedsCredit = selectedCustomer
    ? Number(selectedCustomer.outstandingBalance) + outstanding > Number(selectedCustomer.creditLimit)
    : false
  const guestOpenInvoices = guestAccount?.invoices.filter((invoice) => Number(invoice.outstandingAmount) > 0) || []

  const addProduct = (product) => {
    if (!product?.active) {
      const message = 'This product is not available for sale.'
      setError(message)
      return { ok: false, message }
    }
    if (product.currentStock <= 0) {
      const message = `${product.name} is out of stock.`
      setError(message)
      return { ok: false, message }
    }
    const current = cartRef.current
    const existing = current.find((row) => row.id === product.id)
    const available = product.currentStock
    if (existing && existing.quantity >= available) {
      const message = `Cannot add more ${product.name}. Only ${available} ${product.unit} available.`
      setError(message)
      return { ok: false, message }
    }
    const pricing = buildLinePricing(product, saleType)
    if (!pricing.isDiscountValid) {
      setError(pricing.discountWarning)
      return { ok: false, message: pricing.discountWarning }
    }
    const nextCart = existing
      ? current.map((row) => (row.id === product.id
          ? { ...row, quantity: row.quantity + 1, currentStock: available }
          : row))
      : [...current, { ...product, ...pricing, quantity: 1, currentStock: available }]
    cartRef.current = nextCart
    setCart(nextCart)
    setError('')
    return { ok: true, message: `Added ${product.name}` }
  }

  const addByBarcode = async (rawCode, { clearSearch = false } = {}) => {
    const barcode = String(rawCode || '').trim()
    if (!barcode) return { ok: false, message: 'Barcode is required.' }
    if (clearSearch) {
      setSearch('')
    }
    try {
      const product = await request(`/api/products/lookup?barcode=${encodeURIComponent(barcode)}`)
      const result = addProduct(product)
      if (result.ok) {
        if (!clearSearch && search.trim().toLowerCase() === barcode.toLowerCase()) {
          setSearch('')
        }
        if (!showCameraScanner) {
          window.setTimeout(() => searchRef.current?.focus(), 0)
        }
        return { ok: true, message: `Added ${product.name} (${barcode})` }
      }
      return result
    } catch (caught) {
      const message = caught.message && caught.message.toLowerCase().includes('unknown')
        ? `Unknown barcode: ${barcode}`
        : (caught.message || `Unknown barcode: ${barcode}`)
      setError(message)
      return { ok: false, message }
    }
  }

  useHidBarcodeScanner({
    enabled: !showCameraScanner,
    onScan: addByBarcode,
  })

  useEffect(() => {
    searchRef.current?.focus()
  }, [])

  const updateQuantity = (productId, nextQuantity) => {
    const row = cartRef.current.find((item) => item.id === productId)
    if (!row) return
    const requested = Number(nextQuantity) || 1
    if (requested > row.currentStock) {
      setError(`Cannot add more ${row.name}. Only ${row.currentStock} ${row.unit} available.`)
      return
    }
    const quantity = Math.max(1, requested)
    const nextCart = cartRef.current.map((item) => item.id === productId ? { ...item, quantity } : item)
    cartRef.current = nextCart
    setCart(nextCart)
    setError('')
  }

  const removeProduct = (productId) => {
    const remaining = cartRef.current.filter((row) => row.id !== productId)
    cartRef.current = remaining
    setCart(remaining)
    if (remaining.length === 0) setPayments([{ method: 'CASH', amount: '' }])
  }

  const changeSaleType = (type) => {
    setSaleType(type)
    const nextCart = cartRef.current.map((row) => ({
      ...row,
      ...buildLinePricing(row, type),
    }))
    cartRef.current = nextCart
    setCart(nextCart)
    const invalidRow = nextCart.find((row) => !row.isDiscountValid)
    setError(invalidRow ? invalidRow.discountWarning : '')
  }

  const updateLineDiscount = (productId, nextType, nextValueInput) => {
    const nextCart = cartRef.current.map((row) => {
      if (row.id !== productId) return row
      const calc = calculateDiscount({
        originalPrice: row.originalPrice,
        discountType: nextType,
        discountValue: nextValueInput,
        purchasePrice: row.purchasePrice,
      })
      return {
        ...row,
        discountType: calc.discountType,
        discountValueInput: nextValueInput,
        discountValue: calc.discountValue,
        discountAmount: calc.discountAmount,
        equivalentPercentage: calc.equivalentPercentage,
        finalPrice: calc.finalPrice,
        isDiscountValid: calc.isValid,
        discountWarning: calc.warning,
      }
    })
    cartRef.current = nextCart
    setCart(nextCart)
    const updatedRow = nextCart.find((row) => row.id === productId)
    if (updatedRow && !updatedRow.isDiscountValid) {
      setError(updatedRow.discountWarning)
    } else {
      const otherInvalid = nextCart.find((row) => !row.isDiscountValid)
      setError(otherInvalid ? otherInvalid.discountWarning : '')
    }
  }

  const addPayment = () => setPayments((current) => [...current, { method: 'CARD', amount: '' }])
  const updatePayment = (index, key, value) => {
    setPayments((current) => current.map((payment, i) => i === index ? { ...payment, [key]: value } : payment))
  }
  const removePayment = (index) => setPayments((current) => current.filter((_, i) => i !== index))

  const checkout = async () => {
    setError('')
    if (cart.length === 0) {
      setError('Add at least one product to the sale.')
      return
    }
    const invalidRow = cart.find((row) => !row.isDiscountValid)
    if (invalidRow) {
      setError(invalidRow.discountWarning)
      return
    }
    if (hasGuestIdentity && !guestAccount) {
      setError(guestAccountError || 'Wait for the guest’s previous balance to load before completing this sale.')
      return
    }
    const checkoutPaymentCap = hasGuestIdentity ? totalIncludingArrears : total
    let remainingForCheckout = round2(checkoutPaymentCap)
    const appliedPayments = []
    for (const payment of payments) {
      const amt = round2(Number(payment.amount || 0))
      if (amt <= 0 || remainingForCheckout <= 0) continue
      const applied = round2(Math.min(amt, remainingForCheckout))
      if (applied > 0) {
        appliedPayments.push({ method: payment.method, amount: applied })
        remainingForCheckout = round2(remainingForCheckout - applied)
      }
    }
    if (outstanding > 0 && !selectedCustomer
      && (guestIdentity.length < 3 || isGenericGuestIdentity(guestIdentity))) {
      setError('Enter the unregistered customer’s name or phone number to record the remaining amount as credit.')
      return
    }
    if (exceedsCredit) {
      setError('This sale exceeds the customer’s available credit limit.')
      return
    }

    setSaving(true)
    try {
      const sale = await request('/api/sales/checkout', {
        method: 'POST',
        body: JSON.stringify({
          customerId: customerId ? Number(customerId) : null,
          customerName: customerId ? selectedCustomer.name : guestIdentity,
          customerPhone: customerId ? (selectedCustomer.phone || null) : (newCustomerPhone.trim() || null),
          saleType,
          discountAmount: 0,
          items: cart.map((row) => ({
            productId: row.id,
            quantity: row.quantity,
            discountType: row.discountType,
            discountValue: row.discountValue,
          })),
          payments: appliedPayments,
        }),
      })
      let actualRegisteredArrearsPaid = 0
      let actualBalanceAfter = outstandingAfterSale
      if (hasRegisteredArrears && registeredArrearsPaid > 0 && selectedCustomerInvoices.length > 0) {
        let remainingArrears = round2(registeredArrearsPaid)
        const primaryMethod = payments.find((p) => Number(p.amount) > 0)?.method || 'CASH'
        for (const inv of selectedCustomerInvoices) {
          if (remainingArrears <= 0) break
          const due = round2(Number(inv.outstandingAmount || 0))
          if (due <= 0) continue
          const apply = round2(Math.min(remainingArrears, due))
          const payRes = await request(`/api/customers/${selectedCustomer.id}/payments`, {
            method: 'POST',
            body: JSON.stringify({
              saleId: inv.id,
              amount: apply,
              method: primaryMethod,
              notes: `Arrears paid with invoice ${sale.invoiceNo}`,
            }),
          })
          actualRegisteredArrearsPaid = round2(actualRegisteredArrearsPaid + apply)
          actualBalanceAfter = round2(Number(payRes.customerOutstanding) + Number(sale.outstandingAmount || 0))
          remainingArrears = round2(remainingArrears - apply)
        }
      }
      const paymentMethods = payments
        .filter((payment) => Number(payment.amount) > 0)
        .map((payment) => payment.method)
      const totalArrearsPaid = hasGuestIdentity
        ? (sale.previousArrearsPaid ?? guestArrearsPaid)
        : actualRegisteredArrearsPaid
      setReceipt({
        ...sale,
        customerPhone: sale.customerPhone ?? selectedCustomer?.phone ?? newCustomerPhone.trim(),
        previousBalance: sale.previousBalance ?? previousOutstanding,
        previousArrearsPaid: totalArrearsPaid,
        totalPaymentReceived: hasGuestIdentity
          ? (sale.totalPaymentReceived ?? Math.min(enteredPaymentAmount, paymentLimit))
          : round2(Number(sale.paidAmount || 0) + totalArrearsPaid),
        customerPaidAmount: round2(enteredPaymentAmount),
        paymentMethods,
        changeReturned,
        totalBalanceAfter: hasGuestIdentity
          ? (sale.totalBalanceAfter ?? outstandingAfterSale)
          : actualBalanceAfter,
      })
      cartRef.current = []
      setCart([])
      setPayments([{ method: 'CASH', amount: '' }])
      setCustomerId('')
      setCustomerSearch('')
      setNewCustomerPhone('')
      setGuestAccount(null)
      setGuestAccountLoading(false)
      setGuestAccountError('')
      await loadProducts()
    } catch (caught) {
      setError(caught.message)
    } finally {
      setSaving(false)
    }
  }

  const recordGuestPayment = async (event) => {
    event.preventDefault()
    const invoice = guestAccount?.invoices.find((item) => item.id === guestPaymentInvoiceId)
    const amount = Number(guestPaymentAmount)
    if (!invoice || !Number.isFinite(amount) || amount <= 0
      || amount > Number(invoice.outstandingAmount)) {
      setGuestAccountError('Enter an amount greater than zero and no more than this invoice balance.')
      return
    }

    setGuestPaymentSaving(true)
    setGuestAccountError('')
    setGuestPaymentNotice('')
    try {
      const result = await request('/api/sales/guest-payments', {
        method: 'POST',
        body: JSON.stringify({
          identity: guestIdentity,
          saleId: invoice.id,
          amount,
          method: guestPaymentMethod,
        }),
      })
      setGuestPaymentInvoiceId(null)
      setGuestPaymentNotice(`Payment recorded. Previous balance: ${money.format(Number(result.customerOutstanding))}.`)
      setGuestAccountVersion((version) => version + 1)
    } catch (caught) {
      setGuestAccountError(caught.message)
    } finally {
      setGuestPaymentSaving(false)
    }
  }

  const recordGuestAccountPayment = async (event) => {
    event.preventDefault()
    const amount = Number(arrearsPaymentAmount)
    if (!Number.isFinite(amount) || amount <= 0 || amount > previousOutstanding) {
      setGuestAccountError('Enter an amount greater than zero and no more than the total arrears.')
      return
    }

    setArrearsPaymentSaving(true)
    setGuestAccountError('')
    setGuestPaymentNotice('')
    try {
      const result = await request('/api/sales/guest-account-payments', {
        method: 'POST',
        body: JSON.stringify({
          identity: guestIdentity,
          amount,
          method: arrearsPaymentMethod,
        }),
      })
      const allocations = result.allocations
        .map((allocation) => `${allocation.invoiceNo}: ${money.format(Number(allocation.amount))}`)
        .join(', ')
      setArrearsPaymentAmount('')
      setGuestPaymentNotice(`Payment recorded (${allocations}). Remaining balance: ${money.format(Number(result.outstandingBalance))}.`)
      setGuestAccountVersion((version) => version + 1)
      if (result.allocations?.length > 0) {
        const lastAllocation = result.allocations[result.allocations.length - 1]
        const updatedInvoice = await request(`/api/sales/${lastAllocation.saleId}`)
        setReceipt({
          ...updatedInvoice,
          customerPhone: updatedInvoice.customerPhone ?? selectedCustomer?.phone ?? '',
          paymentDate: new Date().toISOString(),
          previousBalance: previousOutstanding,
          previousArrearsPaid: amount,
          totalPaymentReceived: amount,
          customerPaidAmount: amount,
          paymentMethods: [arrearsPaymentMethod],
          totalBalanceAfter: Number(result.outstandingBalance),
        })
      }
    } catch (caught) {
      setGuestAccountError(caught.message)
    } finally {
      setArrearsPaymentSaving(false)
    }
  }

  const recordCustomerArrearsPayment = async (event) => {
    event.preventDefault()
    if (!selectedCustomer) return
    const amount = round2(Number(arrearsPaymentAmount))
    if (!Number.isFinite(amount) || amount <= 0 || amount > previousOutstanding) {
      setError('Enter an amount greater than zero and no more than the total arrears.')
      return
    }
    if (selectedCustomerInvoices.length === 0) {
      setError('No unpaid invoices found for this customer.')
      return
    }

    setArrearsPaymentSaving(true)
    setError('')
    setCustomerArrearsNotice('')
    try {
      let remaining = amount
      let latestOutstanding = previousOutstanding
      let lastPaidSaleId = null
      const allocations = []
      for (const invoice of selectedCustomerInvoices) {
        if (remaining <= 0) break
        const due = round2(Number(invoice.outstandingAmount || 0))
        if (due <= 0) continue
        const apply = round2(Math.min(remaining, due))
        const result = await request(`/api/customers/${selectedCustomer.id}/payments`, {
          method: 'POST',
          body: JSON.stringify({
            saleId: invoice.id,
            amount: apply,
            method: arrearsPaymentMethod,
            notes: 'Arrears payment from Billing',
          }),
        })
        lastPaidSaleId = invoice.id
        latestOutstanding = Number(result.customerOutstanding)
        allocations.push(`${invoice.invoiceNo}: ${formatRs(apply)}`)
        remaining = round2(remaining - apply)
      }
      setCustomers((current) => current.map((customer) =>
        customer.id === selectedCustomer.id
          ? { ...customer, outstandingBalance: latestOutstanding }
          : customer,
      ))
      setArrearsPaymentAmount('')
      setCustomerArrearsNotice(`Payment recorded (${allocations.join(', ')}). Remaining balance: ${formatRs(latestOutstanding)}.`)
      if (lastPaidSaleId) {
        const updatedInvoice = await request(`/api/sales/${lastPaidSaleId}`)
        setReceipt({
          ...updatedInvoice,
          customerPhone: updatedInvoice.customerPhone ?? selectedCustomer?.phone ?? '',
          paymentDate: new Date().toISOString(),
          previousBalance: previousOutstanding,
          previousArrearsPaid: amount,
          totalPaymentReceived: amount,
          customerPaidAmount: amount,
          paymentMethods: [arrearsPaymentMethod],
          totalBalanceAfter: latestOutstanding,
        })
      }
    } catch (caught) {
      setError(caught.message)
    } finally {
      setArrearsPaymentSaving(false)
    }
  }

  return (
    <section className="dashboard pos-page">
      <div className="page-heading product-heading">
        <div>
          <span className="eyebrow">Fast checkout</span>
          <h1>Billing Sales</h1>
          <p>Scan a barcode, search products, enter a customer name, and complete a stock-checked sale.</p>
        </div>
        <div className="sale-type-toggle">
          <button className={saleType === 'RETAIL' ? 'selected' : ''} onClick={() => changeSaleType('RETAIL')}>Retail</button>
          <button className={saleType === 'WHOLESALE' ? 'selected' : ''} onClick={() => changeSaleType('WHOLESALE')}>Wholesale</button>
        </div>
      </div>

      {error && <div className="error-message"><AlertCircle size={17} />{error}</div>}

      <div className="pos-layout">
        <section className="pos-products">
          <div className="pos-search-row">
            <label className="catalog-search">
              <Search size={18} />
              <input
                ref={searchRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  const now = Date.now()
                  if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
                    searchTimingRef.current = {
                      lastKeyAt: now,
                      burstCount: now - searchTimingRef.current.lastKeyAt <= 80
                        ? searchTimingRef.current.burstCount + 1
                        : 1,
                    }
                    return
                  }
                  if (event.key === 'Enter') {
                    const code = search.trim()
                    const isFastBurst = searchTimingRef.current.burstCount >= 4
                      && now - searchTimingRef.current.lastKeyAt <= 120
                    searchTimingRef.current = { lastKeyAt: 0, burstCount: 0 }
                    if (!code) return
                    const exactMatch = products.some(
                      (product) => product.barcode && product.barcode.toLowerCase() === code.toLowerCase(),
                    )
                    const shouldLookupBarcode = exactMatch
                      || isFastBurst
                      || (looksLikeBarcode(code) && (products.length === 0 || /[\d._/+%-]/.test(code)))
                    if (shouldLookupBarcode) {
                      event.preventDefault()
                      addByBarcode(code, { clearSearch: true })
                    }
                  }
                }}
                placeholder="Scan barcode or search name, SKU, part number"
                autoComplete="off"
              />
            </label>
            <button type="button" className="secondary-button" onClick={() => setShowCameraScanner(true)}>
              <Camera size={16} /> Scan with camera
            </button>
          </div>
          <div className="pos-vehicle-search">
            <input aria-label="Vehicle make" placeholder="Vehicle make" value={vehicleFilters.make} onChange={(event) => setVehicleFilters((current) => ({ ...current, make: event.target.value }))} />
            <input aria-label="Vehicle model" placeholder="Vehicle model" value={vehicleFilters.model} onChange={(event) => setVehicleFilters((current) => ({ ...current, model: event.target.value }))} />
            <input aria-label="Manufacturing year" type="number" min="1886" max="2100" placeholder="Year" value={vehicleFilters.year} onChange={(event) => setVehicleFilters((current) => ({ ...current, year: event.target.value }))} />
            <input aria-label="Engine type" placeholder="Engine type" value={vehicleFilters.engineType} onChange={(event) => setVehicleFilters((current) => ({ ...current, engineType: event.target.value }))} />
          </div>
          <div className="pos-product-list">
            {loading ? <div className="pos-empty">Loading products...</div> : products.length === 0 ? (
              <div className="pos-empty">No in-stock products match this search.</div>
            ) : products.map((product) => (
              <button className="pos-product" key={product.id} onClick={() => addProduct(product)}>
                <span>
                  <strong>{product.name}</strong>
                  <small>{product.sku}{product.barcode ? ` · ${product.barcode}` : ''} · {product.currentStock} {product.unit} available</small>
                  {product.compatibleVehicles?.length > 0 && (
                    <small>
                      Fits: {product.compatibleVehicles.slice(0, 2).map((vehicle) => {
                        const years = vehicle.yearFrom || vehicle.yearTo
                          ? `${vehicle.yearFrom || 'Any'}-${vehicle.yearTo || 'Any'}`
                          : 'all years'
                        return [vehicle.make, vehicle.model, years, vehicle.engineType].filter(Boolean).join(' · ')
                      }).join('; ')}
                      {product.compatibleVehicles.length > 2 ? `; +${product.compatibleVehicles.length - 2} more` : ''}
                    </small>
                  )}
                </span>
                <span className="pos-product-price">
                  <span>
                    <strong>
                      {formatRs(
                        saleType === 'WHOLESALE'
                          ? (product.finalWholesalePrice ?? product.wholesalePrice)
                          : (product.finalRetailPrice ?? product.retailPrice),
                      )}
                    </strong>
                    {Number(
                      saleType === 'WHOLESALE'
                        ? (product.wholesaleDiscountAmount || 0)
                        : (product.retailDiscountAmount || 0),
                    ) > 0 && (
                      <small className="pos-product-orig">
                        Orig: {formatRs(saleType === 'WHOLESALE' ? product.wholesalePrice : product.retailPrice)}
                      </small>
                    )}
                  </span>
                  <Plus size={17} />
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="pos-cart">
          <div className="pos-cart-heading"><h2><ShoppingCart size={20} /> Current sale</h2><span>{cart.length} items</span></div>
          <label className="pos-label">Customer account
            <input list="pos-customers" value={customerSearch} onChange={(event) => {
              const value = event.target.value
              const normalized = value.trim().toLowerCase()
              const explicitId = value.trim().match(/^(?:#|id\s*#?)(\d+)$/i)
              const digits = phoneDigits(value)
              const matched = explicitId
                ? customers.find((customer) => String(customer.id) === explicitId[1])
                : customers.find((customer) =>
                  customer.name.trim().toLowerCase() === normalized
                  || customer.phone === value.trim()
                  || (digits.length >= 7 && phoneDigits(customer.phone || '') === digits),
                )
              setCustomerSearch(explicitId && matched ? matched.name : value)
              setCustomerId(matched ? String(matched.id) : '')
              if (matched) {
                setNewCustomerPhone('')
              }
              if (matched?.customerType && matched.customerType !== saleType) {
                changeSaleType(matched.customerType)
              }
              setGuestAccount(null)
              setGuestAccountLoading(false)
              setGuestAccountError('')
              setGuestPaymentNotice('')
              setCustomerArrearsNotice('')
              setArrearsPaymentAmount('')
            }} placeholder="Search name, phone, or customer ID (optional)" />
            <datalist id="pos-customers">
              {customerMatches.map((customer) => (
                <option key={customer.id} value={customer.name} label={`ID #${customer.id} · ${customer.phone || 'no phone'}`} />
              ))}
              {customerMatches.map((customer) => (
                <option key={`customer-id-${customer.id}`} value={`#${customer.id}`} label={customer.name} />
              ))}
            </datalist>
            <small className="customer-input-hint">For an unregistered customer, enter the same name or phone to see previous unpaid invoices. Guest sales stay outside the customer register.</small>
          </label>
          <button type="button" className="text-button guest-customer-button" onClick={() => {
            setCustomerSearch('Guest Customer')
            setCustomerId('')
            setNewCustomerPhone('')
            setGuestAccount(null)
            setGuestAccountLoading(false)
            setGuestAccountError('')
            setArrearsPaymentAmount('')
          }}>Use Guest Customer</button>
          {!selectedCustomer && guestIdentity.length >= 2 && !isGenericGuestIdentity(guestIdentity) && (
            <label className="pos-label">
              Customer phone (for new credit customer)
              <input
                type="tel"
                maxLength="50"
                value={newCustomerPhone}
                onChange={(event) => {
                  const val = event.target.value
                  setNewCustomerPhone(val)
                  const digits = phoneDigits(val)
                  if (digits.length >= 7) {
                    const matchedByPhone = customers.find((c) => phoneDigits(c.phone || '') === digits)
                    if (matchedByPhone) {
                      setCustomerId(String(matchedByPhone.id))
                      setCustomerSearch(matchedByPhone.name)
                      setNewCustomerPhone('')
                      if (matchedByPhone.customerType && matchedByPhone.customerType !== saleType) {
                        changeSaleType(matchedByPhone.customerType)
                      }
                    }
                  }
                }}
                placeholder="e.g. 0771234567 (auto-registers on credit sale)"
              />
            </label>
          )}
          {selectedCustomer && (
            <div className={Number(selectedCustomer.outstandingBalance) > 0 ? 'pos-customer-account due' : 'pos-customer-account'}>
              {Number(selectedCustomer.outstandingBalance) > 0 && (
                <div><AlertCircle size={16} /><span>Outstanding balance: <strong>{money.format(Number(selectedCustomer.outstandingBalance))}</strong></span></div>
              )}
              {customerArrearsNotice && <small className="guest-arrears-notice">{customerArrearsNotice}</small>}
              <button type="button" className="text-button" onClick={() => setAccountCustomerId(selectedCustomer.id)}>
                <History size={15} /> View purchases and account history
              </button>
            </div>
          )}
          {!selectedCustomer && guestIdentity.length >= 3 && !isGenericGuestIdentity(guestIdentity) && (
            <div className={Number(guestAccount?.outstandingBalance) > 0 ? 'pos-customer-account due guest-arrears-panel' : 'guest-arrears-panel'}>
              {guestAccountLoading && <small>Checking previous guest invoices...</small>}
              {guestAccountError && <small className="guest-arrears-error">{guestAccountError}</small>}
              {guestPaymentNotice && <small className="guest-arrears-notice">{guestPaymentNotice}</small>}
              {guestAccount && Number(guestAccount.outstandingBalance) > 0 && (
                <>
                  <div className="guest-arrears-summary">
                    <AlertCircle size={16} />
                    <span>Previous outstanding: <strong>{money.format(Number(guestAccount.outstandingBalance))}</strong></span>
                  </div>
                  <small>Unpaid invoices for {guestIdentity}</small>
                  <div className="guest-arrears-invoices">
                    {guestOpenInvoices.map((invoice) => (
                      <article className="guest-arrears-invoice" key={invoice.id}>
                        <div>
                          <strong>{invoice.invoiceNo}</strong>
                          <span>{dateTime.format(new Date(invoice.createdAt))}</span>
                          <b>Due {money.format(Number(invoice.outstandingAmount))}</b>
                        </div>
                        {guestPaymentInvoiceId !== invoice.id && (
                          <button type="button" className="adjust-button" onClick={() => {
                            setGuestPaymentInvoiceId(invoice.id)
                            setGuestPaymentAmount(String(invoice.outstandingAmount))
                            setGuestPaymentMethod('CASH')
                            setGuestAccountError('')
                          }}><CreditCard size={14} /> Receive payment</button>
                        )}
                        {guestPaymentInvoiceId === invoice.id && (
                          <form className="guest-payment-form" onSubmit={recordGuestPayment}>
                            <input
                              aria-label="Guest invoice payment amount"
                              type="number"
                              min="0.01"
                              max={invoice.outstandingAmount}
                              step="0.01"
                              required
                              value={guestPaymentAmount}
                              onChange={(event) => setGuestPaymentAmount(event.target.value)}
                            />
                            <select aria-label="Guest invoice payment method" value={guestPaymentMethod} onChange={(event) => setGuestPaymentMethod(event.target.value)}>
                              <option value="CASH">Cash</option>
                              <option value="CARD">Card</option>
                              <option value="BANK_TRANSFER">Bank transfer</option>
                            </select>
                            <button type="button" className="secondary-button" onClick={() => setGuestPaymentInvoiceId(null)}>Cancel</button>
                            <button type="submit" className="primary-button" disabled={guestPaymentSaving}>
                              {guestPaymentSaving ? 'Saving...' : 'Record payment'}
                            </button>
                          </form>
                        )}
                      </article>
                    ))}
                  </div>
                </>
              )}
              {guestAccount && Number(guestAccount.outstandingBalance) <= 0 && (
                <small>
                  {guestAccount.invoices.length > 0
                    ? `${guestAccount.invoices.length} previous guest invoice(s); no balance is due.`
                    : 'No previous guest invoices found for this name or phone.'}
                </small>
              )}
            </div>
          )}
          {cart.length === 0 && (hasGuestArrears || (selectedCustomer && previousOutstanding > 0)) && (
            <form
              className="pos-payments guest-account-payment"
              onSubmit={selectedCustomer ? recordCustomerArrearsPayment : recordGuestAccountPayment}
            >
              <div className="pos-section-title"><strong>Payment for previous arrears</strong></div>
              <small className="payment-scope-note">No products or new sale are needed. Payment is applied to the oldest unpaid invoice first.</small>
              <div className="payment-row single">
                <input
                  aria-label="Arrears payment amount"
                  type="number"
                  min="0.01"
                  max={previousOutstanding}
                  step="0.01"
                  placeholder="Amount to pay"
                  required
                  value={arrearsPaymentAmount}
                  onChange={(event) => setArrearsPaymentAmount(event.target.value)}
                />
                <select aria-label="Arrears payment method" value={arrearsPaymentMethod} onChange={(event) => setArrearsPaymentMethod(event.target.value)}>
                  <option value="CASH">Cash</option>
                  <option value="CARD">Card</option>
                  <option value="BANK_TRANSFER">Bank transfer</option>
                </select>
              </div>
              <button className="primary-button guest-arrears-submit" type="submit" disabled={arrearsPaymentSaving}>
                {arrearsPaymentSaving ? 'Recording payment...' : 'Record arrears payment'}
              </button>
            </form>
          )}

          <div className="cart-lines">
            {cart.length === 0 ? <p className="cart-empty">Select products to add them to the sale.</p> : cart.map((row) => (
              <article className={`cart-line${!row.isDiscountValid ? ' invalid' : ''}`} key={row.id}>
                <div className="cart-line-title">
                  <strong>{row.name}</strong>
                  <button aria-label={`Remove ${row.name}`} onClick={() => removeProduct(row.id)}><Trash2 size={16} /></button>
                </div>
                <div className="cart-line-pricing">
                  <div className="cart-price-row">
                    <span>Original Price:</span>
                    <span>{formatRs(row.originalPrice)}</span>
                  </div>
                  <div className="cart-price-row discount">
                    <span>Discount:</span>
                    <span>{formatLineDiscountDisplay(row.equivalentPercentage, row.discountAmount)}</span>
                  </div>
                  <div className="cart-price-row final">
                    <span>Final Price:</span>
                    <strong>{formatRs(row.finalPrice)}</strong>
                  </div>
                </div>
                <div className="cart-discount-editor">
                  <select
                    aria-label={`Discount type for ${row.name}`}
                    value={row.discountType}
                    onChange={(event) => updateLineDiscount(row.id, event.target.value, row.discountValueInput)}
                  >
                    <option value={DISCOUNT_TYPES.PERCENTAGE}>%</option>
                    <option value={DISCOUNT_TYPES.FIXED_AMOUNT}>LKR</option>
                  </select>
                  <input
                    aria-label={`Discount value for ${row.name}`}
                    type="number"
                    min="0"
                    max={row.discountType === DISCOUNT_TYPES.PERCENTAGE ? '100' : undefined}
                    step="0.01"
                    value={row.discountValueInput}
                    onChange={(event) => updateLineDiscount(row.id, row.discountType, event.target.value)}
                  />
                </div>
                {!row.isDiscountValid && (
                  <div className="discount-warning">
                    <AlertCircle size={14} />
                    <span>{row.discountWarning}</span>
                  </div>
                )}
                <div className="cart-line-bottom">
                  <div className="quantity-stepper">
                    <button aria-label="Decrease quantity" onClick={() => updateQuantity(row.id, row.quantity - 1)}><Minus size={14} /></button>
                    <span>{row.quantity}</span>
                    <button aria-label="Increase quantity" disabled={row.quantity >= row.currentStock} onClick={() => updateQuantity(row.id, row.quantity + 1)}><Plus size={14} /></button>
                  </div>
                  <strong>Line Total: {formatRs(row.finalPrice * row.quantity)}</strong>
                </div>
              </article>
            ))}
          </div>

          <div className="pos-discount-summary">
            <div className="pos-balance-row"><span>Original Subtotal</span><strong>{formatRs(subtotal)}</strong></div>
            <div className="pos-balance-row"><span>Total Discount</span><strong>- {formatRs(discountAmount)}</strong></div>
          </div>

          {cart.length > 0 && (
            <div className="pos-payments">
              <div className="pos-section-title"><strong>{hasGuestArrears ? 'Payment for arrears + this sale' : 'Payments for this sale'}</strong><button type="button" className="text-button" onClick={addPayment}>+ Split payment</button></div>
              {hasGuestArrears && <small className="payment-scope-note">Enter one combined payment up to {money.format(totalIncludingArrears)}. It covers oldest arrears first, then the current sale.</small>}
              {!hasGuestArrears && previousOutstanding > 0 && <small className="payment-scope-note">Payments cover this sale first; any amount above {money.format(total)} automatically pays previous arrears up to {money.format(totalIncludingArrears)}.</small>}
              {payments.map((payment, index) => (
                <div className={payments.length > 1 ? 'payment-row' : 'payment-row single'} key={`payment-${index}`}>
                  <input type="number" min="0" step="0.01" placeholder="Amount" value={payment.amount} onChange={(event) => updatePayment(index, 'amount', event.target.value)} />
                  <select value={payment.method} onChange={(event) => updatePayment(index, 'method', event.target.value)}>
                    <option value="CASH">Cash</option><option value="CARD">Card</option><option value="BANK_TRANSFER">Bank transfer</option>
                  </select>
                  {payments.length > 1 && <button aria-label="Remove payment" onClick={() => removePayment(index)}><X size={16} /></button>}
                </div>
              ))}
            </div>
          )}

          <div className="pos-total-row"><span>Total</span><strong>{money.format(total)}</strong></div>
          <div className="pos-balance-row"><span>Paid toward this sale · Outstanding</span><strong>{money.format(paid)} · {money.format(outstanding)}</strong></div>
          <div className="pos-balance-row"><span>Change Returned</span><strong>{formatRs(changeReturned)}</strong></div>
          {previousOutstanding > 0 && (
            <>
              <div className="pos-balance-row"><span>Previous outstanding</span><strong>{money.format(previousOutstanding)}</strong></div>
              {(hasGuestIdentity || hasRegisteredArrears) && enteredPaymentAmount > 0 && (
                <div className="pos-balance-row">
                  <span>Arrears paid · arrears remaining</span>
                  <strong>{money.format(arrearsPaidPreview)} · {money.format(remainingPreviousOutstanding)}</strong>
                </div>
              )}
              <div className="pos-total-row pos-combined-total">
                <span>Total including previous arrears</span>
                <strong>{money.format(totalIncludingArrears)}</strong>
              </div>
              {enteredPaymentAmount > 0 && (
                <div className="pos-balance-row">
                  <span>Total remaining after payment</span>
                  <strong>{money.format(outstandingAfterSale)}</strong>
                </div>
              )}
            </>
          )}
          {outstanding > 0 && selectedCustomer && <p className={exceedsCredit ? 'credit-warning' : 'credit-note'}>Available credit: {money.format(Math.max(0, Number(selectedCustomer.creditLimit) - Number(selectedCustomer.outstandingBalance)))}</p>}
          {outstanding > 0 && !selectedCustomer && guestIdentity && !isGenericGuestIdentity(guestIdentity) && <p className="credit-note">This guest credit will be tracked with {guestIdentity}.</p>}
          {cart.length === 0 && selectedCustomer && previousOutstanding > 0 && (
            <p className="credit-note">Or open View purchases and account history to pay a specific invoice.</p>
          )}
          <button className="primary-button checkout-button" disabled={saving || cart.length === 0 || hasInvalidDiscountLine || (hasGuestIdentity && !guestAccount)} onClick={checkout}>
            {saving
              ? 'Completing sale...'
              : cart.length === 0
                ? 'Add products to complete sale'
                : hasInvalidDiscountLine
                  ? 'Fix invalid line discount'
                  : hasGuestIdentity && !guestAccount
                    ? guestAccountError ? 'Guest balance unavailable' : 'Checking guest balance...'
                    : 'Complete sale'}
          </button>
        </section>
      </div>

      {receipt && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setReceipt(null)
        }}>
          <section className="catalog-modal receipt-modal" role="dialog" aria-modal="true" aria-labelledby="receipt-title">
            <div className="modal-heading">
              <div><span className="eyebrow">{receipt.paymentDate ? 'Payment recorded · updated invoice' : 'Sale complete · invoice saved'}</span><h2 id="receipt-title">Invoice {receipt.invoiceNo}</h2></div>
              <button className="modal-close" aria-label="Close receipt" onClick={() => setReceipt(null)}><X size={20} /></button>
            </div>
            <div className="receipt-details">
              <span>Customer</span><strong>{receipt.customerName}</strong>
              {receipt.paymentDate && (
                <>
                  <span>Payment date</span><strong>{dateTime.format(new Date(receipt.paymentDate))}</strong>
                </>
              )}
              <span>Total</span><strong>{money.format(receipt.totalAmount)}</strong>
              <span>Customer Paid</span><strong>{formatRs(receipt.customerPaidAmount ?? receipt.totalPaymentReceived ?? receipt.paidAmount)}</strong>
              <span>Balance Due</span><strong>{formatRs(receipt.outstandingAmount)}</strong>
              <span>Change Returned</span><strong>{formatRs(receipt.changeReturned ?? 0)}</strong>
              {Number(receipt.previousBalance || 0) > 0 && (
                <>
                  <span>Previous balance</span><strong>{money.format(Number(receipt.previousBalance))}</strong>
                  <span>Total including previous balance</span><strong>{money.format(Number(receipt.totalAmount) + Number(receipt.previousBalance))}</strong>
                </>
              )}
              <span>{Number(receipt.previousArrearsPaid || 0) > 0 ? 'Paid toward this invoice' : 'Paid'}</span><strong>{money.format(receipt.paidAmount)}</strong>
              {Number(receipt.previousArrearsPaid || 0) > 0 && (
                <>
                  <span>Previous arrears paid</span><strong>{money.format(receipt.previousArrearsPaid)}</strong>
                  <span>Total received</span><strong>{money.format(receipt.totalPaymentReceived)}</strong>
                </>
              )}
              <span>{Number(receipt.previousBalance || 0) > 0 ? 'This invoice balance' : 'Outstanding'}</span><strong>{money.format(receipt.outstandingAmount)}</strong>
              {Number(receipt.previousBalance || 0) > 0 && (
                <>
                  <span>Total remaining balance</span><strong>{money.format(Number(receipt.totalBalanceAfter ?? receipt.outstandingAmount))}</strong>
                </>
              )}
            </div>
            <div className="receipt-lines">
              {receipt.items.map((item) => (
                <div key={item.productId} className="receipt-line-item">
                  <div>
                    <div>{item.quantity} × {item.productName}</div>
                    <small className="receipt-line-sub">
                      Orig: {formatRs(item.unitPrice)} · Disc: {formatLineDiscountDisplay(item.discountPercentage ?? 0, item.unitDiscountAmount ?? 0)} · Final: {formatRs(item.finalUnitPrice ?? item.unitPrice)}
                    </small>
                  </div>
                  <strong>{formatRs(item.lineTotal)}</strong>
                </div>
              ))}
            </div>
            <div className="modal-actions">
              <button className="secondary-button" onClick={async () => {
                try {
                  await downloadInvoicePdf(receipt)
                } catch (caught) {
                  setError(caught.message)
                }
              }}><Download size={16} /> Download PDF</button>
              <button className="secondary-button" onClick={async () => {
                try {
                  await printInvoice(receipt)
                } catch (caught) {
                  setError(caught.message)
                }
              }}><Printer size={16} /> Print</button>
              <button className="primary-button" onClick={() => setReceipt(null)}>New sale</button>
            </div>
          </section>
        </div>
      )}
      {showCameraScanner && (
        <BarcodeCameraScanner
          onDetected={addByBarcode}
          onClose={() => setShowCameraScanner(false)}
        />
      )}
      {accountCustomerId !== null && (
        <CustomerAccountModal
          token={token}
          customerId={accountCustomerId}
          onClose={() => setAccountCustomerId(null)}
          onPaymentRecorded={(result) => {
            setCustomers((current) => current.map((customer) =>
              customer.id === result.customerId
                ? { ...customer, outstandingBalance: result.customerOutstanding }
                : customer,
            ))
          }}
        />
      )}
    </section>
  )
}
