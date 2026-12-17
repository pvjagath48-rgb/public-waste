import { Camera, QrCode, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { extractBinCodeFromQrPayload } from '../../integrations/qr/qrPayload.ts'
import { Button } from '../ui/Button.tsx'
import { Modal } from '../ui/Modal.tsx'
import { TextField } from '../ui/TextField.tsx'

export function QrScannerModal({
  open,
  onClose,
  onDetected,
}: {
  open: boolean
  onClose: () => void
  onDetected: (binCodeOrToken: string) => void
}) {
  const [manualCode, setManualCode] = useState('')
  const [cameraActive, setCameraActive] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!open || !cameraActive) return
    let active = true
    let stream: MediaStream | null = null
    let frameId = 0

    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Camera scanning is unavailable on this browser/origin.')
        }
        const [{ default: jsQR }, mediaStream] = await Promise.all([
          import('jsqr'),
          navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'environment' },
          }),
        ])
        stream = mediaStream
        if (!active) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }

        const scanFrame = () => {
          if (!active) return
          const video = videoRef.current
          const canvas = canvasRef.current
          if (video && canvas && video.readyState >= 2) {
            canvas.width = video.videoWidth
            canvas.height = video.videoHeight
            const ctx = canvas.getContext('2d')
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
              const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
              const decoded = jsQR(imageData.data, imageData.width, imageData.height)
              if (decoded?.data) {
                setCameraActive(false)
                onDetected(extractBinCodeFromQrPayload(decoded.data))
                onClose()
                return
              }
            }
          }
          frameId = window.requestAnimationFrame(scanFrame)
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play()
          frameId = window.requestAnimationFrame(scanFrame)
        }
      } catch (err) {
        if (active) {
          setCameraActive(false)
          setScanError(
            err instanceof Error
              ? err.message
              : 'Could not access device camera. Upload a QR photo or enter bin code below.',
          )
        }
      }
    })()

    return () => {
      active = false
      if (frameId) window.cancelAnimationFrame(frameId)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [cameraActive, onClose, onDetected, open])

  async function handleFileUpload(file: File | undefined) {
    if (!file) return
    setScanError(null)
    try {
      const [{ default: jsQR }, bitmap] = await Promise.all([
        import('jsqr'),
        createImageBitmap(file),
      ])
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Image processing unavailable.')
      ctx.drawImage(bitmap, 0, 0)
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const decoded = jsQR(imageData.data, imageData.width, imageData.height)
      if (!decoded?.data) {
        setScanError('No QR code found in that image. Try a clearer photo or enter code.')
        return
      }
      onDetected(extractBinCodeFromQrPayload(decoded.data))
      onClose()
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Failed to decode QR image.')
    }
  }

  return (
    <Modal
      description="Scan a public dustbin QR sticker using your camera, upload a QR photo, or enter the bin code printed on the bin."
      onClose={() => {
        setCameraActive(false)
        onClose()
      }}
      open={open}
      title="QR Garbage-Bin Lookup"
    >
      <div className="grid gap-4">
        <div className="flex flex-wrap gap-2">
          {!cameraActive ? (
            <Button
              leadingIcon={<Camera aria-hidden="true" size={16} />}
              onClick={() => {
                setScanError(null)
                setCameraActive(true)
              }}
              size="sm"
            >
              Start camera scan
            </Button>
          ) : (
            <Button
              leadingIcon={<X aria-hidden="true" size={16} />}
              onClick={() => setCameraActive(false)}
              size="sm"
              variant="secondary"
            >
              Stop camera
            </Button>
          )}

          <label className="border-line-bright bg-panel-raised text-ink hover:border-neon/50 inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition">
            <Upload aria-hidden="true" size={15} />
            Upload QR photo
            <input
              accept="image/*"
              className="sr-only"
              onChange={(e) => void handleFileUpload(e.currentTarget.files?.[0])}
              type="file"
            />
          </label>
        </div>

        {cameraActive && (
          <div className="border-line bg-abyss relative overflow-hidden rounded-xl border">
            <video
              className="max-h-64 w-full object-cover"
              muted
              playsInline
              ref={videoRef}
            />
            <canvas className="hidden" ref={canvasRef} />
          </div>
        )}

        {scanError && (
          <p className="text-danger text-xs" role="alert">
            {scanError}
          </p>
        )}

        <div className="border-line grid gap-3 border-t pt-4 sm:grid-cols-[1fr_auto] sm:items-end">
          <TextField
            label="Or enter bin code"
            onChange={(e) => setManualCode(e.currentTarget.value)}
            placeholder="e.g. BIN-W01-01"
            value={manualCode}
          />
          <Button
            disabled={!manualCode.trim()}
            leadingIcon={<QrCode aria-hidden="true" size={15} />}
            onClick={() => {
              onDetected(extractBinCodeFromQrPayload(manualCode))
              setManualCode('')
              onClose()
            }}
            variant="secondary"
          >
            Lookup bin
          </Button>
        </div>
      </div>
    </Modal>
  )
}
