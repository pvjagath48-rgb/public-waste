import { latLngBounds, type LatLngExpression } from 'leaflet'
import { useEffect, useMemo, type ReactNode } from 'react'
import {
  Circle,
  MapContainer,
  Polygon,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet'
import { osmAttribution, osmTileUrl } from '../../integrations/osm/nominatim.ts'
import type { WardRecord } from '../../types/waste.ts'
import { extractLeafletPolygons } from '../../utils/geoWard.ts'

export function Viewport({
  center,
  fitPoints,
  focusTrigger,
}: {
  center: LatLngExpression
  fitPoints?: Array<[number, number]>
  focusTrigger?: number
}) {
  const map = useMap()
  useEffect(() => {
    if (fitPoints && fitPoints.length > 1) {
      const bounds = latLngBounds(fitPoints)
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 })
    } else if (fitPoints && fitPoints.length === 1) {
      map.setView(fitPoints[0]!, 15)
    } else {
      map.setView(center)
    }
  }, [center, fitPoints, focusTrigger, map])
  return null
}

function MapZoomOverlay({ fitPoints }: { fitPoints?: Array<[number, number]> }) {
  const map = useMap()
  return (
    <div className="leaflet-top leaflet-right pointer-events-none z-[450] p-2.5">
      <div className="pointer-events-auto flex flex-col gap-1 rounded-xl border border-slate-300/80 bg-white/95 p-1 shadow-md backdrop-blur">
        <button
          aria-label="Zoom in map"
          className="flex size-7 items-center justify-center rounded-lg text-sm font-bold text-slate-800 hover:bg-emerald-50"
          onClick={() => map.zoomIn()}
          title="Zoom in"
          type="button"
        >
          +
        </button>
        <button
          aria-label="Zoom out map"
          className="flex size-7 items-center justify-center rounded-lg text-sm font-bold text-slate-800 hover:bg-emerald-50"
          onClick={() => map.zoomOut()}
          title="Zoom out"
          type="button"
        >
          -
        </button>
        {fitPoints && fitPoints.length > 0 && (
          <button
            aria-label="Fit map to visible markers and ward boundaries"
            className="rounded-lg border-t border-slate-200 px-1.5 py-1 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-50"
            onClick={() => {
              if (fitPoints.length > 1) {
                map.fitBounds(latLngBounds(fitPoints), { padding: [36, 36], maxZoom: 16 })
              } else {
                map.setView(fitPoints[0]!, 15)
              }
            }}
            title="Fit visible bounds"
            type="button"
          >
            Fit
          </button>
        )}
      </div>
    </div>
  )
}

export function MapFrame({
  children,
  center,
  zoom = 13,
  fitPoints,
  focusTrigger,
  heightClass = 'h-80 sm:h-[26rem]',
}: {
  children: ReactNode
  center: LatLngExpression
  zoom?: number
  fitPoints?: Array<[number, number]>
  focusTrigger?: number
  heightClass?: string
}) {
  return (
    <div className="border-line relative overflow-hidden rounded-2xl border">
      <MapContainer
        center={center}
        className={`w-full ${heightClass}`}
        scrollWheelZoom
        zoom={zoom}
        zoomControl={false}
      >
        <TileLayer attribution={osmAttribution} url={osmTileUrl} />
        <Viewport center={center} fitPoints={fitPoints} focusTrigger={focusTrigger} />
        <MapZoomOverlay fitPoints={fitPoints} />
        {children}
      </MapContainer>
    </div>
  )
}

export function WardPolygonLayers({
  wards,
  selectedWardId,
  onSelectWard,
  showRadiusCircles = false,
}: {
  wards: WardRecord[]
  selectedWardId?: string
  onSelectWard?: (wardId: string) => void
  showRadiusCircles?: boolean
}) {
  const wardPolygons = useMemo(
    () =>
      wards.flatMap((ward) =>
        extractLeafletPolygons(ward.boundary_geojson).map((ring, idx) => ({
          key: `${ward.id}-${idx}`,
          ward,
          ring,
        })),
      ),
    [wards],
  )

  return (
    <>
      {wardPolygons.map(({ key, ward, ring }) => {
        const isSelected = Boolean(selectedWardId && ward.id === selectedWardId)
        return (
          <Polygon
            eventHandlers={
              onSelectWard
                ? {
                    click: () => onSelectWard(ward.id),
                  }
                : undefined
            }
            key={key}
            pathOptions={{
              color: isSelected ? '#047857' : '#0a7a4b',
              weight: isSelected ? 3.5 : showRadiusCircles ? 2 : 1.5,
              fillColor: '#10b981',
              fillOpacity: isSelected ? 0.16 : showRadiusCircles ? 0.08 : 0.05,
            }}
            positions={ring}
          >
            <Popup>
              <div className="text-xs">
                <strong>
                  Ward {ward.ward_number} · {ward.ward_name}
                </strong>
                {ward.ward_code && (
                  <div className="font-mono text-[10px]">Code: {ward.ward_code}</div>
                )}
                {ward.description && <div className="mt-1">{ward.description}</div>}
                {onSelectWard && (
                  <button
                    className="mt-1.5 font-semibold text-emerald-700 underline"
                    onClick={() => onSelectWard(ward.id)}
                    type="button"
                  >
                    Filter to this ward
                  </button>
                )}
              </div>
            </Popup>
          </Polygon>
        )
      })}
      {showRadiusCircles &&
        wards
          .filter(
            (w) => !w.boundary_geojson && w.center_lat !== null && w.center_lng !== null,
          )
          .map((ward) => {
            const isSelected = Boolean(selectedWardId && ward.id === selectedWardId)
            return (
              <Circle
                center={[ward.center_lat!, ward.center_lng!]}
                eventHandlers={
                  onSelectWard
                    ? {
                        click: () => onSelectWard(ward.id),
                      }
                    : undefined
                }
                key={ward.id}
                pathOptions={{
                  color: isSelected ? '#047857' : '#0a7a4b',
                  dashArray: '6 6',
                  weight: isSelected ? 3 : 1.5,
                  fillColor: '#10b981',
                  fillOpacity: isSelected ? 0.14 : 0.05,
                }}
                radius={ward.radius_meters ?? 2000}
              >
                <Popup>
                  <div className="text-xs">
                    <strong>
                      Ward {ward.ward_number} · {ward.ward_name}
                    </strong>
                    <div>Geofence radius: {ward.radius_meters ?? 2000} m</div>
                    {onSelectWard && (
                      <button
                        className="mt-1 font-semibold text-emerald-700 underline"
                        onClick={() => onSelectWard(ward.id)}
                        type="button"
                      >
                        Filter to this ward
                      </button>
                    )}
                  </div>
                </Popup>
              </Circle>
            )
          })}
    </>
  )
}

export function PickerEvents({
  onPick,
}: {
  onPick: (latitude: number, longitude: number) => void
}) {
  useMapEvents({ click: (event) => onPick(event.latlng.lat, event.latlng.lng) })
  return null
}
