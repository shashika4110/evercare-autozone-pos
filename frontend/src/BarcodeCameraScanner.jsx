import { useEffect, useRef, useState } from 'react'
import { BrowserMultiFormatReader } from '@zxing/browser'
import { BarcodeFormat, DecodeHintType } from '@zxing/library'
import { AlertCircle, Camera, CheckCircle2, X } from 'lucide-react'

const HARD_COOLDOWN_MS = 1200
const CONTINUOUS_COOLDOWN_MS = 2500
const FRAME_GAP_RESET_MS = 900

const hints = new Map()
hints.set(DecodeHintType.POSSIBLE_FORMATS, [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
])
hints.set(DecodeHintType.TRY_HARDER, true)

export default function BarcodeCameraScanner({ onDetected, onClose }) {
  const videoRef = useRef(null)
  const controlsRef = useRef(null)
  const lastScanRef = useRef({ code: '', acceptedAt: 0, seenAt: 0 })
  const onDetectedRef = useRef(onDetected)
  const [devices, setDevices] = useState([])
  const [selectedDeviceId, setSelectedDeviceId] = useState('')
  const hasCameraSupport = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)
  const [cameraError, setCameraError] = useState('')
  const [status, setStatus] = useState('Requesting camera permission...')
  const [scanFeedback, setScanFeedback] = useState(null)

  useEffect(() => {
    onDetectedRef.current = onDetected
  }, [onDetected])

  useEffect(() => {
    const videoElement = videoRef.current
    if (!videoElement || !hasCameraSupport) return undefined

    let cancelled = false
    let activeControls = null
    const reader = new BrowserMultiFormatReader(hints)

    const refreshDevices = async () => {
      try {
        const list = await BrowserMultiFormatReader.listVideoInputDevices()
        if (cancelled) return
        setDevices(list.filter((device) => device.deviceId))
      } catch {
        /* device enumeration is optional once stream is active */
      }
    }

    reader.decodeFromVideoDevice(
      selectedDeviceId || undefined,
      videoElement,
      (result, error, controls) => {
        controlsRef.current = controls
        activeControls = controls
        if (cancelled || !result) {
          if (error && error.name !== 'NotFoundException') return
          return
        }
        const code = result.getText().trim()
        if (!code) return

        const now = Date.now()
        const prev = lastScanRef.current
        if (code === prev.code) {
          const sinceAccepted = now - prev.acceptedAt
          const gapSinceLastFrame = now - prev.seenAt
          prev.seenAt = now
          if (sinceAccepted < HARD_COOLDOWN_MS || (gapSinceLastFrame < FRAME_GAP_RESET_MS && sinceAccepted < CONTINUOUS_COOLDOWN_MS)) {
            return
          }
        }

        lastScanRef.current = { code, acceptedAt: now, seenAt: now }
        setStatus(`Scanned ${code}`)
        setScanFeedback(null)

        Promise.resolve(onDetectedRef.current(code)).then((outcome) => {
          if (cancelled || !outcome || typeof outcome !== 'object') return
          if (outcome.ok) {
            setScanFeedback({ ok: true, message: outcome.message || `Scanned ${code}` })
          } else if (outcome.message) {
            setScanFeedback({ ok: false, message: outcome.message })
          }
        })
      },
    ).then((controls) => {
      if (cancelled) {
        try {
          controls?.stop()
        } catch {
          /* camera already released */
        }
        return
      }
      controlsRef.current = controls
      activeControls = controls
      setStatus('Point the barcode at the camera')
      const activeTrack = videoElement.srcObject?.getVideoTracks?.()[0]
      const activeId = activeTrack?.getSettings?.().deviceId
      if (activeId && !selectedDeviceId) {
        setSelectedDeviceId(activeId)
      }
      refreshDevices()
    }).catch((caught) => {
      if (!cancelled) setCameraError(permissionMessage(caught))
    })

    return () => {
      cancelled = true
      try {
        activeControls?.stop()
        controlsRef.current?.stop()
      } catch {
        /* camera already released */
      }
      controlsRef.current = null
      const media = videoElement.srcObject
      if (media && typeof media.getTracks === 'function') {
        media.getTracks().forEach((track) => track.stop())
        videoElement.srcObject = null
      }
    }
  }, [hasCameraSupport, selectedDeviceId])

  const displayedError = !hasCameraSupport
    ? 'Camera access requires a secure browser context such as localhost or HTTPS.'
    : cameraError

  return (
    <div className="modal-backdrop camera-scanner-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="catalog-modal camera-scanner-modal" role="dialog" aria-modal="true" aria-labelledby="camera-scanner-title">
        <div className="modal-heading">
          <div>
            <span className="eyebrow">Laptop camera</span>
            <h2 id="camera-scanner-title">Scan with camera</h2>
          </div>
          <button className="modal-close" aria-label="Close camera scanner" onClick={onClose}><X size={20} /></button>
        </div>
        {devices.length > 1 && (
          <label className="pos-label">Camera
            <select value={selectedDeviceId} onChange={(event) => setSelectedDeviceId(event.target.value)}>
              {devices.map((device, index) => (
                <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>
              ))}
            </select>
          </label>
        )}
        <div className="camera-preview-wrap">
          <video ref={videoRef} className="camera-preview" muted playsInline autoPlay />
          <div className="camera-scan-frame" aria-hidden="true" />
        </div>
        {displayedError ? (
          <div className="error-message">{displayedError}</div>
        ) : (
          <p className="camera-status"><Camera size={16} /> {status}</p>
        )}
        {scanFeedback && (
          <div className={scanFeedback.ok ? 'success-message camera-feedback' : 'error-message camera-feedback'}>
            {scanFeedback.ok ? <CheckCircle2 size={17} /> : <AlertCircle size={17} />}
            {scanFeedback.message}
          </div>
        )}
        <p className="customer-input-hint">Hold a printed barcode in the frame. Accidental repeats are ignored; remove and scan again to increase quantity.</p>
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>Close scanner</button>
        </div>
      </section>
    </div>
  )
}

function permissionMessage(error) {
  const name = error?.name || ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Camera permission was denied. Allow camera access in the browser, then try again.'
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return 'No camera was found on this computer.'
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'The camera is already in use by another application.'
  }
  if (name === 'SecurityError') {
    return 'Camera access requires a secure browser context such as localhost or HTTPS.'
  }
  return error?.message || 'Unable to start the camera.'
}
