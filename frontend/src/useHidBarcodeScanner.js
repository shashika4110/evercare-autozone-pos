import { useEffect, useRef } from 'react'

const isTypingTarget = (target) => {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

export default function useHidBarcodeScanner({ enabled, onScan, allowFrom }) {
  const bufferRef = useRef('')
  const lastKeyAtRef = useRef(0)
  const onScanRef = useRef(onScan)

  useEffect(() => {
    onScanRef.current = onScan
  }, [onScan])

  useEffect(() => {
    if (!enabled) return undefined

    const reset = () => {
      bufferRef.current = ''
      lastKeyAtRef.current = 0
    }

    const onKeyDown = (event) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return
      const target = event.target
      if (isTypingTarget(target) && target !== allowFrom?.current) return

      const now = Date.now()
      if (now - lastKeyAtRef.current > 80) bufferRef.current = ''
      lastKeyAtRef.current = now

      if (event.key === 'Enter') {
        const code = bufferRef.current.trim()
        reset()
        if (code.length >= 4) {
          event.preventDefault()
          onScanRef.current(code)
        }
        return
      }

      if (event.key.length === 1) {
        bufferRef.current += event.key
      }
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [allowFrom, enabled])
}
