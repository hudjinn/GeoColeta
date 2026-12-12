export type Kind = 'lote' | 'infra' | 'diagnostico'
export type Status = 'draft' | 'pending' | 'syncing' | 'synced' | 'error' | 'conflict'
export type Values = Record<string, string | number>
export type XY = [number, number]
export type PositionSample = {
  id?: string; utmEast?: number; utmNorth?: number; latitude: number; longitude: number; altitude: number | null
  accuracy: number | null; altitudeAccuracy: number | null
  time: string; source: 'EPSG:4326'; method: 'gps' | 'manual' | 'demo' | 'mean'
  notes: string
}
export type Reading = PositionSample & { samples?: PositionSample[] }
export type Geometry = { type: 'Point'; coordinates: XY } | { type: 'Polygon'; coordinates: XY[][] }
export type Photo = { id: string; caption: string; time: string; blob?: Blob; path?: string }
export type Campaign = { id: string; name: string; tolerance: number; training: boolean; real_authorized: boolean; owner_id: string; archived_at?: string | null }
export type Square = { id: string; name: string; municipality: string; district: string }
export type Field = { key: string; label: string; type?: 'text' | 'date' | 'datetime-local' | 'number' | 'select' | 'textarea'; options?: string[]; when?: string; step?: string; required?: boolean }
export type Category = { id: string; code: string; label: string; color: string; fields: Field[] }
export type Collection = {
  id: string; owner: string; kind: Kind; status: Status; campaignId: string | null
  campaignChosen?: boolean
  collectorName?: string
  createdAt: string; updatedAt: string; step: number; tolerance: number
  values: Values; extra: Values; vertices: Reading[]; reading?: Reading
  history: Reading[]; vertexCaptureOrder?: string[]; photos: Photo[]; square?: Square; geometry?: Geometry
  revision: number; mutation: string; error?: string; syncStartedAt?: string; previousMutation?: string; retryAt?: number; deleted?: boolean; fictitious: boolean
}
export const modules = {
  lote: { title: 'Cadastro de lotes', description: 'Capture vértices e calcule a área e o perímetro de um lote.' },
  infra: { title: 'Inventário de infraestrutura de praças', description: 'Mapeie árvores, mobiliário, acessos e iluminação.' },
  diagnostico: { title: 'Diagnóstico territorial', description: 'Registre uma entrevista em sete etapas temáticas.' },
}
export const statuses: Record<Status, string> = {
  draft: 'Rascunho', pending: 'Aguardando sincronização', syncing: 'Sincronizando', synced: 'Sincronizado',
  error: 'Erro na sincronização', conflict: 'Conflito',
}
export const tolerances = [5, 10, 15, 20, 50, 100]
export const demoOwner = 'demo-local'
export const initialCollection = (owner: string, kind: Kind, tolerance: number): Collection => {
  const now = new Date()
  const time = now.toISOString()
  const date = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, kind === 'infra' ? 16 : 10)
  return {
    id: crypto.randomUUID(), owner, kind, status: 'draft', campaignId: null,
    createdAt: time, updatedAt: time, step: 0, tolerance, values: { date }, extra: {},
    vertices: [], history: [], photos: [], revision: 0, mutation: crypto.randomUUID(), fictitious: kind === 'diagnostico',
  }
}
