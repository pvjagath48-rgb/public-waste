import { Download, Eye, MapPinned, Power, ShieldCheck, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { z } from 'zod'
import {
  assignWardAdminToWard,
  getWardDetailWorkspace,
  listAdminProfiles,
  saveAdminWard,
  setSuperAdminWardActive,
  type AdminProfile,
  type AdminWard,
  type AdminWorker,
  type WardAdminAssignment,
  type WardDetailWorkspaceData,
} from '../../../services/adminService.ts'
import { getFriendlyAuthError } from '../../../services/authErrors.ts'
import { assignWorkerWard } from '../../../services/complaintWorkflowService.ts'
import type { WardBoundaryGeoJson } from '../../../types/waste.ts'
import { exportRowsToCsv } from '../../../utils/exportReports.ts'
import {
  computePolygonCentroid,
  extractLeafletPolygons,
  parseImportedWardGeoJson,
  polygonLatLngsToGeoJson,
} from '../../../utils/geoWard.ts'
import { ConfirmModal } from '../../common/ConfirmModal.tsx'
import { FormMessageBanner } from '../../forms/FormMessageBanner.tsx'
import { ComplaintLocationMap, WardBoundaryEditorMap } from '../../maps/LocationMaps.tsx'
import { Button } from '../../ui/Button.tsx'
import { Card } from '../../ui/Card.tsx'
import { DataTable, type DataTableColumn } from '../../ui/DataTable.tsx'
import { EmptyState } from '../../ui/EmptyState.tsx'
import { ErrorState } from '../../ui/ErrorState.tsx'
import { SelectField } from '../../ui/SelectField.tsx'
import { StatusBadge } from '../../ui/StatusBadge.tsx'
import { TextField } from '../../ui/TextField.tsx'
import { StatCard } from '../shared/StatCard.tsx'

interface WardManagementModuleProps {
  isSuperAdmin: boolean
  wards: AdminWard[] | null
  workers: AdminWorker[] | null
  wardAdminAssignments: WardAdminAssignment[] | null
  onChanged: () => void
  onOpenAnalytics: () => void
}

type InspectorTab = 'boundaries' | 'citizens' | 'workers' | 'complaints' | 'schedules'

export function WardManagementModule({
  isSuperAdmin,
  wards,
  workers,
  wardAdminAssignments,
  onChanged,
  onOpenAnalytics,
}: WardManagementModuleProps) {
  const [editing, setEditing] = useState<AdminWard | null>(null)
  const [inspectWardId, setInspectWardId] = useState<string | null>(null)
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('boundaries')
  const [workspaceRevision, setWorkspaceRevision] = useState(0)
  const [workspaceState, setWorkspaceState] = useState<{
    key: string
    data: WardDetailWorkspaceData | null
    error: string | null
  } | null>(null)

  const [number, setNumber] = useState('')
  const [name, setName] = useState('')
  const [wardCode, setWardCode] = useState('')
  const [description, setDescription] = useState('')
  const [centerLat, setCenterLat] = useState('')
  const [centerLng, setCenterLng] = useState('')
  const [radiusMeters, setRadiusMeters] = useState('2000')
  const [vertices, setVertices] = useState<Array<[number, number]>>([])
  const [geoJsonText, setGeoJsonText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const [toggleTarget, setToggleTarget] = useState<AdminWard | null>(null)
  const [toggleBusy, setToggleBusy] = useState(false)

  // Super Admin quick assignment state inside Ward Inspector
  const [candidateAdmins, setCandidateAdmins] = useState<AdminProfile[]>([])
  const [selectedAdminProfileId, setSelectedAdminProfileId] = useState('')
  const [selectedWorkerId, setSelectedWorkerId] = useState('')
  const [assignBusy, setAssignBusy] = useState(false)
  const [assignNotice, setAssignNotice] = useState<string | null>(null)

  const inspectedWard = useMemo(
    () => (wards ?? []).find((w) => w.id === inspectWardId) ?? null,
    [inspectWardId, wards],
  )

  const inspectedWardAdmins = useMemo(
    () =>
      (wardAdminAssignments ?? []).filter((a) =>
        inspectWardId ? a.ward_id === inspectWardId : false,
      ),
    [inspectWardId, wardAdminAssignments],
  )

  const workspaceKey = inspectWardId ? `${inspectWardId}:${workspaceRevision}` : null
  const workspaceLoading = Boolean(workspaceKey) && workspaceState?.key !== workspaceKey
  const workspaceData =
    workspaceKey && workspaceState?.key === workspaceKey ? workspaceState.data : null
  const workspaceError =
    workspaceKey && workspaceState?.key === workspaceKey ? workspaceState.error : null

  useEffect(() => {
    if (!inspectWardId || !workspaceKey) return
    let active = true

    void getWardDetailWorkspace(inspectWardId)
      .then((res) => {
        if (active) setWorkspaceState({ key: workspaceKey, data: res, error: null })
      })
      .catch((err: unknown) => {
        if (active) {
          setWorkspaceState({
            key: workspaceKey,
            data: null,
            error: getFriendlyAuthError(err),
          })
        }
      })

    return () => {
      active = false
    }
  }, [inspectWardId, workspaceKey])

  useEffect(() => {
    if (!inspectWardId || !isSuperAdmin) return
    let active = true
    void listAdminProfiles('', 0, 50, 'all')
      .then((res) => {
        if (active) {
          setCandidateAdmins(
            res.profiles.filter(
              (p) =>
                p.account_status === 'active' &&
                (p.role === 'ward_admin' || p.role === 'citizen'),
            ),
          )
        }
      })
      .catch(() => {
        // Non-blocking candidate fetch
      })
    return () => {
      active = false
    }
  }, [inspectWardId, isSuperAdmin])

  function edit(ward: AdminWard) {
    setEditing(ward)
    setNumber(String(ward.ward_number))
    setName(ward.ward_name)
    setWardCode(ward.ward_code ?? '')
    setDescription(ward.description ?? '')
    setCenterLat(ward.center_lat !== null ? String(ward.center_lat) : '')
    setCenterLng(ward.center_lng !== null ? String(ward.center_lng) : '')
    setRadiusMeters(ward.radius_meters !== null ? String(ward.radius_meters) : '2000')
    const rings = extractLeafletPolygons(ward.boundary_geojson)
    setVertices(rings[0] ?? [])
    setGeoJsonText(
      ward.boundary_geojson ? JSON.stringify(ward.boundary_geojson, null, 2) : '',
    )
  }

  function resetForm() {
    setEditing(null)
    setNumber('')
    setName('')
    setWardCode('')
    setDescription('')
    setCenterLat('')
    setCenterLng('')
    setRadiusMeters('2000')
    setVertices([])
    setGeoJsonText('')
  }

  function handleAddVertex(lat: number, lng: number) {
    const next = [...vertices, [lat, lng] as [number, number]]
    setVertices(next)
    const poly = polygonLatLngsToGeoJson(next)
    if (poly) {
      setGeoJsonText(JSON.stringify(poly))
      const centroid = computePolygonCentroid(next)
      if (centroid) {
        setCenterLat(String(centroid.lat))
        setCenterLng(String(centroid.lng))
      }
    }
  }

  function applyGeoJsonTextToEditor(rawText: string) {
    setError(null)
    try {
      const imported = parseImportedWardGeoJson(rawText)
      setVertices(imported.vertices)
      setGeoJsonText(JSON.stringify(imported.boundaryGeoJson, null, 2))
      if (imported.centroid) {
        setCenterLat(String(imported.centroid.lat))
        setCenterLng(String(imported.centroid.lng))
      }
      setAssignNotice(
        `Loaded GeoJSON boundary with ${imported.vertices.length} polygon vertices onto map.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid GeoJSON boundary.')
    }
  }

  function handleGeoJsonFileImport(file: File | null) {
    if (!file) return
    void file
      .text()
      .then((content) => applyGeoJsonTextToEditor(content))
      .catch(() => setError('Could not read the selected GeoJSON file.'))
  }

  function exportWardGeoJson(ward: AdminWard) {
    if (!ward.boundary_geojson) return
    const blob = new Blob([JSON.stringify(ward.boundary_geojson, null, 2)], {
      type: 'application/geo+json',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `ward-${ward.ward_number}-boundary.geojson`
    link.click()
    URL.revokeObjectURL(url)
  }

  async function save() {
    setError(null)
    setSaving(true)
    try {
      let parsedGeoJson: WardBoundaryGeoJson | null = null
      if (geoJsonText.trim()) {
        parsedGeoJson = parseImportedWardGeoJson(geoJsonText).boundaryGeoJson
      } else if (vertices.length >= 3) {
        parsedGeoJson = polygonLatLngsToGeoJson(vertices)
      }

      const latNum = centerLat.trim() ? Number(centerLat) : null
      const lngNum = centerLng.trim() ? Number(centerLng) : null
      const radNum = radiusMeters.trim() ? Number(radiusMeters) : null

      await saveAdminWard({
        id: editing?.id,
        wardNumber: z.coerce.number().int().positive().parse(number),
        name,
        wardCode,
        description,
        boundaryGeoJson: parsedGeoJson,
        centerLat: latNum,
        centerLng: lngNum,
        radiusMeters: latNum !== null && lngNum !== null ? radNum : null,
      })
      resetForm()
      onChanged()
      if (inspectWardId) setWorkspaceRevision((v) => v + 1)
    } catch (e) {
      setError(
        e instanceof SyntaxError
          ? 'Invalid GeoJSON syntax in boundary field.'
          : getFriendlyAuthError(e),
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleConfirmToggleActive() {
    if (!toggleTarget) return
    setToggleBusy(true)
    setError(null)
    try {
      await setSuperAdminWardActive(toggleTarget.id, !toggleTarget.is_active)
      setToggleTarget(null)
      onChanged()
      if (inspectWardId === toggleTarget.id) setWorkspaceRevision((v) => v + 1)
    } catch (err) {
      setError(getFriendlyAuthError(err))
    } finally {
      setToggleBusy(false)
    }
  }

  async function handleAssignAdminToWard(profileId: string, assign: boolean) {
    if (!inspectedWard) return
    setAssignBusy(true)
    setAssignNotice(null)
    try {
      await assignWardAdminToWard({ profileId, wardId: inspectedWard.id, assign })
      setSelectedAdminProfileId('')
      setAssignNotice(
        assign
          ? 'Ward Administrator assigned to this ward.'
          : 'Ward Administrator removed from this ward.',
      )
      onChanged()
      setWorkspaceRevision((v) => v + 1)
    } catch (err) {
      setError(getFriendlyAuthError(err))
    } finally {
      setAssignBusy(false)
    }
  }

  async function handleAssignWorkerToWard() {
    if (!inspectedWard || !selectedWorkerId) return
    setAssignBusy(true)
    setAssignNotice(null)
    try {
      await assignWorkerWard(selectedWorkerId, inspectedWard.id)
      setSelectedWorkerId('')
      setAssignNotice('Field worker assigned to this ward.')
      onChanged()
      setWorkspaceRevision((v) => v + 1)
    } catch (err) {
      setError(getFriendlyAuthError(err))
    } finally {
      setAssignBusy(false)
    }
  }

  function exportWardSummaryCsv() {
    if (!inspectedWard || !workspaceData) return
    exportRowsToCsv(
      workspaceData.complaints.map((c) => ({
        ward_number: inspectedWard.ward_number,
        ward_name: inspectedWard.ward_name,
        complaint_number: c.complaint_number,
        title: c.title,
        status: c.status,
        priority: c.priority,
        ward_match_method: c.ward_match_method,
        ward_verified: c.ward_verified ? 'Yes' : 'No',
        created_at: c.created_at,
      })),
      `ward-${inspectedWard.ward_number}-complaints`,
    )
  }

  const columns: DataTableColumn<AdminWard>[] = [
    { key: 'number', header: 'Ward #', cell: (row) => row.ward_number },
    {
      key: 'name',
      header: 'Ward Name',
      cell: (row) => (
        <div>
          <span className="text-ink font-medium">{row.ward_name}</span>
          {row.ward_code && (
            <span className="text-muted block font-mono text-xs">{row.ward_code}</span>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => (
        <StatusBadge dot tone={row.is_active ? 'success' : 'warning'}>
          {row.is_active ? 'Active' : 'Deactivated'}
        </StatusBadge>
      ),
    },
    {
      key: 'boundary',
      header: 'GIS Boundary',
      cell: (row) => (
        <StatusBadge
          tone={
            row.boundary_geojson
              ? 'success'
              : row.center_lat !== null
                ? 'info'
                : 'warning'
          }
        >
          {row.boundary_geojson
            ? 'Polygon configured'
            : row.center_lat !== null
              ? `Radius (${row.radius_meters ?? 2000} m)`
              : 'Not configured'}
        </StatusBadge>
      ),
    },
    { key: 'citizens', header: 'Citizens', cell: (row) => row.citizen_count },
    { key: 'workers', header: 'Workers', cell: (row) => row.worker_count },
    { key: 'complaints', header: 'Complaints', cell: (row) => row.complaint_count },
    {
      key: 'actions',
      header: 'Actions',
      cell: (row) => (
        <div className="flex flex-wrap gap-1.5">
          <Button
            leadingIcon={<Eye aria-hidden="true" size={14} />}
            onClick={() => {
              setInspectWardId(row.id)
              setInspectorTab('boundaries')
              setAssignNotice(null)
            }}
            size="sm"
            variant={inspectWardId === row.id ? 'primary' : 'secondary'}
          >
            Inspect
          </Button>
          <Button onClick={() => edit(row)} size="sm" variant="secondary">
            {isSuperAdmin ? 'Edit / GIS' : 'Edit'}
          </Button>
          {isSuperAdmin && (
            <Button
              leadingIcon={<Power aria-hidden="true" size={14} />}
              onClick={() => setToggleTarget(row)}
              size="sm"
              variant="ghost"
            >
              {row.is_active ? 'Deactivate' : 'Activate'}
            </Button>
          )}
        </div>
      ),
    },
  ]

  return (
    <div className="grid gap-5">
      {(isSuperAdmin || editing) && (
        <Card className="grid gap-4">
          <h2 className="font-display text-ink text-lg font-semibold">
            {editing
              ? `Edit Ward ${editing.ward_number} · ${editing.ward_name}`
              : 'Add Municipal Ward & GIS Boundary'}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <TextField
              label="Ward number"
              onChange={(e) => setNumber(e.currentTarget.value)}
              type="number"
              value={number}
            />
            <TextField
              label="Ward name"
              onChange={(e) => setName(e.currentTarget.value)}
              value={name}
            />
            <TextField
              label="Ward code (optional)"
              onChange={(e) => setWardCode(e.currentTarget.value)}
              placeholder="e.g. BLR-W01"
              value={wardCode}
            />
            <TextField
              label="Description"
              onChange={(e) => setDescription(e.currentTarget.value)}
              value={description}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <TextField
              label="Center latitude (optional)"
              onChange={(e) => setCenterLat(e.currentTarget.value)}
              placeholder="e.g. 12.9716"
              value={centerLat}
            />
            <TextField
              label="Center longitude (optional)"
              onChange={(e) => setCenterLng(e.currentTarget.value)}
              placeholder="e.g. 77.5946"
              value={centerLng}
            />
            <TextField
              label="Fallback geofence radius (m)"
              onChange={(e) => setRadiusMeters(e.currentTarget.value)}
              type="number"
              value={radiusMeters}
            />
          </div>

          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-mist text-xs font-medium">
                Click points on OpenStreetMap to draw the ward boundary polygon (
                {vertices.length} vertices)
              </p>
              <div className="flex gap-2">
                <Button
                  disabled={vertices.length === 0}
                  onClick={() => {
                    const next = vertices.slice(0, -1)
                    setVertices(next)
                    const poly = polygonLatLngsToGeoJson(next)
                    setGeoJsonText(poly ? JSON.stringify(poly) : '')
                  }}
                  size="sm"
                  variant="ghost"
                >
                  Undo vertex
                </Button>
                <Button
                  disabled={vertices.length === 0 && !geoJsonText}
                  onClick={() => {
                    setVertices([])
                    setGeoJsonText('')
                  }}
                  size="sm"
                  variant="ghost"
                >
                  Clear polygon
                </Button>
              </div>
            </div>
            <WardBoundaryEditorMap
              centerLat={centerLat ? Number(centerLat) : null}
              centerLng={centerLng ? Number(centerLng) : null}
              onAddVertex={handleAddVertex}
              radiusMeters={radiusMeters ? Number(radiusMeters) : null}
              vertices={vertices}
            />
          </div>

          <div className="grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-mist text-xs font-medium">
                Boundary GeoJSON (Polygon / MultiPolygon / Feature / FeatureCollection)
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <label className="border-line bg-abyss text-ink hover:border-neon/50 cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium">
                  Import .geojson / .json
                  <input
                    accept=".geojson,.json,application/geo+json,application/json"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.currentTarget.files?.[0] ?? null
                      handleGeoJsonFileImport(file)
                      e.currentTarget.value = ''
                    }}
                    type="file"
                  />
                </label>
                <Button
                  disabled={!geoJsonText.trim()}
                  onClick={() => applyGeoJsonTextToEditor(geoJsonText)}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  Apply GeoJSON to Map
                </Button>
                {editing?.boundary_geojson && (
                  <Button
                    leadingIcon={<Download aria-hidden="true" size={14} />}
                    onClick={() => exportWardGeoJson(editing)}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    Export GeoJSON
                  </Button>
                )}
              </div>
            </div>
            <textarea
              className="border-line bg-abyss text-ink min-h-20 rounded-xl border px-3 py-2 font-mono text-xs"
              onChange={(e) => setGeoJsonText(e.currentTarget.value)}
              placeholder='{"type":"Polygon","coordinates":[[[lng,lat],...]]}'
              value={geoJsonText}
            />
          </div>

          {error && <FormMessageBanner tone="error">{error}</FormMessageBanner>}
          <div className="flex gap-2">
            <Button loading={saving} onClick={() => void save()}>
              {editing ? 'Save ward & boundary' : 'Add ward'}
            </Button>
            {editing && (
              <Button onClick={resetForm} variant="ghost">
                Cancel
              </Button>
            )}
          </div>
        </Card>
      )}

      {wards?.length ? (
        <Card className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-ink text-lg font-semibold">
              {isSuperAdmin ? 'All Municipal Wards' : 'Assigned Wards'}
            </h2>
            <span className="text-muted text-xs">
              Click Inspect on any ward to manage assignments, view citizens, workers,
              complaints, schedules, statistics &amp; GIS boundaries.
            </span>
          </div>
          <DataTable
            caption="Ward directory"
            columns={columns}
            getRowKey={(row) => row.id}
            rows={wards}
          />
        </Card>
      ) : (
        <EmptyState
          description={
            isSuperAdmin
              ? 'Add a ward to route complaints, assign ward admins, and publish schedules.'
              : 'No wards are currently assigned to your Ward Admin account.'
          }
          title="No wards configured"
        />
      )}

      {inspectedWard && (
        <Card className="border-neon/30 grid gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <MapPinned aria-hidden="true" className="text-neon" size={18} />
                <h2 className="font-display text-ink text-xl font-semibold">
                  Ward {inspectedWard.ward_number} · {inspectedWard.ward_name}
                </h2>
                <StatusBadge dot tone={inspectedWard.is_active ? 'success' : 'warning'}>
                  {inspectedWard.is_active ? 'Active Ward' : 'Deactivated'}
                </StatusBadge>
              </div>
              {inspectedWard.description && (
                <p className="text-mist mt-1 text-xs">{inspectedWard.description}</p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={!workspaceData}
                leadingIcon={<Download aria-hidden="true" size={14} />}
                onClick={exportWardSummaryCsv}
                size="sm"
                variant="secondary"
              >
                Ward CSV Report
              </Button>
              <Button onClick={onOpenAnalytics} size="sm" variant="secondary">
                Open Reports
              </Button>
              <Button onClick={() => setInspectWardId(null)} size="sm" variant="ghost">
                Close Inspector
              </Button>
            </div>
          </div>

          {assignNotice && (
            <FormMessageBanner tone="success">{assignNotice}</FormMessageBanner>
          )}

          {workspaceError && <ErrorState description={workspaceError} />}

          {workspaceLoading && !workspaceData ? (
            <p className="text-muted py-4 text-sm">Loading ward workspace…</p>
          ) : (
            workspaceData && (
              <>
                <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  <StatCard
                    label="Citizens"
                    tone="text-neon"
                    value={workspaceData.stats.citizens}
                  />
                  <StatCard label="Workers" value={workspaceData.stats.workers} />
                  <StatCard
                    label="Complaints"
                    value={workspaceData.stats.totalComplaints}
                  />
                  <StatCard
                    label="Pending"
                    tone="text-warning"
                    value={workspaceData.stats.pendingComplaints}
                  />
                  <StatCard
                    label="Resolved"
                    tone="text-neon"
                    value={workspaceData.stats.resolvedComplaints}
                  />
                  <StatCard label="Schedules" value={workspaceData.stats.schedules} />
                </div>

                {isSuperAdmin && (
                  <div className="border-line bg-abyss/70 grid gap-4 rounded-xl border p-4">
                    <p className="eyebrow flex items-center gap-1.5">
                      <ShieldCheck aria-hidden="true" size={13} />
                      WARD ASSIGNMENTS (SUPER ADMIN)
                    </p>
                    <div className="grid gap-4 lg:grid-cols-2">
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="min-w-[14rem] flex-1">
                          <SelectField
                            label="Assign Ward Admin"
                            onChange={(e) =>
                              setSelectedAdminProfileId(e.currentTarget.value)
                            }
                            options={[
                              { label: 'Choose Ward Admin or Citizen', value: '' },
                              ...candidateAdmins.map((p) => ({
                                label: `${p.full_name ?? p.email} (${p.role})`,
                                value: p.id,
                              })),
                            ]}
                            value={selectedAdminProfileId}
                          />
                        </div>
                        <Button
                          disabled={!selectedAdminProfileId || assignBusy}
                          onClick={() =>
                            void handleAssignAdminToWard(selectedAdminProfileId, true)
                          }
                          size="sm"
                        >
                          Assign Admin
                        </Button>
                      </div>

                      <div className="flex flex-wrap items-end gap-2">
                        <div className="min-w-[14rem] flex-1">
                          <SelectField
                            label="Assign Field Worker to Ward"
                            onChange={(e) => setSelectedWorkerId(e.currentTarget.value)}
                            options={[
                              { label: 'Select provisioned worker', value: '' },
                              ...(workers ?? []).map((w) => ({
                                label: `${w.employee_number} · ${w.profile.full_name ?? w.profile.email}`,
                                value: w.id,
                              })),
                            ]}
                            value={selectedWorkerId}
                          />
                        </div>
                        <Button
                          disabled={!selectedWorkerId || assignBusy}
                          onClick={() => void handleAssignWorkerToWard()}
                          size="sm"
                          variant="secondary"
                        >
                          Assign Worker
                        </Button>
                      </div>
                    </div>

                    {inspectedWardAdmins.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                        <span className="text-muted flex items-center gap-1 font-medium">
                          <Users aria-hidden="true" size={13} /> Assigned Ward Admins:
                        </span>
                        {inspectedWardAdmins.map((a) => (
                          <span
                            className="border-line bg-panel inline-flex items-center gap-2 rounded-lg border px-2.5 py-1"
                            key={a.id}
                          >
                            <span className="text-ink font-medium">{a.admin_name}</span>
                            <button
                              className="text-danger hover:underline"
                              disabled={assignBusy}
                              onClick={() =>
                                void handleAssignAdminToWard(a.profile_id, false)
                              }
                              type="button"
                            >
                              Remove
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ['boundaries', 'Geographical Boundaries'],
                      ['citizens', `Citizens (${workspaceData.citizens.length})`],
                      ['workers', `Workers (${workspaceData.workers.length})`],
                      ['complaints', `Complaints (${workspaceData.complaints.length})`],
                      ['schedules', `Schedules (${workspaceData.schedules.length})`],
                    ] as const
                  ).map(([tabKey, label]) => (
                    <Button
                      key={tabKey}
                      onClick={() => setInspectorTab(tabKey)}
                      size="sm"
                      variant={inspectorTab === tabKey ? 'primary' : 'secondary'}
                    >
                      {label}
                    </Button>
                  ))}
                </div>

                {inspectorTab === 'boundaries' && (
                  <div className="grid gap-3">
                    <ComplaintLocationMap
                      heightClass="h-80"
                      points={[]}
                      showLegend={false}
                      wards={[inspectedWard]}
                    />
                    <p className="text-muted text-xs">
                      {inspectedWard.boundary_geojson
                        ? 'GeoJSON polygon boundary active for automatic GPS routing.'
                        : inspectedWard.center_lat !== null
                          ? `Circular center geofence (${inspectedWard.center_lat.toFixed(5)}, ${inspectedWard.center_lng?.toFixed(5)}, radius ${inspectedWard.radius_meters ?? 2000} m) active.`
                          : 'No GIS polygon or geofence configured yet; click Edit / GIS above to draw vertices on OpenStreetMap.'}
                    </p>
                  </div>
                )}

                {inspectorTab === 'citizens' && (
                  <DataTable
                    caption="Registered citizens in ward"
                    columns={[
                      {
                        key: 'name',
                        header: 'Citizen',
                        cell: (c) => (
                          <div>
                            <p className="text-ink font-medium">
                              {c.full_name ?? 'Resident'}
                            </p>
                            <p className="text-muted text-xs">{c.email}</p>
                          </div>
                        ),
                      },
                      {
                        key: 'phone',
                        header: 'Phone',
                        cell: (c) => c.phone ?? 'Not provided',
                      },
                      {
                        key: 'status',
                        header: 'Account',
                        cell: (c) => (
                          <StatusBadge
                            tone={c.account_status === 'active' ? 'success' : 'warning'}
                          >
                            {c.account_status}
                          </StatusBadge>
                        ),
                      },
                    ]}
                    emptyMessage="No citizens currently associated with this ward."
                    getRowKey={(c) => c.id}
                    rows={workspaceData.citizens}
                  />
                )}

                {inspectorTab === 'workers' && (
                  <DataTable
                    caption="Workers assigned to ward"
                    columns={[
                      {
                        key: 'emp',
                        header: 'Employee #',
                        cell: (w) => (
                          <span className="font-mono font-medium">
                            {w.employee_number}
                          </span>
                        ),
                      },
                      {
                        key: 'name',
                        header: 'Worker',
                        cell: (w) => (
                          <div>
                            <p className="text-ink font-medium">
                              {w.full_name ?? 'Worker'}
                            </p>
                            <p className="text-muted text-xs">{w.email}</p>
                          </div>
                        ),
                      },
                      {
                        key: 'availability',
                        header: 'Availability',
                        cell: (w) => (
                          <StatusBadge
                            tone={
                              w.availability_status === 'available'
                                ? 'success'
                                : 'warning'
                            }
                          >
                            {w.availability_status}
                          </StatusBadge>
                        ),
                      },
                    ]}
                    emptyMessage="No field workers currently assigned to this ward."
                    getRowKey={(w) => w.id}
                    rows={workspaceData.workers}
                  />
                )}

                {inspectorTab === 'complaints' && (
                  <DataTable
                    caption="Ward complaints"
                    columns={[
                      {
                        key: 'num',
                        header: 'Reference',
                        cell: (c) => (
                          <span className="text-neon font-mono font-semibold">
                            {c.complaint_number}
                          </span>
                        ),
                      },
                      { key: 'title', header: 'Title', cell: (c) => c.title },
                      {
                        key: 'status',
                        header: 'Status',
                        cell: (c) => (
                          <StatusBadge
                            tone={
                              c.status === 'resolved'
                                ? 'success'
                                : c.status === 'rejected'
                                  ? 'danger'
                                  : 'info'
                            }
                          >
                            {c.status.replaceAll('_', ' ')}
                          </StatusBadge>
                        ),
                      },
                      {
                        key: 'routing',
                        header: 'Ward verification',
                        cell: (c) => (
                          <span className="text-xs">
                            {c.ward_verified ? 'Verified' : 'Pending review'} (
                            {c.ward_match_method.replaceAll('_', ' ')})
                          </span>
                        ),
                      },
                    ]}
                    emptyMessage="No complaints submitted for this ward yet."
                    getRowKey={(c) => c.id}
                    rows={workspaceData.complaints}
                  />
                )}

                {inspectorTab === 'schedules' && (
                  <DataTable
                    caption="Ward collection schedules"
                    columns={[
                      {
                        key: 'date',
                        header: 'Schedule',
                        cell: (s) => `${s.scheduled_date} · ${s.scheduled_time}`,
                      },
                      {
                        key: 'category',
                        header: 'Category',
                        cell: (s) => s.category_name,
                      },
                      {
                        key: 'vehicle',
                        header: 'Vehicle / Route',
                        cell: (s) =>
                          [s.vehicle_number, s.route_notes].filter(Boolean).join(' · ') ||
                          '—',
                      },
                      {
                        key: 'status',
                        header: 'Status',
                        cell: (s) => (
                          <StatusBadge
                            tone={s.schedule_status === 'scheduled' ? 'info' : 'neutral'}
                          >
                            {s.schedule_status}
                          </StatusBadge>
                        ),
                      },
                    ]}
                    emptyMessage="No collection schedules published for this ward yet."
                    getRowKey={(s) => s.id}
                    rows={workspaceData.schedules}
                  />
                )}
              </>
            )
          )}
        </Card>
      )}

      <ConfirmModal
        busy={toggleBusy}
        confirmLabel={toggleTarget?.is_active ? 'Deactivate Ward' : 'Activate Ward'}
        description={
          toggleTarget?.is_active
            ? `Deactivate Ward ${toggleTarget.ward_number} · ${toggleTarget.ward_name}? New citizen reports and automatic GPS boundary matching will skip this ward, while all historical complaints and records are preserved.`
            : `Reactivate Ward ${toggleTarget?.ward_number} · ${toggleTarget?.ward_name} for active citizen reporting and GPS boundary routing?`
        }
        onClose={() => setToggleTarget(null)}
        onConfirm={() => void handleConfirmToggleActive()}
        open={toggleTarget !== null}
        title={toggleTarget?.is_active ? 'Deactivate municipal ward' : 'Activate ward'}
        variant={toggleTarget?.is_active ? 'danger' : 'primary'}
      />
    </div>
  )
}
