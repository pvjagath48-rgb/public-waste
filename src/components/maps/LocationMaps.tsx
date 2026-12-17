import { Circle, CircleMarker, Polygon, Polyline, Popup } from 'react-leaflet'
import type { LatLngExpression } from 'leaflet'
import { useMemo } from 'react'
import { getExternalNavigationUrls } from '../../integrations/osm/nominatim.ts'
import type { WardRecord } from '../../types/waste.ts'
import { extractLeafletPolygons } from '../../utils/geoWard.ts'
import {
  COMPLAINT_MARKER_LEGEND,
  getComplaintStatusLabel,
  getMapMarkerColor,
  type ComplaintMarkerTone,
} from '../../utils/mapSystemRules.ts'
import { MapFrame, PickerEvents, WardPolygonLayers } from './MapSharedLayers.tsx'

export interface MapPoint {
  id: string
  latitude: number
  longitude: number
  title: string
  description?: string
  wardLabel?: string
  status?: string
  accuracyMeters?: number | null
  updatedAt?: string
  tone?: ComplaintMarkerTone
  actionLabel?: string
  onAction?: () => void
  showNavigateLink?: boolean
}

const NEUTRAL_WORLD_CENTER: [number, number] = [0, 0]

export function ComplaintLocationMap({
  points,
  wards = [],
  selectedWardId,
  onSelectWard,
  routePolyline = [],
  heightClass,
  showLegend = true,
  showAccuracyCircles = true,
  focusTrigger,
}: {
  points: MapPoint[]
  wards?: WardRecord[]
  selectedWardId?: string
  onSelectWard?: (wardId: string) => void
  routePolyline?: Array<[number, number]>
  heightClass?: string
  showLegend?: boolean
  showAccuracyCircles?: boolean
  focusTrigger?: number
}) {
  const wardPolygons = useMemo(
    () => wards.flatMap((w) => extractLeafletPolygons(w.boundary_geojson)),
    [wards],
  )
  const hasWardPolygons = wardPolygons.length > 0

  const fitPoints = useMemo(() => {
    const coords: Array<[number, number]> = points.map((p) => [p.latitude, p.longitude])
    routePolyline.forEach((p) => coords.push(p))
    if (selectedWardId) {
      const targetWard = wards.find((w) => w.id === selectedWardId)
      if (targetWard) {
        extractLeafletPolygons(targetWard.boundary_geojson).forEach((ring) => {
          ring.forEach((vertex) => coords.push(vertex))
        })
        if (targetWard.center_lat !== null && targetWard.center_lng !== null) {
          coords.push([targetWard.center_lat, targetWard.center_lng])
        }
      }
    }
    if (coords.length === 0) {
      wardPolygons.forEach((ring) => {
        ring.forEach((vertex) => coords.push(vertex))
      })
      wards.forEach((w) => {
        if (w.center_lat !== null && w.center_lng !== null) {
          coords.push([w.center_lat, w.center_lng])
        }
      })
    }
    return coords
  }, [points, routePolyline, selectedWardId, wardPolygons, wards])

  if (!fitPoints.length && !hasWardPolygons) {
    return (
      <p className="text-muted text-sm">
        No real GPS coordinates or configured ward boundaries are available to map yet.
      </p>
    )
  }

  const firstCoord = fitPoints[0] ?? NEUTRAL_WORLD_CENTER

  return (
    <div className="grid gap-3">
      <MapFrame
        center={firstCoord}
        fitPoints={fitPoints}
        focusTrigger={focusTrigger}
        heightClass={heightClass}
      >
        <WardPolygonLayers
          onSelectWard={onSelectWard}
          selectedWardId={selectedWardId}
          showRadiusCircles
          wards={wards}
        />

        {routePolyline.length > 1 && (
          <Polyline
            pathOptions={{ color: '#0a7a4b', weight: 4, dashArray: '8 6' }}
            positions={routePolyline}
          />
        )}

        {points.map((point) => {
          const color = getMapMarkerColor({ status: point.status, tone: point.tone })
          const navUrls = point.showNavigateLink
            ? getExternalNavigationUrls(point.latitude, point.longitude)
            : null
          return (
            <div key={point.id}>
              {showAccuracyCircles &&
                point.accuracyMeters != null &&
                point.accuracyMeters > 0 && (
                  <Circle
                    center={[point.latitude, point.longitude]}
                    pathOptions={{
                      color,
                      dashArray: '4 4',
                      fillColor: color,
                      fillOpacity: 0.12,
                      weight: 1,
                    }}
                    radius={point.accuracyMeters}
                  />
                )}
              <CircleMarker
                center={[point.latitude, point.longitude]}
                pathOptions={{
                  color: point.status === 'in_progress' ? '#854d0e' : color,
                  fillColor: color,
                  fillOpacity: point.tone === 'worker' ? 0.92 : 0.82,
                  weight: 2,
                }}
                radius={point.tone === 'worker' || point.tone === 'citizen' ? 10 : 8}
              >
                <Popup>
                  <div className="min-w-[11rem] text-xs">
                    <strong className="block">{point.title}</strong>
                    {point.status && (
                      <div className="mt-0.5 font-medium">
                        Status: {getComplaintStatusLabel(point.status)}
                      </div>
                    )}
                    {point.wardLabel && <div>{point.wardLabel}</div>}
                    {point.description && (
                      <div className="mt-0.5">{point.description}</div>
                    )}
                    {point.accuracyMeters != null && (
                      <div className="mt-0.5">
                        GPS accuracy: ±{Math.round(point.accuracyMeters)} m
                      </div>
                    )}
                    {point.updatedAt && (
                      <div>Updated: {new Date(point.updatedAt).toLocaleString()}</div>
                    )}
                    <div className="mt-1 font-mono text-[10px]">
                      {point.latitude.toFixed(6)}, {point.longitude.toFixed(6)}
                    </div>
                    {(point.actionLabel || navUrls) && (
                      <div className="mt-2 flex flex-wrap gap-2 border-t border-slate-200 pt-1.5">
                        {point.actionLabel && point.onAction && (
                          <button
                            className="font-semibold text-emerald-700 underline"
                            onClick={point.onAction}
                            type="button"
                          >
                            {point.actionLabel}
                          </button>
                        )}
                        {navUrls && (
                          <a
                            className="font-semibold text-sky-700 underline"
                            href={navUrls.googleMapsUrl}
                            rel="noreferrer"
                            target="_blank"
                          >
                            Navigate
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </Popup>
              </CircleMarker>
            </div>
          )
        })}
      </MapFrame>

      {showLegend && (
        <div className="text-muted flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[0.72rem]">
          {COMPLAINT_MARKER_LEGEND.map((item) => (
            <span className="inline-flex items-center gap-1.5" key={item.status}>
              <span
                className="size-2.5 rounded-full"
                style={{ backgroundColor: item.color }}
              />
              {item.label}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-[#15803d]" /> Live Worker GPS
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-[#0d9488]" /> My Location
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-[#0284c7]" /> Collection Point / Bin
          </span>
        </div>
      )}
    </div>
  )
}

export function LocationPickerMap({
  latitude,
  longitude,
  accuracyMeters,
  wards = [],
  defaultCenter,
  onPick,
}: {
  latitude: number | null
  longitude: number | null
  accuracyMeters?: number | null
  wards?: WardRecord[]
  defaultCenter?: [number, number] | null
  onPick: (latitude: number, longitude: number) => void
}) {
  const wardFitPoints = useMemo(() => {
    const pts: Array<[number, number]> = []
    for (const ward of wards) {
      for (const ring of extractLeafletPolygons(ward.boundary_geojson)) {
        for (const vertex of ring) pts.push(vertex)
      }
      if (ward.center_lat !== null && ward.center_lng !== null) {
        pts.push([ward.center_lat, ward.center_lng])
      }
    }
    return pts
  }, [wards])

  const center: LatLngExpression =
    latitude !== null && longitude !== null
      ? [latitude, longitude]
      : (defaultCenter ?? wardFitPoints[0] ?? NEUTRAL_WORLD_CENTER)

  const zoom =
    latitude !== null && longitude !== null
      ? 16
      : defaultCenter || wardFitPoints.length > 0
        ? 13
        : 2

  return (
    <div>
      <MapFrame
        center={center}
        fitPoints={
          latitude === null &&
          longitude === null &&
          !defaultCenter &&
          wardFitPoints.length > 1
            ? wardFitPoints
            : undefined
        }
        zoom={zoom}
      >
        <PickerEvents onPick={onPick} />
        <WardPolygonLayers wards={wards} />
        {latitude !== null && longitude !== null && (
          <>
            {accuracyMeters != null && accuracyMeters > 0 && (
              <Circle
                center={[latitude, longitude]}
                pathOptions={{
                  color: '#0a7a4b',
                  weight: 1,
                  fillColor: '#10b981',
                  fillOpacity: 0.14,
                }}
                radius={accuracyMeters}
              />
            )}
            <CircleMarker
              center={[latitude, longitude]}
              pathOptions={{
                color: '#0a7a4b',
                fillColor: '#16a34a',
                fillOpacity: 0.85,
                weight: 2,
              }}
              radius={10}
            >
              <Popup>
                Selected location ({latitude.toFixed(5)}, {longitude.toFixed(5)})
                {accuracyMeters != null ? ` · ±${Math.round(accuracyMeters)} m` : ''}
              </Popup>
            </CircleMarker>
          </>
        )}
      </MapFrame>
      <p className="text-muted mt-2 text-xs">
        Tap or click anywhere on the OpenStreetMap map to place a pin manually, or press
        &ldquo;Use My Current Location&rdquo; to capture real device GPS coordinates.
      </p>
    </div>
  )
}

export function WardBoundaryEditorMap({
  vertices,
  centerLat,
  centerLng,
  radiusMeters,
  onAddVertex,
}: {
  vertices: Array<[number, number]>
  centerLat: number | null
  centerLng: number | null
  radiusMeters: number | null
  onAddVertex: (lat: number, lng: number) => void
}) {
  const center: LatLngExpression =
    vertices[0] ??
    (centerLat !== null && centerLng !== null
      ? [centerLat, centerLng]
      : NEUTRAL_WORLD_CENTER)

  return (
    <MapFrame
      center={center}
      fitPoints={vertices.length > 2 ? vertices : undefined}
      heightClass="h-72 sm:h-80"
      zoom={vertices.length > 0 || centerLat !== null ? 14 : 2}
    >
      <PickerEvents onPick={onAddVertex} />
      {centerLat !== null && centerLng !== null && (
        <Circle
          center={[centerLat, centerLng]}
          pathOptions={{
            color: '#0284c7',
            dashArray: '5 5',
            weight: 1.5,
            fillOpacity: 0.06,
          }}
          radius={radiusMeters ?? 2000}
        />
      )}
      {vertices.length >= 3 && (
        <Polygon
          pathOptions={{
            color: '#0a7a4b',
            weight: 2,
            fillColor: '#10b981',
            fillOpacity: 0.16,
          }}
          positions={vertices}
        />
      )}
      {vertices.map((vertex, idx) => (
        <CircleMarker
          center={vertex}
          key={`${vertex[0]}-${vertex[1]}-${idx}`}
          pathOptions={{ color: '#0a7a4b', fillColor: '#ffffff', fillOpacity: 1 }}
          radius={5}
        >
          <Popup>Boundary vertex #{idx + 1}</Popup>
        </CircleMarker>
      ))}
    </MapFrame>
  )
}
