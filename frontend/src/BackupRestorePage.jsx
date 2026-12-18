import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  DatabaseBackup,
  FolderOpen,
  HardDrive,
  RotateCcw,
  ShieldAlert,
  Usb,
} from 'lucide-react'

const formatBytes = (bytes) => {
  if (typeof bytes !== 'number' || Number.isNaN(bytes)) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export default function BackupRestorePage() {
  const desktop = typeof window !== 'undefined' ? window.evercareDesktop : null
  const [destinations, setDestinations] = useState([])
  const [selectedDestination, setSelectedDestination] = useState('')
  const [customDestination, setCustomDestination] = useState('')
  const [restoreFile, setRestoreFile] = useState('')
  const [restoreValid, setRestoreValid] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const [busyAction, setBusyAction] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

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

  useEffect(() => {
    loadDestinations()
  }, [loadDestinations])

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

  const handleBackup = async () => {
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

  const handleRestore = async (event) => {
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

  return (
    <section className="dashboard backup-restore-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">System maintenance</span>
          <h1>Backup &amp; Restore</h1>
          <p>Save database backups to this PC or a USB drive, and safely restore from a verified backup.</p>
        </div>
        {desktop?.openBackupFolder && (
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

      {!desktop && (
        <div className="error-message">
          <AlertCircle size={17} />
          Backup &amp; Restore controls are available when running inside the Evercare Autozone desktop app.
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
              <h2>Backup Database</h2>
              <p>Create a full PostgreSQL backup (.dump) to a local folder or USB drive.</p>
            </div>
            <DatabaseBackup size={22} />
          </div>

          <div className="form-grid" style={{ gap: '14px', marginTop: '12px' }}>
            <label>
              Backup destination
              <select
                value={customDestination ? '__custom__' : selectedDestination}
                onChange={(e) => {
                  if (e.target.value === '__custom__') return
                  setCustomDestination('')
                  setSelectedDestination(e.target.value)
                }}
                disabled={!desktop || Boolean(busyAction)}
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
                disabled={!desktop || Boolean(busyAction)}
              >
                <Usb size={17} />
                Browse folder / USB drive…
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={loadDestinations}
                disabled={!desktop || Boolean(busyAction)}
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

            <button
              type="button"
              className="primary-button"
              onClick={handleBackup}
              disabled={!desktop || Boolean(busyAction)}
            >
              <DatabaseBackup size={18} />
              {busyAction === 'backup' ? 'Creating backup…' : 'Backup Database'}
            </button>
          </div>
        </article>

        <article className="panel-card">
          <div className="panel-header">
            <div>
              <h2>Restore Database</h2>
              <p>An automatic safety backup is created before every restore. Failed restores roll back cleanly.</p>
            </div>
            <RotateCcw size={22} />
          </div>

          <form className="form-grid" style={{ gap: '14px', marginTop: '12px' }} onSubmit={handleRestore}>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                className="secondary-button"
                onClick={handleChooseRestoreFile}
                disabled={!desktop || Boolean(busyAction)}
              >
                <FolderOpen size={17} />
                Select .dump backup file…
              </button>
            </div>

            {restoreFile && (
              <p className="muted-copy" style={{ wordBreak: 'break-all' }}>
                Selected file: <code>{restoreFile}</code>
              </p>
            )}

            <div className="warning-banner" style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
              <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>
                Restoring replaces current POS records with the selected backup. Type <strong>RESTORE</strong> below to confirm.
              </span>
            </div>

            <label>
              Type RESTORE to confirm
              <input
                type="text"
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                placeholder="RESTORE"
                disabled={!desktop || Boolean(busyAction)}
              />
            </label>

            <button
              type="submit"
              className="primary-button"
              disabled={!desktop || !restoreFile || !restoreValid || confirmation.trim() !== 'RESTORE' || Boolean(busyAction)}
            >
              <RotateCcw size={18} />
              {busyAction === 'restore' ? 'Restoring database…' : 'Restore Database'}
            </button>
          </form>
        </article>
      </div>
    </section>
  )
}
