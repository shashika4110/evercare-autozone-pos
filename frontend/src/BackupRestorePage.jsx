import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  DatabaseBackup,
  Download,
  FolderOpen,
  HardDrive,
  RotateCcw,
  ShieldAlert,
  Upload,
  Usb,
} from 'lucide-react'

const formatBytes = (bytes) => {
  if (typeof bytes !== 'number' || Number.isNaN(bytes)) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function parseDownloadFilename(contentDisposition, fallbackName) {
  if (!contentDisposition) return fallbackName
  const match = /filename\*?=(?:UTF-8''|")?([^";\n]+)"?/i.exec(contentDisposition)
  if (!match || !match[1]) return fallbackName
  return decodeURIComponent(match[1].trim())
}

async function readErrorMessage(response, fallback) {
  try {
    const contentType = response.headers.get('content-type') || ''
    if (contentType.includes('application/json')) {
      const body = await response.json()
      if (body?.message) return body.message
    } else {
      const text = await response.text()
      if (text) return text
    }
  } catch {
    // Ignore parse failure and use fallback.
  }
  return fallback
}

export default function BackupRestorePage({ connectionMode = 'local', token = '' }) {
  const isCloudMode = connectionMode === 'cloud'
  const desktop = !isCloudMode && typeof window !== 'undefined' ? window.evercareDesktop : null
  const fileInputRef = useRef(null)

  const [destinations, setDestinations] = useState([])
  const [selectedDestination, setSelectedDestination] = useState('')
  const [customDestination, setCustomDestination] = useState('')
  const [restoreFile, setRestoreFile] = useState('')
  const [cloudRestoreFile, setCloudRestoreFile] = useState(null)
  const [restoreValid, setRestoreValid] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const [busyAction, setBusyAction] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [cloudStatus, setCloudStatus] = useState({
    checked: false,
    available: false,
    database: '',
    message: '',
  })

  const loadDestinations = useCallback(async () => {
    if (!desktop?.listBackupDestinations) return
    try {
      const list = await desktop.listBackupDestinations()
      setDestinations(Array.isArray(list) ? list : [])
      if (Array.isArray(list) && list.length > 0) {
        setSelectedDestination((current) => current || list[0].path)
      }
    } catch {
      // Destination list is optional; user can still browse manually.
    }
  }, [desktop])

  const loadCloudStatus = useCallback(async () => {
    if (!isCloudMode || !token) return
    try {
      const response = await fetch('/api/backup/status', {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) {
        const message = await readErrorMessage(response, 'Unable to check cloud backup service status.')
        setCloudStatus({ checked: true, available: false, database: '', message })
        return
      }
      const data = await response.json()
      setCloudStatus({
        checked: true,
        available: Boolean(data?.available),
        database: data?.database || '',
        message: data?.message || '',
      })
    } catch {
      setCloudStatus({
        checked: true,
        available: false,
        database: '',
        message: 'Unable to reach cloud backup service.',
      })
    }
  }, [isCloudMode, token])

  useEffect(() => {
    if (isCloudMode) {
      loadCloudStatus()
    } else {
      loadDestinations()
    }
  }, [isCloudMode, loadCloudStatus, loadDestinations])

  const effectiveDestination = customDestination || selectedDestination

  const handleChooseDestination = async () => {
    if (!desktop?.chooseBackupDestination) return
    setError('')
    const result = await desktop.chooseBackupDestination()
    if (result?.ok && result.destinationDir) {
      setCustomDestination(result.destinationDir)
      setSelectedDestination(result.destinationDir)
    }
  }

  const handleDesktopBackup = async () => {
    if (!desktop?.backupDatabase) return
    setError('')
    setNotice('')
    setBusyAction('backup')
    try {
      const result = await desktop.backupDatabase(effectiveDestination || undefined)
      if (!result?.ok) {
        throw new Error(result?.message || 'Database backup failed.')
      }
      const sizeText = result.size ? ` (${formatBytes(result.size)})` : ''
      setNotice(`Backup created${sizeText}: ${result.filePath}`)
    } catch (caught) {
      setError(caught.message)
    } finally {
      setBusyAction('')
    }
  }

  const handleCloudBackup = async () => {
    if (!token) return
    setError('')
    setNotice('')
    setBusyAction('backup')
    try {
      const response = await fetch('/api/backup/download', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) {
        throw new Error(await readErrorMessage(response, 'Cloud database backup failed.'))
      }
      const blob = await response.blob()
      const filename = parseDownloadFilename(
        response.headers.get('content-disposition'),
        `evercare_cloud_backup_${new Date().toISOString().slice(0, 10)}.dump`,
      )
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      setNotice(`Cloud backup downloaded (${formatBytes(blob.size)}): ${filename}`)
    } catch (caught) {
      setError(caught.message || 'Cloud database backup failed.')
    } finally {
      setBusyAction('')
    }
  }

  const handleChooseRestoreFile = async () => {
    if (!desktop?.chooseRestoreFile) return
    setError('')
    setNotice('')
    const result = await desktop.chooseRestoreFile()
    if (!result?.ok) return
    setRestoreFile(result.filePath || '')
    if (result.valid === false) {
      setRestoreValid(false)
      setError(result.message || 'The selected file is not a valid Evercare Autozone backup.')
    } else {
      setRestoreValid(true)
    }
  }

  const handleCloudFileSelected = async (event) => {
    const file = event.target.files?.[0] || null
    setError('')
    setNotice('')
    setCloudRestoreFile(file)
    setRestoreValid(false)
    if (!file || !token) return

    setBusyAction('validate')
    try {
      const formData = new FormData()
      formData.append('file', file)
      const response = await fetch('/api/backup/validate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      })
      if (!response.ok) {
        throw new Error(await readErrorMessage(response, 'Unable to validate backup file.'))
      }
      const result = await response.json()
      if (!result?.valid) {
        setRestoreValid(false)
        setError(result?.message || 'The selected file is not a valid Evercare Autozone backup.')
      } else {
        setRestoreValid(true)
      }
    } catch (caught) {
      setRestoreValid(false)
      setError(caught.message || 'Unable to validate backup file.')
    } finally {
      setBusyAction('')
    }
  }

  const handleDesktopRestore = async (event) => {
    event.preventDefault()
    if (!desktop?.restoreDatabase) return
    if (!restoreFile || !restoreValid) {
      setError('Select a valid .dump backup file before restoring.')
      return
    }
    if (confirmation.trim() !== 'RESTORE') {
      setError('Type RESTORE in all caps to confirm replacing the current database.')
      return
    }
    setError('')
    setNotice('')
    setBusyAction('restore')
    try {
      const result = await desktop.restoreDatabase(restoreFile, confirmation.trim())
      if (!result?.ok) {
        throw new Error(result?.message || 'Database restore failed.')
      }
      setConfirmation('')
      setNotice(
        `Database restored successfully. Automatic pre-restore safety backup saved to: ${result.safetyBackupPath}`,
      )
    } catch (caught) {
      setError(caught.message)
    } finally {
      setBusyAction('')
    }
  }

  const handleCloudRestore = async (event) => {
    event.preventDefault()
    if (!token) return
    if (!cloudRestoreFile || !restoreValid) {
      setError('Select a valid .dump backup file before restoring.')
      return
    }
    if (confirmation.trim() !== 'RESTORE') {
      setError('Type RESTORE in all caps to confirm replacing the current cloud database.')
      return
    }
    setError('')
    setNotice('')
    setBusyAction('restore')
    try {
      const formData = new FormData()
      formData.append('file', cloudRestoreFile)
      formData.append('confirmation', confirmation.trim())
      const response = await fetch('/api/backup/restore', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      })
      if (!response.ok) {
        throw new Error(await readErrorMessage(response, 'Cloud database restore failed.'))
      }
      const result = await response.json()
      setConfirmation('')
      setCloudRestoreFile(null)
      setRestoreValid(false)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
      setNotice(
        `${result?.message || 'Cloud database restored successfully.'} Pre-restore safety backup created (${result?.safetyBackupName || 'verified'}).`,
      )
    } catch (caught) {
      setError(caught.message || 'Cloud database restore failed.')
    } finally {
      setBusyAction('')
    }
  }

  const cloudReady = isCloudMode && cloudStatus.checked && cloudStatus.available
  const localReady = !isCloudMode && Boolean(desktop)
  const controlsEnabled = isCloudMode ? cloudReady : localReady

  return (
    <section className="dashboard backup-restore-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">
            {isCloudMode ? 'Cloud system maintenance' : 'System maintenance'}
          </span>
          <h1>Backup &amp; Restore</h1>
          <p>
            {isCloudMode
              ? 'Download full PostgreSQL backups from your cloud database, or safely restore from a verified .dump file.'
              : 'Save database backups to this PC or a USB drive, and safely restore from a verified backup.'}
          </p>
        </div>
        {!isCloudMode && desktop?.openBackupFolder && (
          <button
            type="button"
            className="secondary-button"
            onClick={() => desktop.openBackupFolder()}
          >
            <FolderOpen size={17} />
            Open backup folder
          </button>
        )}
      </div>

      {!isCloudMode && !desktop && (
        <div className="error-message">
          <AlertCircle size={17} />
          Local Backup &amp; Restore controls are available when running inside the Evercare Autozone desktop app.
        </div>
      )}

      {isCloudMode && cloudStatus.checked && !cloudStatus.available && (
        <div className="error-message workspace-message">
          <AlertCircle size={17} />
          <span>{cloudStatus.message || 'Cloud backup tools are currently unavailable on the server.'}</span>
        </div>
      )}

      {isCloudMode && cloudStatus.checked && cloudStatus.available && (
        <div className="muted-copy" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
          <Cloud size={16} />
          <span>
            Connected to cloud database{cloudStatus.database ? `: ` : '.'}
            {cloudStatus.database && <code>{cloudStatus.database}</code>}
          </span>
        </div>
      )}

      {notice && (
        <div className="success-message workspace-message">
          <CheckCircle2 size={17} />
          {notice}
        </div>
      )}

      {error && (
        <div className="error-message workspace-message">
          <AlertCircle size={17} />
          {error}
        </div>
      )}

      <div className="dashboard-grid">
        <article className="panel-card">
          <div className="panel-header">
            <div>
              <h2>{isCloudMode ? 'Backup Cloud Database' : 'Backup Database'}</h2>
              <p>
                {isCloudMode
                  ? 'Generate a full PostgreSQL backup (.dump) from the cloud database and download it to this device.'
                  : 'Create a full PostgreSQL backup (.dump) to a local folder or USB drive.'}
              </p>
            </div>
            <DatabaseBackup size={22} />
          </div>

          <div className="form-grid" style={{ gap: '14px', marginTop: '12px' }}>
            {!isCloudMode && (
              <>
                <label>
                  Backup destination
                  <select
                    value={customDestination ? '__custom__' : selectedDestination}
                    onChange={(e) => {
                      if (e.target.value === '__custom__') return
                      setCustomDestination('')
                      setSelectedDestination(e.target.value)
                    }}
                    disabled={!controlsEnabled || Boolean(busyAction)}
                  >
                    {destinations.map((dest) => (
                      <option key={dest.path} value={dest.path}>
                        {dest.label}
                        {typeof dest.freeSpace === 'number' ? ` — ${formatBytes(dest.freeSpace)} free` : ''}
                      </option>
                    ))}
                    {customDestination && (
                      <option value="__custom__">Custom: {customDestination}</option>
                    )}
                  </select>
                </label>

                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={handleChooseDestination}
                    disabled={!controlsEnabled || Boolean(busyAction)}
                  >
                    <Usb size={17} />
                    Browse folder / USB drive…
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={loadDestinations}
                    disabled={!controlsEnabled || Boolean(busyAction)}
                  >
                    <HardDrive size={17} />
                    Refresh drives
                  </button>
                </div>

                {effectiveDestination && (
                  <p className="muted-copy" style={{ wordBreak: 'break-all' }}>
                    Destination path: <code>{effectiveDestination}</code>
                  </p>
                )}
              </>
            )}

            <button
              type="button"
              className="primary-button"
              onClick={isCloudMode ? handleCloudBackup : handleDesktopBackup}
              disabled={!controlsEnabled || Boolean(busyAction)}
            >
              {isCloudMode ? <Download size={18} /> : <DatabaseBackup size={18} />}
              {busyAction === 'backup'
                ? 'Creating backup…'
                : (isCloudMode ? 'Download Cloud Backup (.dump)' : 'Backup Database')}
            </button>
          </div>
        </article>

        <article className="panel-card">
          <div className="panel-header">
            <div>
              <h2>{isCloudMode ? 'Restore Cloud Database' : 'Restore Database'}</h2>
              <p>An automatic safety backup is created before every restore. Failed restores roll back cleanly.</p>
            </div>
            <RotateCcw size={22} />
          </div>

          <form
            className="form-grid"
            style={{ gap: '14px', marginTop: '12px' }}
            onSubmit={isCloudMode ? handleCloudRestore : handleDesktopRestore}
          >
            {isCloudMode ? (
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".dump"
                  style={{ display: 'none' }}
                  onChange={handleCloudFileSelected}
                  disabled={!controlsEnabled || Boolean(busyAction)}
                />
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={!controlsEnabled || Boolean(busyAction)}
                >
                  <Upload size={17} />
                  {busyAction === 'validate' ? 'Validating backup…' : 'Select .dump backup file…'}
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={handleChooseRestoreFile}
                  disabled={!controlsEnabled || Boolean(busyAction)}
                >
                  <FolderOpen size={17} />
                  Select .dump backup file…
                </button>
              </div>
            )}

            {isCloudMode && cloudRestoreFile && (
              <p className="muted-copy" style={{ wordBreak: 'break-all' }}>
                Selected file: <code>{cloudRestoreFile.name}</code> ({formatBytes(cloudRestoreFile.size)})
              </p>
            )}

            {!isCloudMode && restoreFile && (
              <p className="muted-copy" style={{ wordBreak: 'break-all' }}>
                Selected file: <code>{restoreFile}</code>
              </p>
            )}

            <div className="warning-banner" style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
              <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>
                Restoring replaces current {isCloudMode ? 'cloud ' : ''}POS records with the selected backup. Type <strong>RESTORE</strong> below to confirm.
              </span>
            </div>

            <label>
              Type RESTORE to confirm
              <input
                type="text"
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                placeholder="RESTORE"
                disabled={!controlsEnabled || Boolean(busyAction)}
              />
            </label>

            <button
              type="submit"
              className="primary-button"
              disabled={
                !controlsEnabled
                || (isCloudMode ? !cloudRestoreFile : !restoreFile)
                || !restoreValid
                || confirmation.trim() !== 'RESTORE'
                || Boolean(busyAction)
              }
            >
              <RotateCcw size={18} />
              {busyAction === 'restore' ? 'Restoring database…' : (isCloudMode ? 'Restore Cloud Database' : 'Restore Database')}
            </button>
          </form>
        </article>
      </div>
    </section>
  )
}
