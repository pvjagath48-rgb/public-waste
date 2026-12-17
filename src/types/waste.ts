export type UserRole = 'citizen' | 'worker' | 'ward_admin' | 'super_admin' | 'admin'

export function isAdminRole(role: UserRole | null | undefined): boolean {
  return role === 'admin' || role === 'super_admin' || role === 'ward_admin'
}

export function isSuperAdminRole(role: UserRole | null | undefined): boolean {
  return role === 'admin' || role === 'super_admin'
}

export type WasteReportStatus =
  | 'submitted'
  | 'under_review'
  | 'verified'
  | 'assigned'
  | 'in_progress'
  | 'resolved'
  | 'rejected'
  | 'reopened'
  | 'cancelled'

export type WardMatchMethod =
  'gps_boundary' | 'manual' | 'profile_default' | 'qr_bin' | 'admin_verified'

export interface WasteReportLocation {
  latitude: number
  longitude: number
  accuracyMeters?: number
  address?: string
}

export interface WasteReport {
  id: string
  reporterId: string
  description: string
  location: WasteReportLocation
  status: WasteReportStatus
  createdAt: string
  updatedAt: string
}

export interface WardBoundaryGeoJson {
  type: 'Polygon' | 'MultiPolygon' | 'Feature'
  coordinates?: unknown
  geometry?: {
    type: 'Polygon' | 'MultiPolygon'
    coordinates: unknown
  }
  properties?: Record<string, unknown>
}

export interface WardRecord {
  id: string
  ward_number: number
  ward_name: string
  ward_code: string | null
  description: string | null
  boundary_geojson: WardBoundaryGeoJson | null
  center_lat: number | null
  center_lng: number | null
  radius_meters: number | null
  area_sq_km: number | null
  population_estimate: number | null
  is_active?: boolean
  deactivated_at?: string | null
}

export interface SmartBinRecord {
  id: string
  bin_code: string
  qr_token?: string
  device_id?: string | null
  sensor_model?: string | null
  sensor_protocol?: string | null
  ward_id: string
  ward_number?: number
  ward_name?: string
  location_name: string
  latitude: number | null
  longitude: number | null
  bin_type: 'organic' | 'recyclable' | 'plastic' | 'hazardous' | 'mixed' | 'e_waste'
  capacity_liters: number
  fill_level_percent: number | null
  battery_percent: number | null
  sensor_status: 'unconfigured' | 'online' | 'offline' | 'maintenance'
  last_telemetry_at: string | null
  is_active: boolean
}

export interface WorkerLiveLocation {
  worker_id: string
  employee_number: string
  worker_name: string
  ward_id: string | null
  is_sharing_enabled: boolean
  latitude: number | null
  longitude: number | null
  accuracy_meters: number | null
  heading: number | null
  speed_mps: number | null
  last_updated_at: string
}

export interface DuplicateComplaintCandidate {
  id: string
  complaint_number: string
  title: string
  status: WasteReportStatus
  category_name: string
  distance_meters: number
  description?: string
  similarity_score?: number
  image_similarity_available?: boolean
  created_at: string
}

export interface AiWasteClassification {
  classificationLabel:
    | 'Plastic'
    | 'Paper'
    | 'Metal'
    | 'Glass'
    | 'Organic'
    | 'Electronic waste'
    | 'Construction waste'
    | 'Other'
  suggestedCategory: string
  suggestedPriority: 'low' | 'normal' | 'high' | 'urgent'
  confidence: number
  tags: string[]
  method: 'gemini_vision' | 'heuristic_text'
  notes: string
}
