import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Bell,
  Clock,
  Download,
  LayoutDashboard,
  LogIn,
  LockKeyhole,
  BarChart3,
  DatabaseBackup,
  PackageSearch,
  PackagePlus,
  ReceiptText,
  ShoppingCart,
  UserRound,
  UsersRound,
  Warehouse,
  Wifi,
  WifiOff,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from 'lucide-react'
import ProductsPage from './ProductsPage.jsx'
import CustomersPage from './CustomersPage.jsx'
import CreditAgingPage from './CreditAgingPage.jsx'
import CustomerAccountModal from './CustomerAccountModal.jsx'
import DashboardPage from './DashboardPage.jsx'
import InventoryPage from './InventoryPage.jsx'
import InvoicesPage from './InvoicesPage.jsx'
import PosPage from './PosPage.jsx'
import PurchasesPage from './PurchasesPage.jsx'
import ReportsPage from './ReportsPage.jsx'
import BackupRestorePage from './BackupRestorePage.jsx'
import { company } from './company.js'
import { buildApiUrl, generateIdempotencyKey, getCloudWakeBackoffDelay, isFinancialMutation, resolveApiBaseUrl, resolveConnectionMode, wakeCloudBackendIfNeeded } from './syncClient.js'
import './App.css'
import './theme-creative.css'

const navigationItems = [
  { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { id: 'pos', label: 'Billing Sales', Icon: ShoppingCart },
  { id: 'invoices', label: 'Invoices', Icon: ReceiptText },
  { id: 'products', label: 'Products', Icon: PackageSearch },
  { id: 'inventory', label: 'Inventory', Icon: Warehouse },
  { id: 'purchases', label: 'Purchases', Icon: PackagePlus },
  { id: 'customers', label: 'Customers', Icon: UsersRound },
  { id: 'credit-aging', label: 'Credit Aging', Icon: Clock },
  { id: 'reports', label: 'Reports', Icon: BarChart3 },
  { id: 'backup', label: 'Backup & Restore', Icon: DatabaseBackup },
]

const emptyForm = {
  username: '',
  displayName: '',
  password: '',
  currentPassword: '',
  newPassword: '',
}

const currentDate = new Intl.DateTimeFormat(company.locale, {
  dateStyle: 'medium',
  timeZone: company.timeZone,
}).format(new Date())

const SESSION_KEY = 'autospare_session'
const SESSION_EXPIRED_MESSAGE = 'Your session expired. Please sign in again.'

function readStoredSession() {
  try {
    const stored = localStorage.getItem(SESSION_KEY)
    if (!stored) return null
    const session = JSON.parse(stored)
    if (!session?.accessToken) {
      localStorage.removeItem(SESSION_KEY)
      return null
    }
    if (session.expiresAt && Date.parse(session.expiresAt) <= Date.now()) {
      localStorage.removeItem(SESSION_KEY)
      return null
    }
    return session
  } catch {
    localStorage.removeItem(SESSION_KEY)
    return null
  }
}

function App() {
  const [setupRequired, setSetupRequired] = useState(null)
  const [setupRetryKey, setSetupRetryKey] = useState(0)
  const [form, setForm] = useState(emptyForm)
  const [session, setSession] = useState(readStoredSession)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(false)
  const [view, setView] = useState('dashboard')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [accountCustomerId, setAccountCustomerId] = useState(null)
  const [reportRefreshKey, setReportRefreshKey] = useState(0)
  const [prefillProductBarcode, setPrefillProductBarcode] = useState(null)
  const [overdueNotifications, setOverdueNotifications] = useState({ activeCount: 0, notifications: [] })
  const [bellOpen, setBellOpen] = useState(false)
  const [overdueBannerDismissed, setOverdueBannerDismissed] = useState(false)
  const [apiBaseUrl, setApiBaseUrl] = useState('')
  const [apiBaseReady, setApiBaseReady] = useState(false)
  const [connectionMode, setConnectionMode] = useState('local')
  const [cloudWakingMessage, setCloudWakingMessage] = useState('')
  const [backendError, setBackendError] = useState('')
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true))
  const [lastSyncAt, setLastSyncAt] = useState(null)
  const [installPrompt, setInstallPrompt] = useState(null)
  const shellClassName = [
    'workspace-shell',
    sidebarCollapsed ? 'sidebar-collapsed' : '',
    mobileNavOpen ? 'mobile-nav-open' : '',
  ].filter(Boolean).join(' ')
  const MobileNavIcon = mobileNavOpen ? X : Menu

  useEffect(() => {
    let active = true
    resolveApiBaseUrl().then(async (url) => {
      const mode = await resolveConnectionMode(url)
      if (!active) return
      setApiBaseUrl(url)
      setConnectionMode(mode)
      setApiBaseReady(true)
    })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true)
      setReportRefreshKey((current) => current + 1)
    }
    const handleOffline = () => setIsOnline(false)
    const handleInstallPrompt = (event) => {
      event.preventDefault()
      setInstallPrompt(event)
    }
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    window.addEventListener('beforeinstallprompt', handleInstallPrompt)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt)
    }
  }, [])

  useEffect(() => {
    if (!apiBaseReady) return
    let active = true
    let retryTimer = null
    let activeController = null

    const healthUrl = buildApiUrl(apiBaseUrl, '/api/auth/setup-required')
    const checkHealth = async (timeoutMs) => {
      activeController = new AbortController()
      const timeoutId = window.setTimeout(() => activeController?.abort(), timeoutMs)
      try {
        const response = await fetch(healthUrl, { signal: activeController.signal })
        if (!response.ok) throw new Error('Backend health check failed.')
        const body = await response.json()
        if (typeof body.required !== 'boolean') throw new Error('Invalid backend setup response.')
        return body
      } finally {
        window.clearTimeout(timeoutId)
        activeController = null
      }
    }

    const startTime = Date.now()
    let wakeTriggered = false
    let attempt = 0
    const maxCloudWaitMs = 150000

    const attemptConnect = async () => {
      const timeoutMs = connectionMode === 'cloud' ? 8000 : 5000
      try {
        const body = await checkHealth(timeoutMs)
        if (!active) return
        setCloudWakingMessage('')
        setBackendError('')
        setSetupRequired(body.required)
        setError('')
        if (attempt > 0) {
          setReportRefreshKey((current) => current + 1)
        }
      } catch {
        if (!active) return
        if (connectionMode !== 'cloud') {
          setCloudWakingMessage('')
          setBackendError('Cannot reach the AutoSpare backend.')
          setError('Cannot reach the AutoSpare backend.')
          return
        }
        const elapsedMs = Date.now() - startTime
        if (elapsedMs >= maxCloudWaitMs) {
          setCloudWakingMessage('')
          const message = 'Unable to connect to the Evercare Autozone cloud server. It may still be starting up or temporarily unavailable.'
          setBackendError(message)
          setError(message)
          return
        }
        if (!wakeTriggered) {
          wakeTriggered = true
          wakeCloudBackendIfNeeded(apiBaseUrl, { force: setupRetryKey > 0 })
        }
        const elapsedSec = Math.max(1, Math.floor(elapsedMs / 1000))
        setCloudWakingMessage(`Connecting to server… (${elapsedSec}s). Waking up cloud backend, please wait.`)
        const delayMs = getCloudWakeBackoffDelay(attempt)
        attempt += 1
        retryTimer = window.setTimeout(() => {
          if (active) attemptConnect()
        }, delayMs)
      }
    }

    attemptConnect()

    return () => {
      active = false
      if (activeController) {
        activeController.abort()
      }
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer)
      }
    }
  }, [apiBaseReady, apiBaseUrl, connectionMode, setupRetryKey])

  useEffect(() => {
    if (!apiBaseReady) return
    const originalFetch = window.fetch.bind(window)
    window.fetch = async (input, init = {}) => {
      const rawUrl = String(typeof input === 'string' ? input : input?.url || '')
      const isApiRequest = rawUrl.startsWith('/api/') || rawUrl.startsWith('/actuator/')
      const targetUrl = isApiRequest ? buildApiUrl(apiBaseUrl, rawUrl) : rawUrl
      const nextInit = { ...init }
      if (isApiRequest && isFinancialMutation(rawUrl, nextInit.method || 'GET')) {
        const headers = new Headers(nextInit.headers || {})
        if (!headers.has('Idempotency-Key')) {
          headers.set('Idempotency-Key', generateIdempotencyKey())
        }
        nextInit.headers = headers
      }
      try {
        const response = await originalFetch(targetUrl, nextInit)
        if (isApiRequest) {
          setIsOnline(true)
          if (response.ok) {
            setLastSyncAt(new Date())
          }
        }
        const isProtectedApi = rawUrl.includes('/api/')
          && !rawUrl.includes('/api/auth/')
          && !rawUrl.includes('/api/health')
        if (isProtectedApi && (response.status === 401 || response.status === 403)) {
          localStorage.removeItem(SESSION_KEY)
          setSession(null)
          setError(SESSION_EXPIRED_MESSAGE)
        }
        return response
      } catch (caught) {
        if (isApiRequest) {
          setIsOnline(false)
        }
        throw caught
      }
    }
    return () => {
      window.fetch = originalFetch
    }
  }, [apiBaseReady, apiBaseUrl])

  useEffect(() => {
    if (!apiBaseReady || !session?.accessToken) {
      return undefined
    }
    const streamUrl = buildApiUrl(
      apiBaseUrl,
      `/api/sync/events?token=${encodeURIComponent(session.accessToken)}`,
    )
    let eventSource
    try {
      eventSource = new EventSource(streamUrl)
      eventSource.addEventListener('sync', () => {
        setIsOnline(true)
        setLastSyncAt(new Date())
        setReportRefreshKey((current) => current + 1)
      })
      eventSource.onopen = () => {
        setIsOnline(true)
        setLastSyncAt(new Date())
      }
      eventSource.onerror = () => {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setIsOnline(false)
        }
      }
    } catch {
      // Fallback: manual / view-change refresh remains active.
    }
    return () => {
      if (eventSource) {
        eventSource.close()
      }
    }
  }, [apiBaseReady, apiBaseUrl, session?.accessToken])

  useEffect(() => {
    if (!session?.accessToken) {
      setOverdueNotifications({ activeCount: 0, notifications: [] })
      setBellOpen(false)
      return
    }
    let active = true
    fetch('/api/credit-aging/notifications', {
      headers: { Authorization: `Bearer ${session.accessToken}` },
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (active && data) {
          setOverdueNotifications({
            activeCount: Number(data.activeCount || 0),
            notifications: Array.isArray(data.notifications) ? data.notifications : [],
          })
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [session?.accessToken, reportRefreshKey, view])

  const updateForm = (event) => {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }))
  }

  const submit = async (event) => {
    event.preventEvent?.()
    event.preventDefault()
    setError('')
    setNotice('')
    setLoading(true)

    const path = setupRequired ? '/api/auth/setup' : '/api/auth/login'
    const body = setupRequired
      ? {
          username: form.username,
          displayName: form.displayName,
          password: form.password,
        }
      : {
          username: form.username,
          password: form.password,
        }

    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'Authentication failed')

      localStorage.setItem(SESSION_KEY, JSON.stringify(data))
      setSession(data)
      setSetupRequired(false)
      setForm(emptyForm)
      setNotice(setupRequired ? 'Owner account created successfully.' : 'Login successful.')
    } catch (caught) {
      setError(caught.message)
    } finally {
      setLoading(false)
    }
  }

  const logout = () => {
    localStorage.removeItem(SESSION_KEY)
    setSession(null)
    setNotice('Signed out successfully.')
  }

  const navigate = (nextView) => {
    setView(nextView)
    setMobileNavOpen(false)
  }

  const changePassword = async (event) => {
    event.preventDefault()
    setError('')
    setNotice('')
    setLoading(true)

    try {
      const response = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.accessToken}`,
        },
        body: JSON.stringify({
          currentPassword: form.currentPassword,
          newPassword: form.newPassword,
        }),
      })
      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.message || 'Password change failed')
      }
      setForm(emptyForm)
      setNotice('Password changed successfully.')
    } catch (caught) {
      setError(caught.message)
    } finally {
      setLoading(false)
    }
  }

  if (session) {
    return (
      <main className={shellClassName}>
        <aside className="sidebar">
          <button
            type="button"
            className="mobile-nav-close"
            aria-label="Close navigation menu"
            onClick={() => setMobileNavOpen(false)}
          >
            <X size={20} />
          </button>
          <div className="sidebar-brand">
            <img className="sidebar-logo" src={company.logoPath} alt={company.applicationName} />
            <div className="sidebar-brand-copy">
              <strong>{company.applicationName}</strong>
              <span>Workshop control</span>
            </div>
          </div>
          <nav id="primary-navigation" aria-label="Main navigation">
            {navigationItems.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                className={view === id ? 'nav-item active' : 'nav-item'}
                onClick={() => navigate(id)}
                title={sidebarCollapsed ? label : undefined}
                aria-current={view === id ? 'page' : undefined}
              >
                <Icon size={19} />
                <span className="nav-label">{label}</span>
              </button>
            ))}
          </nav>
          <button
            type="button"
            className={view === 'password' ? 'nav-item password-link active' : 'nav-item password-link'}
            onClick={() => navigate('password')}
            title={sidebarCollapsed ? 'Change password' : undefined}
            aria-current={view === 'password' ? 'page' : undefined}
          >
            <LockKeyhole size={19} />
            <span className="nav-label">Change password</span>
          </button>
        </aside>

        {mobileNavOpen && (
          <button
            type="button"
            className="sidebar-backdrop"
            aria-label="Close navigation menu"
            onClick={() => setMobileNavOpen(false)}
          />
        )}

        <div className="workspace-main">
          <header className="topbar">
            <div className="topbar-brandline">
              <button
                type="button"
                className="mobile-nav-toggle"
                aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileNavOpen}
                aria-controls="primary-navigation"
                onClick={() => {
                  setSidebarCollapsed(false)
                  setMobileNavOpen((open) => !open)
                }}
              >
                <MobileNavIcon size={20} />
              </button>
              <button
                type="button"
                className="sidebar-collapse-toggle"
                aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                aria-expanded={!sidebarCollapsed}
                onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
              >
                {sidebarCollapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}
              </button>
              <div className="topbar-welcome">
                <span className="topbar-label">{company.legalName}</span>
                <strong>Welcome, {session.displayName}</strong>
              </div>
            </div>
            <div className="topbar-actions">
              <div
                className={`sync-status-pill ${isOnline ? 'online' : 'offline'}`}
                role="status"
                aria-live="polite"
                title={lastSyncAt ? `Last synced at ${lastSyncAt.toLocaleTimeString(company.locale)}` : 'Waiting for sync'}
              >
                {isOnline ? <Wifi size={14} /> : <WifiOff size={14} />}
                <span>
                  {connectionMode === 'cloud' ? 'Cloud' : 'Local'} · {isOnline
                    ? (lastSyncAt ? `Synced ${lastSyncAt.toLocaleTimeString(company.locale, { hour: '2-digit', minute: '2-digit' })}` : 'Connected')
                    : 'Offline'}
                </span>
              </div>
              {installPrompt && (
                <button
                  type="button"
                  className="secondary-button install-pwa-btn"
                  onClick={async () => {
                    try {
                      await installPrompt.prompt()
                      await installPrompt.userChoice
                    } finally {
                      setInstallPrompt(null)
                    }
                  }}
                >
                  <Download size={15} /> Install App
                </button>
              )}
              <div className="notification-bell-wrap">
                <button
                  type="button"
                  className={`notification-bell-btn ${overdueNotifications.activeCount > 0 ? 'has-alerts' : ''}`}
                  aria-label={`Overdue credit notifications (${overdueNotifications.activeCount})`}
                  aria-expanded={bellOpen}
                  onClick={() => setBellOpen((open) => !open)}
                >
                  <Bell size={18} />
                  {overdueNotifications.activeCount > 0 && (
                    <span className="notification-badge">{overdueNotifications.activeCount}</span>
                  )}
                </button>
                {bellOpen && (
                  <div className="notification-dropdown" role="dialog" aria-label="Overdue credit notifications">
                    <div className="notification-dropdown-head">
                      <strong>Overdue Credit Alerts ({overdueNotifications.activeCount})</strong>
                      <button type="button" className="text-button" onClick={() => setBellOpen(false)}>Close</button>
                    </div>
                    {overdueNotifications.notifications.length === 0 ? (
                      <div className="notification-empty">No overdue credit accounts (60+ days).</div>
                    ) : (
                      <div className="notification-list">
                        {overdueNotifications.notifications.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            className="notification-item overdue"
                            onClick={() => {
                              setBellOpen(false)
                              setAccountCustomerId(item.customerId)
                            }}
                          >
                            <div className="notification-item-top">
                              <strong>{item.customerName}</strong>
                              <span className="aging-badge overdue">{item.overdueDays}d OVERDUE</span>
                            </div>
                            <div className="notification-item-meta">
                              <span>{item.invoiceNo}</span>
                              <span>{item.customerPhone || 'No phone'}</span>
                            </div>
                            <div className="notification-item-meta">
                              <span>Since {new Date(item.originalCreditDate).toLocaleDateString(company.locale)}</span>
                              <strong>{company.currency} {Number(item.outstandingAmount).toFixed(2)}</strong>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="notification-dropdown-foot">
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => {
                          setBellOpen(false)
                          navigate('credit-aging')
                        }}
                      >
                        Open Credit Aging
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <time className="topbar-date">{currentDate}</time>
              <button className="secondary-button" type="button" onClick={logout}>Sign out</button>
            </div>
          </header>

          {cloudWakingMessage && (
            <div className="workspace-message loading-banner" role="status" aria-live="polite">
              {cloudWakingMessage}
            </div>
          )}

          {backendError && !cloudWakingMessage && (
            <div className="offline-status-banner" role="alert">
              <WifiOff size={17} />
              <span style={{ flex: 1 }}>{backendError}</span>
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  setBackendError('')
                  setError('')
                  setSetupRetryKey((current) => current + 1)
                }}
              >
                Retry connection
              </button>
            </div>
          )}

          {!isOnline && (
            <div className="offline-status-banner" role="alert">
              <WifiOff size={17} />
              <span>
                <strong>You are offline.</strong> Sales and payments require an active connection to the central server and will not be submitted while disconnected.
              </span>
            </div>
          )}

          {overdueNotifications.activeCount > 0 && !overdueBannerDismissed && (
            <div className="overdue-alert-banner" role="alert">
              <div className="overdue-alert-copy">
                <AlertTriangle size={18} />
                <span>
                  <strong>{overdueNotifications.activeCount} overdue credit {overdueNotifications.activeCount === 1 ? 'transaction' : 'transactions'}</strong>
                  {' '}have reached 60+ days past their original credit date.
                </span>
              </div>
              <div className="overdue-alert-actions">
                <button type="button" className="primary-button" onClick={() => navigate('credit-aging')}>
                  Review overdue
                </button>
                <button
                  type="button"
                  className="modal-close"
                  aria-label="Dismiss overdue alert"
                  onClick={() => setOverdueBannerDismissed(true)}
                >
                  <X size={16} />
                </button>
              </div>
            </div>
          )}

          {notice && <div className="success-message workspace-message">{notice}</div>}
          {error && <div className="error-message workspace-message">{error}</div>}

          {view === 'dashboard' && (
            <DashboardPage
              token={session.accessToken}
              onNavigate={navigate}
              refreshKey={reportRefreshKey}
            />
          )}

          {view === 'products' && (
            <ProductsPage
              token={session.accessToken}
              prefillBarcode={prefillProductBarcode}
              onPrefillConsumed={() => setPrefillProductBarcode(null)}
            />
          )}
          {view === 'customers' && <CustomersPage token={session.accessToken} />}
          {view === 'inventory' && (
            <InventoryPage
              token={session.accessToken}
              onCreateProductWithBarcode={(barcode) => {
                setPrefillProductBarcode({ barcode, key: Date.now() })
                navigate('products')
              }}
            />
          )}
          {view === 'purchases' && <PurchasesPage token={session.accessToken} />}
          {view === 'pos' && <PosPage token={session.accessToken} />}
          {view === 'invoices' && <InvoicesPage token={session.accessToken} onNewSale={() => navigate('pos')} />}
          {view === 'credit-aging' && (
            <CreditAgingPage
              token={session.accessToken}
              onViewCustomer={setAccountCustomerId}
              refreshKey={reportRefreshKey}
            />
          )}
          {view === 'reports' && (
            <ReportsPage
              key={reportRefreshKey}
              token={session.accessToken}
              onViewCustomer={setAccountCustomerId}
            />
          )}
          {view === 'backup' && (
            <BackupRestorePage
              connectionMode={connectionMode}
              token={session.accessToken}
            />
          )}

          {view !== 'dashboard' && view !== 'password'
            && !['products', 'customers', 'credit-aging', 'inventory', 'purchases', 'pos', 'invoices', 'reports', 'backup'].includes(view) && (
            <section className="dashboard">
              <div className="page-heading">
                <span className="eyebrow">Coming in the next development phase</span>
                <h1>{view === 'pos' ? 'Billing Sales' : view[0].toUpperCase() + view.slice(1)}</h1>
              </div>
              <div className="empty-dashboard">
                <LayoutDashboard size={36} />
                <h2>Module not implemented yet</h2>
                <p>Core authentication is working. This module is next in the build sequence.</p>
              </div>
            </section>
          )}

          {view === 'password' && (
            <section className="dashboard password-page">
              <div className="page-heading">
                <span className="eyebrow">Account security</span>
                <h1>Change password</h1>
              </div>
              <form className="password-form password-card" onSubmit={changePassword}>
                <label>
                  Current password
                  <input name="currentPassword" type="password" value={form.currentPassword} onChange={updateForm} required />
                </label>
                <label>
                  New password
                  <input name="newPassword" type="password" minLength="8" value={form.newPassword} onChange={updateForm} required />
                </label>
                <button className="primary-button" type="submit" disabled={loading}>
                  <LockKeyhole size={18} />
                  {loading ? 'Updating...' : 'Update password'}
                </button>
              </form>
            </section>
          )}
          {accountCustomerId !== null && (
            <CustomerAccountModal
              token={session.accessToken}
              customerId={accountCustomerId}
              onClose={() => setAccountCustomerId(null)}
              onPaymentRecorded={() => setReportRefreshKey((current) => current + 1)}
            />
          )}
        </div>

        <nav className="mobile-bottom-nav" aria-label="Quick mobile navigation">
          {[
            { id: 'dashboard', label: 'Home', Icon: LayoutDashboard },
            { id: 'pos', label: 'Sell', Icon: ShoppingCart },
            { id: 'invoices', label: 'Invoices', Icon: ReceiptText },
            { id: 'customers', label: 'Customers', Icon: UsersRound },
            { id: 'credit-aging', label: 'Aging', Icon: Clock },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={view === id ? 'mobile-bottom-item active' : 'mobile-bottom-item'}
              onClick={() => navigate(id)}
            >
              <Icon size={18} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </main>
    )
  }

  if (setupRequired === null) {
    return (
      <main className="phase-shell">
        {error ? (
          <section className="auth-card backend-error-card">
            <span className="eyebrow">Connection problem</span>
            <h2>Backend unavailable</h2>
            <div className="error-message" role="alert">{error}</div>
            <p>
              {connectionMode === 'cloud'
                ? 'The cloud server may still be waking up from sleep. Click Retry connection to check again.'
                : 'Start the backend on port 8080, then retry.'}
            </p>
            <button
              className="primary-button"
              type="button"
              onClick={() => {
                setError('')
                setBackendError('')
                setSetupRetryKey((current) => current + 1)
              }}
            >
              Retry connection
            </button>
          </section>
        ) : (
          <div className="loading-card" role="status">
            {cloudWakingMessage || (connectionMode === 'cloud' ? 'Connecting to server…' : 'Loading...')}
          </div>
        )}
      </main>
    )
  }

  return (
    <main className="auth-shell">
      <section className="brand-panel">
        <div className="brand-panel-glow" aria-hidden="true" />
        <div className="brand-stripes" aria-hidden="true" />
        <div className="brand-panel-logo">
          <img src={company.logoPath} alt={company.applicationName} />
        </div>
        <span>{company.legalName}</span>
        <h1>The workshop, fully in gear.</h1>
        <p>Owner access for billing, inventory, purchasing, credit, and reports — built around the counter, not a spreadsheet.</p>
        <ul className="brand-pills">
          <li>Live billing</li>
          <li>Stock control</li>
          <li>Customer credit</li>
        </ul>
        <div className="brand-contact">
          <span>{company.phone}</span>
          <span>{company.email}</span>
          <span>{company.address}</span>
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <span className="eyebrow">{setupRequired ? 'First-time setup' : 'Owner access'}</span>
          <h2>{setupRequired ? 'Create owner account' : 'Sign in'}</h2>
          {error && <div className="error-message">{error}</div>}
          {notice && <div className="success-message">{notice}</div>}

          <form onSubmit={submit}>
            <label>
              Username
              <div className="input-wrap">
                <UserRound size={18} />
                <input
                  name="username"
                  value={form.username}
                  onChange={updateForm}
                  autoComplete="username"
                  required
                />
              </div>
            </label>

            {setupRequired && (
              <label>
                Display name
                <div className="input-wrap">
                  <UserRound size={18} />
                  <input
                    name="displayName"
                    value={form.displayName}
                    onChange={updateForm}
                    required
                  />
                </div>
              </label>
            )}

            <label>
              Password
              <div className="input-wrap">
                <LockKeyhole size={18} />
                <input
                  name="password"
                  type="password"
                  value={form.password}
                  onChange={updateForm}
                  autoComplete={setupRequired ? 'new-password' : 'current-password'}
                  minLength={setupRequired ? 8 : undefined}
                  required
                />
              </div>
            </label>

            <button className="primary-button" type="submit" disabled={loading}>
              <LogIn size={18} />
              {loading ? 'Please wait...' : setupRequired ? 'Create account' : 'Sign in'}
            </button>
          </form>
        </div>
      </section>
    </main>
  )
}

export default App
