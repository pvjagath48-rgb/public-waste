import { useCallback, useEffect, useMemo, useState } from 'react'
import { getFriendlyAuthError } from '../../../services/authErrors.ts'
import {
  listCitizenComplaints,
  listPublicSmartBins,
  listPublicWards,
  subscribeToAuthorizedTable,
  type ComplaintRecord,
} from '../../../services/citizenService.ts'
import type { SmartBinRecord, WardRecord } from '../../../types/waste.ts'
import {
  WardInteractiveMapWorkspace,
  type InteractiveComplaintPin,
} from '../../maps/WardInteractiveMapWorkspace.tsx'

interface CitizenWardMapProps {
  userId: string
  defaultWardId: string | null
  onOpenComplaint: (complaintId: string) => void
  onReportBin: (binCode: string) => void
}

export function CitizenWardMap({
  userId,
  defaultWardId,
  onOpenComplaint,
  onReportBin,
}: CitizenWardMapProps) {
  const [wards, setWards] = useState<WardRecord[]>([])
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([])
  const [smartBins, setSmartBins] = useState<SmartBinRecord[]>([])
  const [selectedWardId, setSelectedWardId] = useState(defaultWardId ?? '')
  const [statusFilter, setStatusFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)

  const refresh = useCallback(() => setRevision((v) => v + 1), [])

  useEffect(() => {
    let active = true
    void Promise.all([
      listPublicWards(),
      listCitizenComplaints(userId, {
        search: '',
        status: 'all',
        offset: 0,
        limit: 100,
      }),
      listPublicSmartBins(),
    ])
      .then(([wardRows, complaintRes, binRows]) => {
        if (!active) return
        setWards(wardRows)
        setComplaints(complaintRes.complaints)
        setSmartBins(binRows)
        setError(null)
      })
      .catch((err: unknown) => {
        if (active) setError(getFriendlyAuthError(err))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [revision, userId])

  useEffect(
    () =>
      subscribeToAuthorizedTable(`citizen-map:${userId}`, 'complaints', () => {
        refresh()
      }),
    [refresh, userId],
  )

  const wardNames = useMemo(
    () => new Map(wards.map((w) => [w.id, `Ward ${w.ward_number} · ${w.ward_name}`])),
    [wards],
  )

  const complaintPins = useMemo<InteractiveComplaintPin[]>(
    () =>
      complaints.map((c) => ({
        id: c.id,
        complaintNumber: c.complaint_number,
        title: c.title,
        wardId: c.ward_id,
        wardLabel: wardNames.get(c.ward_id) ?? 'Assigned ward',
        address: c.address,
        status: c.status,
        latitude: c.latitude,
        longitude: c.longitude,
        accuracyMeters: c.location_accuracy_m,
        createdAt: c.created_at,
        actionLabel: 'Open complaint details',
        onAction: () => onOpenComplaint(c.id),
      })),
    [complaints, onOpenComplaint, wardNames],
  )

  return (
    <WardInteractiveMapWorkspace
      complaints={complaintPins}
      error={error}
      loading={loading}
      onRefresh={refresh}
      onSelectCollectionPointForReport={onReportBin}
      onSelectedWardIdChange={setSelectedWardId}
      onStatusFilterChange={setStatusFilter}
      roleMode="citizen"
      selectedWardId={selectedWardId}
      smartBins={smartBins}
      statusFilter={statusFilter}
      subtitle="Explore your residential ward boundary, track your reported complaint pins, capture your GPS location, and find nearby waste collection bins."
      title="Citizen Ward & Waste Collection Map"
      wards={wards}
    />
  )
}
