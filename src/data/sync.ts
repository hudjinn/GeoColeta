import { client } from './client'
import { db } from './db'
import { collectorName, fullName } from '../domain/people'
import type { Campaign, Category, Collection, Square } from '../domain/types'

const bucket = 'geocoleta-fotos'
type Remote = { id: string; owner_id: string; payload: Omit<Collection, 'owner' | 'status' | 'revision'>; revision: number; completed: boolean; deleted: boolean }
type Stage = { revision: number; completed: boolean; obsolete: string[] }
const message = (e: unknown) => e && typeof e === 'object' && 'message' in e ? String(e.message) : String(e)
const conflict = (e: unknown) => e && typeof e === 'object' && 'code' in e && e.code === 'GC409'
const isTransient = (e: unknown) => /fetch|network|timeout|offline|rede|timed out|session|tempor|502|503|504/i.test(message(e))
const toRecord = (r: Remote): Collection => ({ ...r.payload, owner: r.owner_id, revision: r.revision, status: r.completed ? 'synced' : 'pending' })

async function verifyAccount(owner: string) {
  const { data, error } = await client().auth.getSession()
  if (error) throw error
  const user = data.session?.user
  if (user?.id !== owner) throw new Error('Entre com a conta que criou a coleta.')
  return user
}

export async function loadReference(owner: string) {
  await verifyAccount(owner)
  const requests = await Promise.all([
    client().from('tb_perfil_usuario').select('role').eq('id', owner).maybeSingle(),
    client().from('tb_campanha').select().order('name').order('id'),
    client().from('tb_infraestrutura_tipo').select('id,code,label,color,fields').order('code'),
    client().from('tb_praca').select('id,name,municipality,district').order('name'),
  ])
  for (const result of requests) if (result.error) throw result.error
  await verifyAccount(owner)
  const reference = { owner, role: requests[0].data?.role === 'professor' ? 'professor' as const : 'aluno' as const,
    campaigns: (requests[1].data ?? []) as Campaign[], categories: (requests[2].data ?? []) as Category[],
    squares: (requests[3].data ?? []) as Square[] }
  await db.references.put(reference)
  return reference
}
export async function loadRemote(owner: string, campaignId?: string): Promise<Collection[]> {
  const results: Remote[] = []
  let cursor = '00000000-0000-0000-0000-000000000000'
  for (;;) {
    let query = client().from('tb_coleta').select('id,owner_id,payload,revision,completed,deleted').gt('id', cursor).order('id').limit(200)
    query = campaignId ? query.eq('campaign_id', campaignId).eq('deleted', false) : query.eq('owner_id', owner).eq('completed', true)
    const { data, error } = await query
    if (error) throw error
    if (!data?.length) break
    results.push(...data as Remote[])
    cursor = data[data.length - 1].id
    if (data.length < 200) break
  }
  if (campaignId) {
    const owners = [...new Set(results.map(row => row.owner_id))]
    const names = new Map<string, string | undefined>()
    for (let index = 0; index < owners.length; index += 200) {
      const { data, error } = await client().rpc('gc_campaign_collectors', {
        p_campaign_id: campaignId, p_owner_ids: owners.slice(index, index + 200),
      })
      if (error) break
      for (const profile of data ?? []) names.set(profile.owner_id, fullName(profile.full_name))
    }
    return results.map(row => ({ ...toRecord(row), collectorName: names.get(row.owner_id) }))
  }
  await db.transaction('rw', db.collections, async () => {
    for (const row of results) {
      const key: [string, string] = [owner, row.id]
      const previous = await db.collections.get(key)
      if (previous && (previous.status !== 'synced' || previous.revision > row.revision)) continue
      if (row.deleted) { if (previous) await db.collections.delete(key); continue }
      const record = toRecord(row)
      const photos = record.photos.map(photo => ({ ...photo, blob: previous?.photos.find(p => p.id === photo.id)?.blob }))
      await db.collections.put({ ...record, photos })
    }
  })
  return results.filter(r => !r.deleted).map(toRecord)
}

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client().rpc(name, args)
  if (error) throw error
  return data as T
}
export const createCampaign = (name: string, tolerance: number, training: boolean) =>
  rpc<string>('gc_campaign_create', { p_name: name, p_tolerance: tolerance, p_training: training })
export const updateCampaign = (id: string, name: string, tolerance: number, training: boolean) =>
  rpc<void>('gc_campaign_update', { p_id: id, p_name: name, p_tolerance: tolerance, p_training: training })
export const archiveCampaign = (id: string, archived: boolean) =>
  rpc<void>('gc_campaign_archive', { p_id: id, p_archived: archived })
export const deleteCampaign = (id: string) => rpc<void>('gc_campaign_delete', { p_id: id })
export const getSignupCode = () => rpc<{ code: string; expires_at: string }>('gc_signup_code', {})
export const loadProjectStudents = (after: string | null) =>
  rpc<{ student_id: string; full_name: string | null }[]>('gc_project_students', { p_after: after })
export const canRecoverProjectStudents = () => rpc<boolean>('gc_project_recovery_allowed', {})
export const photoBlob = async (path: string) => {
  const { data, error } = await client().storage.from(bucket).download(path)
  if (error) throw error
  return data
}

async function removePaths(paths: string[]) {
  for (let index = 0; index < paths.length; index += 100) {
    const { error } = await client().storage.from(bucket).remove(paths.slice(index, index + 100))
    if (error) throw error
  }
}
async function send(record: Collection, active: () => boolean) {
  const { owner, id, mutation, revision, deleted } = record
  const key: [string, string] = [owner, id]
  const verifyActiveAccount = async () => {
    if (!active()) throw new Error('Sessão local encerrada.')
    return verifyAccount(owner)
  }
  const user = await verifyActiveAccount()
  const values = { ...record.values, collector: collectorName(record, fullName(user.user_metadata?.full_name)) ?? owner }
  const photos = record.photos.map(p => ({
    id: p.id, caption: p.caption, time: p.time, path: owner + '/' + id + '/' + p.id + '.jpg',
  }))
  const payload = {
    id, mutation, kind: record.kind, campaignId: record.campaignId, createdAt: record.createdAt, updatedAt: record.updatedAt,
    step: record.step, tolerance: record.tolerance, values, extra: record.extra, vertices: record.vertices,
    vertexCaptureOrder: record.vertexCaptureOrder, reading: record.reading, history: record.history, square: record.square,
    geometry: record.geometry, fictitious: record.fictitious, photos,
  }
  const staged = await rpc<Stage>('gc_stage', { p_id: id, p_mutation: mutation, p_revision: revision, p_payload: deleted ? {} : payload,
    p_delete: !!deleted, p_actor: owner, p_previous: record.previousMutation ?? null })
  if (!staged.completed) {
    await verifyActiveAccount()
    await removePaths(staged.obsolete)
    if (!deleted) {
      for (const photo of photos) {
        await verifyActiveAccount()
        const local = record.photos.find(p => p.id === photo.id)
        if (!local?.blob) continue
        const { error } = await client().storage.from(bucket).upload(photo.path, local.blob, { upsert: true, contentType: 'image/jpeg' })
        if (error) throw error
      }
    }
    await verifyActiveAccount()
    await rpc<void>('gc_finish', { p_id: id, p_mutation: mutation })
  }
  await db.transaction('rw', db.collections, async () => {
    const current = await db.collections.get(key)
    if (current?.mutation !== mutation) return
    if (deleted) await db.collections.delete(key)
    else await db.collections.put({ ...current, values, revision: staged.revision, status: 'synced', error: undefined, retryAt: undefined,
      photos: current.photos.map((photo, i) => ({ ...photo, path: photos[i].path })) })
  })
}
let runningOwner: string | undefined
export async function synchronize(owner: string, active: () => boolean, retry = false) {
  const run = async () => {
    if (runningOwner || !active() || !navigator.onLine) return
    runningOwner = owner
    try {
      const records = await db.collections.where('owner').equals(owner).toArray()
      for (const record of records) {
        if (!active() || !navigator.onLine) break
        if (!['pending', 'syncing'].includes(record.status) && !(record.status === 'error' && (retry || (record.retryAt ?? Infinity) <= Date.now()))) continue
        const key: [string, string] = [owner, record.id]
        const claim = await db.transaction('rw', db.collections, async () => {
          const latest = await db.collections.get(key)
          if (!latest || latest.mutation !== record.mutation || latest.status !== record.status) return false
          if (!navigator.locks && latest.status === 'syncing' && Date.now() - Date.parse(latest.syncStartedAt ?? '') < 15 * 60_000) return false
          await db.collections.update(key, { status: 'syncing', syncStartedAt: new Date().toISOString(), error: undefined })
          return true
        })
        if (!claim) continue
        try {
          await send(record, active)
        } catch (error) {
          await db.transaction('rw', db.collections, async () => {
            const current = await db.collections.get(key)
            if (current?.mutation === record.mutation && current.status === 'syncing') {
              await db.collections.update(key, { status: conflict(error) ? 'conflict' : 'error', error: message(error),
                retryAt: isTransient(error) ? Date.now() + 45_000 : undefined })
            }
          })
        }
      }
    } finally { runningOwner = undefined }
  }
  if (navigator.locks) await navigator.locks.request('geocoleta-sync-' + owner, { ifAvailable: !retry }, lock => lock ? run() : undefined)
  else await run()
}

export async function reloadConflict(record: Collection, keepCopy = false) {
  const { data, error } = await client().from('tb_coleta').select('id,owner_id,payload,revision,completed,deleted').eq('id', record.id).maybeSingle()
  if (error) throw error
  if (data && !data.deleted && !data.completed) throw new Error('A versão remota ainda está sendo sincronizada.')
  const photos = keepCopy ? await Promise.all(record.photos.map(async p => {
    let blob = p.blob
    if (!blob && p.path) {
      const result = await client().storage.from(bucket).download(p.path)
      if (result.error) throw result.error
      blob = result.data
    }
    if (!blob) throw new Error('Uma fotografia não está disponível para a cópia.')
    return { id: crypto.randomUUID(), blob, caption: p.caption, time: p.time }
  })) : []
  await db.transaction('rw', db.collections, async () => {
    const key: [string, string] = [record.owner, record.id]
    const current = await db.collections.get(key)
    if (!current || current.status !== 'conflict' || current.mutation !== record.mutation) throw new Error('O conflito já foi alterado.')
    if (keepCopy) {
      await db.collections.add({ ...record, id: crypto.randomUUID(), status: 'draft', step: 0, photos,
        revision: 0, mutation: crypto.randomUUID(), previousMutation: undefined, error: undefined, deleted: false })
    }
    if (!data || data.deleted) await db.collections.delete(key)
    else await db.collections.put(toRecord(data as Remote))
  })
}
