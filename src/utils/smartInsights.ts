import { haversineDistanceMeters } from '../services/gpsService.ts'

interface InsightComplaint {
  id: string
  ward_id: string
  ward_name: string
  priority: 'low' | 'normal' | 'high' | 'urgent'
  title: string
  latitude: number | null
  longitude: number | null
  created_at: string
  status: string
}

interface InsightBin {
  id: string
  ward_id: string
  location_name: string
  fill_level_percent: number | null
  latitude: number | null
  longitude: number | null
}

export interface SmartInsight {
  kind: 'dumping' | 'overflow' | 'ward' | 'collection' | 'hotspot'
  title: string
  detail: string
}

export function buildSmartInsights(
  complaints: InsightComplaint[],
  bins: InsightBin[],
): SmartInsight[] {
  const insights: SmartInsight[] = []
  const open = complaints.filter(
    (c) => !['resolved', 'rejected', 'cancelled'].includes(c.status),
  )
  const clusters: InsightComplaint[][] = []
  for (const complaint of open.filter(
    (c) => c.latitude !== null && c.longitude !== null,
  )) {
    const cluster = clusters.find((items) => {
      const first = items[0]!
      return (
        haversineDistanceMeters(
          first.latitude!,
          first.longitude!,
          complaint.latitude!,
          complaint.longitude!,
        ) <= 150
      )
    })
    if (cluster) cluster.push(complaint)
    else clusters.push([complaint])
  }
  clusters
    .filter((cluster) => cluster.length >= 2)
    .slice(0, 3)
    .forEach((cluster) => {
      insights.push({
        kind: 'dumping',
        title: 'Repeated dumping location',
        detail: `${cluster.length} open reports cluster near ${cluster[0]!.title}. Prioritize a site inspection and scheduled pickup.`,
      })
    })

  bins
    .filter((bin) => (bin.fill_level_percent ?? 0) >= 85)
    .slice(0, 3)
    .forEach((bin) => {
      insights.push({
        kind: 'overflow',
        title: 'Frequently overflowing bin',
        detail: `${bin.location_name} is at ${Math.round(bin.fill_level_percent ?? 0)}% capacity. Increase collection frequency or review capacity.`,
      })
    })

  const wardCounts = new Map<string, { name: string; count: number; urgent: number }>()
  for (const complaint of open) {
    const current = wardCounts.get(complaint.ward_id) ?? {
      name: complaint.ward_name,
      count: 0,
      urgent: 0,
    }
    current.count += 1
    if (complaint.priority === 'urgent' || complaint.priority === 'high')
      current.urgent += 1
    wardCounts.set(complaint.ward_id, current)
  }
  ;[...wardCounts.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)
    .forEach((ward) => {
      insights.push({
        kind: 'ward',
        title: 'High-complaint ward',
        detail: `${ward.name} has ${ward.count} open reports, including ${ward.urgent} high/urgent reports. Review route capacity and collection coverage.`,
      })
    })

  const hotspots = open.filter(
    (complaint) => complaint.priority === 'urgent' && complaint.latitude !== null,
  )
  if (hotspots.length) {
    insights.push({
      kind: 'hotspot',
      title: 'Environmental hotspot candidate',
      detail: `${hotspots.length} urgent mapped reports need human review for environmental response prioritization.`,
    })
  }
  if (open.length > 0) {
    insights.push({
      kind: 'collection',
      title: 'Collection improvement opportunity',
      detail:
        'Use the repeated-location clusters and high-fill bins to adjust schedules before adding new routes.',
    })
  }
  return insights.slice(0, 10)
}
