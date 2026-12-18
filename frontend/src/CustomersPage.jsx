import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, Edit3, Eye, Plus, Search, UsersRound, X } from 'lucide-react'
import CustomerAccountModal from './CustomerAccountModal.jsx'

const blankCustomer = {
  name: '',
  phone: '',
  email: '',
  address: '',
  customerType: 'RETAIL',
  creditLimit: '0',
  openingBalance: '0',
  notes: '',
}

const lkr = new Intl.NumberFormat('en-LK', {
  style: 'currency',
  currency: 'LKR',
  maximumFractionDigits: 2,
})

export default function CustomersPage({ token }) {
  const [customers, setCustomers] = useState([])
  const [search, setSearch] = useState('')
  const [form, setForm] = useState(blankCustomer)
  const [editing, setEditing] = useState(null)
  const [accountCustomerId, setAccountCustomerId] = useState(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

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

  const loadCustomers = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams()
      if (search.trim()) params.set('search', search.trim())
      setCustomers(await request(`/api/customers?${params}`))
    } catch (caught) {
      setError(caught.message)
    } finally {
      setLoading(false)
    }
  }, [request, search])

  useEffect(() => {
    const timeout = window.setTimeout(loadCustomers, 200)
    return () => window.clearTimeout(timeout)
  }, [loadCustomers])

  const updateForm = (event) => {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }))
  }

  const openNew = () => {
    setEditing(null)
    setForm(blankCustomer)
    setDialogOpen(true)
    setError('')
  }

  const openEdit = (customer) => {
    setEditing(customer)
    setForm({
      name: customer.name,
      phone: customer.phone || '',
      email: customer.email || '',
      address: customer.address || '',
      customerType: customer.customerType,
      creditLimit: customer.creditLimit,
      notes: customer.notes || '',
    })
    setDialogOpen(true)
    setError('')
  }

  const saveCustomer = async (event) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const payload = {
        ...form,
        creditLimit: Number(form.creditLimit),
        openingBalance: editing ? 0 : Number(form.openingBalance),
      }
      await request(editing ? `/api/customers/${editing.id}` : '/api/customers', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      })
      setDialogOpen(false)
      setNotice(editing ? 'Customer updated.' : 'Customer added.')
      await loadCustomers()
    } catch (caught) {
      setError(caught.message)
    } finally {
      setSaving(false)
    }
  }

  const deactivate = async (customer) => {
    if (!window.confirm(`Deactivate ${customer.name}? Past transactions will remain in the system.`)) return
    try {
      await request(`/api/customers/${customer.id}`, { method: 'DELETE' })
      setNotice(`${customer.name} deactivated.`)
      await loadCustomers()
    } catch (caught) {
      setError(caught.message)
    }
  }

  return (
    <section className="dashboard products-page">
      <div className="page-heading product-heading">
        <div>
          <span className="eyebrow">Customer accounts</span>
          <h1>Customers</h1>
          <p>Search accounts, view purchase history, and collect invoice payments.</p>
        </div>
        <button className="primary-button add-product-button" onClick={openNew}>
          <Plus size={18} /> Add customer
        </button>
      </div>

      {notice && <div className="success-message">{notice}</div>}
      {error && <div className="error-message"><AlertCircle size={17} />{error}</div>}

      <div className="catalog-toolbar">
        <label className="catalog-search">
          <Search size={18} />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, phone, email, or customer ID" />
        </label>
        <span className="catalog-count">{customers.length} customers</span>
      </div>

      <div className="catalog-table-wrap">
        <table className="catalog-table">
          <thead>
            <tr><th>Customer</th><th>Phone</th><th>Type</th><th>Credit limit</th><th>Outstanding</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="6" className="table-state">Loading customers...</td></tr>
            ) : customers.length === 0 ? (
              <tr><td colSpan="6" className="table-state"><UsersRound size={28} /><strong>No customers found</strong><span>Add a customer or adjust your search.</span></td></tr>
            ) : customers.map((customer) => (
              <tr key={customer.id}>
                <td><div className="product-name">{customer.name}</div><div className="product-subtext">ID #{customer.id} · {customer.email || customer.address || 'Customer account'}</div></td>
                <td>{customer.phone || '—'}</td>
                <td><span className="type-badge">{customer.customerType}</span></td>
                <td>{lkr.format(customer.creditLimit)}</td>
                <td className={Number(customer.outstandingBalance) > 0 ? 'amount-due' : ''}>{lkr.format(customer.outstandingBalance)}</td>
                <td><div className="row-actions">
                  <button title="View account history" aria-label={`View account for ${customer.name}`} onClick={() => setAccountCustomerId(customer.id)}><Eye size={17} /></button>
                  <button title="Edit customer" aria-label={`Edit ${customer.name}`} onClick={() => openEdit(customer)}><Edit3 size={17} /></button>
                  <button title="Deactivate customer" aria-label={`Deactivate ${customer.name}`} onClick={() => deactivate(customer)}><X size={17} /></button>
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {dialogOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setDialogOpen(false)
        }}>
          <section className="catalog-modal" role="dialog" aria-modal="true" aria-labelledby="customer-modal-title">
            <div className="modal-heading">
              <div><span className="eyebrow">Customer details</span><h2 id="customer-modal-title">{editing ? 'Edit customer' : 'Add customer'}</h2></div>
              <button className="modal-close" aria-label="Close dialog" onClick={() => setDialogOpen(false)}><X size={20} /></button>
            </div>
            <form className="catalog-form" onSubmit={saveCustomer}>
              <label>Customer name<input name="name" value={form.name} onChange={updateForm} required maxLength="180" /></label>
              <div className="form-grid">
                <label>Telephone<input name="phone" value={form.phone} onChange={updateForm} maxLength="50" /></label>
                <label>Email<input type="email" name="email" value={form.email} onChange={updateForm} maxLength="254" /></label>
              </div>
              <div className="form-grid">
                <label>Customer type<select name="customerType" value={form.customerType} onChange={updateForm}><option value="RETAIL">Retail</option><option value="WHOLESALE">Wholesale</option></select></label>
                <label>Credit limit (LKR)<input type="number" name="creditLimit" value={form.creditLimit} onChange={updateForm} min={editing?.outstandingBalance || 0} step="0.01" required /></label>
              </div>
              {!editing && <label>Opening balance (LKR)<input type="number" name="openingBalance" value={form.openingBalance} onChange={updateForm} min="0" step="0.01" /></label>}
              <label>Address<input name="address" value={form.address} onChange={updateForm} maxLength="500" /></label>
              <label>Notes<input name="notes" value={form.notes} onChange={updateForm} maxLength="2000" /></label>
              {error && <div className="error-message"><AlertCircle size={17} />{error}</div>}
              <div className="modal-actions">
                <button type="button" className="secondary-button" onClick={() => setDialogOpen(false)}>Cancel</button>
                <button type="submit" className="primary-button" disabled={saving}>{saving ? 'Saving...' : 'Save customer'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
      {accountCustomerId !== null && (
        <CustomerAccountModal
          token={token}
          customerId={accountCustomerId}
          onClose={() => setAccountCustomerId(null)}
          onPaymentRecorded={loadCustomers}
        />
      )}
    </section>
  )
}
