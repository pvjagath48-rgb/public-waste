import { MapPin } from 'lucide-react'

interface CoordinateReadoutProps {
  latitude: number | null
  longitude: number | null
  accuracyMeters?: number | null
  label?: string
}

export function CoordinateReadout({
  latitude,
  longitude,
  accuracyMeters,
  label = 'Coordinates',
}: CoordinateReadoutProps) {
  if (latitude === null || longitude === null) {
    return (
      <p className="text-muted flex items-center gap-1.5 text-xs">
        <MapPin aria-hidden="true" size={13} />
        {label}: Not captured yet
      </p>
    )
  }

  return (
    <p className="text-ink flex flex-wrap items-center gap-2 font-mono text-xs">
      <MapPin aria-hidden="true" className="text-neon" size={13} />
      <span>
        {latitude.toFixed(6)}, {longitude.toFixed(6)}
      </span>
      {accuracyMeters != null && (
        <span className="border-line bg-panel-raised text-mist rounded-md border px-1.5 py-0.5 font-sans text-[0.7rem]">
          ±{Math.round(accuracyMeters)} m
        </span>
      )}
    </p>
  )
}
