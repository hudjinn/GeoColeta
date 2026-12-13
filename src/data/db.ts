import Dexie, { type Table } from 'dexie'
import { demoOwner, initialCollection, type Campaign, type Category, type Collection, type Square } from '../domain/types'

export type Reference = { owner: string; role: 'aluno' | 'professor'; campaigns: Campaign[]; categories: Category[]; squares: Square[] }
type LocalSquare = Square & { owner: string; practiceId?: string }
class GeoDatabase extends Dexie {
  collections!: Table<Collection, [string, string]>
  editBackups!: Table<Collection, [string, string]>
  references!: Table<Reference, string>
  squares!: Table<LocalSquare, [string, string]>
  constructor() {
    super('geocoleta')
    this.version(1).stores({
      collections: '[owner+id],owner,[owner+status]',
      references: 'owner',
    })
    this.version(2).stores({ editBackups: '[owner+id]' })
    this.version(3).stores({ squares: '[owner+id],owner' })
  }
}
export const db = new GeoDatabase()
export const ownerCollections = (owner: string) => db.collections.where('owner').equals(owner).toArray()

export const completedPracticeCollections = () => db.collections.where('[owner+status]').equals([demoOwner, 'pending'])
  .filter(record => !record.deleted && record.revision === 0).toArray()

export async function transferPracticeCollections(owner: string, ids: string[]) {
  if (!owner || owner === demoOwner) throw new Error('Entre na sua conta para enviar as coletas.')
  return db.transaction('rw', db.collections, db.squares, async () => {
    const selected = new Set(ids)
    const records = (await completedPracticeCollections()).filter(record => selected.has(record.id))
    if (!records.length) return 0
    const squares = new Map((await db.squares.where('owner').equals(owner).toArray())
      .filter(square => square.practiceId).map(square => [square.practiceId, square]))
    const newSquares: LocalSquare[] = []
    const transferred = records.map(record => {
      let square = record.square
      if (square) {
        let linked = squares.get(square.id)
        if (!linked) {
          linked = { ...square, id: crypto.randomUUID(), owner, practiceId: square.id }
          squares.set(square.id, linked)
          newSquares.push(linked)
        }
        const { id, name, municipality, district } = linked
        square = { id, name, municipality, district }
      }
      return { ...record, owner, square, campaignId: null, campaignChosen: true, mutation: crypto.randomUUID(),
        retryAt: undefined, syncStartedAt: undefined, error: undefined }
    })
    if (newSquares.length) await db.squares.bulkAdd(newSquares)
    await db.collections.bulkAdd(transferred)
    await db.collections.bulkDelete(records.map(record => [demoOwner, record.id]))
    return transferred.length
  })
}

export async function patchCollection(owner: string, id: string, change: Partial<Collection> | ((current: Collection) => Partial<Collection>)) {
  await db.transaction('rw', db.collections, async () => {
    const current = await db.collections.get([owner, id])
    if (!current || current.status !== 'draft' || current.deleted) return
    const patch = typeof change === 'function' ? change(current) : change
    await db.collections.put({ ...current, ...patch, id, owner, updatedAt: new Date().toISOString() })
  })
}
export async function editCollection(record: Collection) {
  await db.transaction('rw', db.collections, db.editBackups, async () => {
    const key: [string, string] = [record.owner, record.id]
    const current = await db.collections.get(key)
    if (current?.status !== 'synced' || current.revision !== record.revision) throw new Error('Atualize a lista para editar esta coleta.')
    await db.editBackups.put(current)
    await db.collections.put({ ...current, status: 'draft', step: 0 })
  })
}
export async function saveSquareForDraft(owner: string, id: string, square: Square) {
  await db.transaction('rw', db.squares, db.collections, async () => {
    const current = await db.collections.get([owner, id])
    if (!current || current.kind !== 'infra' || current.status !== 'draft' || current.deleted) throw new Error('O rascunho não está disponível.')
    await db.squares.add({ ...square, owner })
    await db.collections.update([owner, id], { square, updatedAt: new Date().toISOString() })
  })
}

export async function completeCollection(owner: string, id: string, valid: (current: Collection) => void, nextTolerance?: number) {
  return db.transaction('rw', db.collections, db.editBackups, async () => {
    const key: [string, string] = [owner, id]
    const current = await db.collections.get(key)
    if (!current || current.status !== 'draft' || current.deleted) throw new Error('O rascunho já foi alterado.')
    valid(current)
    const idField = current.kind === 'diagnostico' ? 'interviewId' : 'code'
    const values = { ...current.values, [idField]: String(current.values[idField] ?? '').trim() || current.id }
    await db.collections.put({ ...current, values, status: 'pending', mutation: crypto.randomUUID(), updatedAt: new Date().toISOString() })
    await db.editBackups.delete(key)
    if (nextTolerance !== undefined && current.kind === 'infra' && current.square) {
      const next = initialCollection(owner, 'infra', nextTolerance)
      await db.collections.add({ ...next, square: current.square, campaignId: current.campaignId, campaignChosen: current.campaignChosen })
      return next.id
    }
  })
}
export function canSendIndividual(record: Collection, owner: string) {
  return record.owner === owner && owner !== demoOwner && !record.deleted && !record.campaignId &&
    (record.status === 'synced' || record.status === 'pending' && !record.syncStartedAt)
}

export async function sendIndividualsToCampaign(owner: string, records: Collection[], campaign: Campaign) {
  if (!campaign.training || campaign.archived_at) throw new Error('Escolha uma campanha de treinamento ativa.')
  await db.transaction('rw', db.collections, async () => {
    const currentRecords = await db.collections.bulkGet(records.map(record => [owner, record.id]))
    const updatedAt = new Date().toISOString()
    await db.collections.bulkPut(currentRecords.map((current, index) => {
      const record = records[index]
      if (record.owner !== owner || !current || current.mutation !== record.mutation || !canSendIndividual(current, owner)) {
        throw new Error('Uma coleta mudou desde que a lista foi aberta. Confira a lista e tente outra vez.')
      }
      return { ...current, campaignId: campaign.id, campaignChosen: true, tolerance: campaign.tolerance,
        status: 'pending', mutation: crypto.randomUUID(), updatedAt, error: undefined, retryAt: undefined, syncStartedAt: undefined }
    }))
  })
}
export async function discardDraft(record: Collection) {
  await db.transaction('rw', db.collections, db.editBackups, async () => {
    const key: [string, string] = [record.owner, record.id]
    const current = await db.collections.get(key)
    if (!current || current.status !== 'draft') throw new Error('O rascunho já foi alterado.')
    const backup = await db.editBackups.get(key)
    if (backup) await db.collections.put(backup)
    else if (!current.revision) await db.collections.delete(key)
    else throw new Error('A última versão salva está indisponível neste dispositivo.')
    await db.editBackups.delete(key)
  })
}
export async function discardCollection(record: Collection) {
  await db.transaction('rw', db.collections, db.editBackups, async () => {
    const key: [string, string] = [record.owner, record.id]
    const current = await db.collections.get(key)
    if (!current) return
    if (current.status === 'syncing') throw new Error('Aguarde esta tentativa de sincronização terminar.')
    if (current.revision === 0 && current.status === 'draft' || current.owner === demoOwner) {
      await db.collections.delete(key)
    } else {
      await db.collections.put({ ...current, deleted: true, previousMutation: current.mutation, status: 'pending', mutation: crypto.randomUUID(), error: undefined })
    }
    await db.editBackups.delete(key)
  })
}
