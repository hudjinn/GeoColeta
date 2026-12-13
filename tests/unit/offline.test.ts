import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { completeCollection, db, discardCollection, discardDraft, editCollection, ownerCollections, patchCollection, sendIndividualsToCampaign, transferPracticeCollections } from '../../src/data/db'
import { demoOwner, initialCollection } from '../../src/domain/types'

const api = vi.hoisted(() => ({
  rpc: vi.fn(), upload: vi.fn(), remove: vi.fn(),
  auth: { getSession: vi.fn() },
}))
vi.mock('../../src/data/client', () => ({
  client: () => ({ ...api, storage: { from: () => ({ upload: api.upload, remove: api.remove }) } }),
}))
const { synchronize } = await import('../../src/data/sync')
const active = () => true
beforeEach(async () => {
  vi.clearAllMocks()
  vi.stubGlobal('navigator', { onLine: true })
  await db.collections.clear()
  await db.editBackups.clear()
  await db.squares.clear()
  api.auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'one' } } } })
})

describe('persistência local e sincronização', () => {
  it('transfere coletas concluídas uma única vez, preserva as fotos e reutiliza a praça', async () => {
    const square = { id: crypto.randomUUID(), name: 'Praça', municipality: 'Fortaleza', district: 'Centro' }
    const first = { ...initialCollection(demoOwner, 'infra', 10), status: 'pending' as const, square }
    first.photos = [{ id: 'f', caption: '', time: first.createdAt, blob: new Blob(['foto']) }]
    const second = { ...initialCollection(demoOwner, 'infra', 10), status: 'pending' as const, square }
    const draft = initialCollection(demoOwner, 'infra', 10)
    await db.collections.bulkAdd([first, second, draft])
    expect(await transferPracticeCollections('one', [first.id, draft.id])).toBe(1)
    expect(await transferPracticeCollections('two', [first.id])).toBe(0)
    expect(await transferPracticeCollections('one', [second.id])).toBe(1)
    const copied = await db.collections.get(['one', first.id])
    expect(copied).toMatchObject({ owner: 'one', status: 'pending', campaignId: null })
    expect(await copied?.photos[0].blob?.text()).toBe('foto')
    expect(copied?.square?.id).not.toBe(square.id)
    expect((await db.collections.get(['one', second.id]))?.square).toEqual(copied?.square)
    expect(await ownerCollections(demoOwner)).toEqual([draft])
  })

  it('preserva todo o lote quando uma coleta selecionada já mudou', async () => {
    const first = { ...initialCollection('one', 'infra', 10), status: 'synced' as const, revision: 1 }
    const second = { ...initialCollection('one', 'infra', 10), status: 'synced' as const, revision: 1 }
    const campaign = { id: 'turma', name: 'Turma', owner_id: 'teacher', training: true, real_authorized: false, tolerance: 20 }
    await db.collections.bulkAdd([first, { ...second, status: 'syncing' }])
    await expect(sendIndividualsToCampaign('one', [first, second], campaign)).rejects.toThrow('Uma coleta mudou')
    expect(await db.collections.get(['one', first.id])).toEqual(first)
  })

  it('usa o UUID como identificador ao concluir e mantém identificadores anteriores', async () => {
    const lot = initialCollection('one', 'lote', 10)
    const element = { ...initialCollection('one', 'infra', 10), values: { code: 'Elemento anterior' } }
    await db.collections.bulkAdd([lot, element])
    await completeCollection('one', lot.id, () => undefined)
    await completeCollection('one', element.id, () => undefined)
    expect((await db.collections.get(['one', lot.id]))?.values.code).toBe(lot.id)
    expect((await db.collections.get(['one', element.id]))?.values.code).toBe('Elemento anterior')
  })
  it('recupera o rascunho e o blob após reabrir o IndexedDB, com isolamento por conta', async () => {
    const draft = initialCollection('one', 'lote', 10)
    await db.collections.add(draft)
    await patchCollection('one', draft.id, { step: 2, photos: [{ id: 'p', caption: 'Legenda', time: draft.createdAt, blob: new Blob(['foto']) }] })
    db.close()
    await db.open()
    expect((await ownerCollections('one'))[0].step).toBe(2)
    expect(await (await ownerCollections('one'))[0].photos[0].blob?.text()).toBe('foto')
    expect(await ownerCollections('two')).toEqual([])
    await patchCollection('two', draft.id, { step: 3 })
    expect((await ownerCollections('one'))[0].step).toBe(2)
  })
  it('retenta falha de foto com a mesma mutação e só conclui depois dos arquivos', async () => {
    const draft = initialCollection('one', 'lote', 10)
    draft.photos = [{ id: 'f', caption: '', time: draft.createdAt, blob: new Blob(['a']) }]
    await db.collections.add(draft)
    await completeCollection('one', draft.id, () => undefined)
    api.rpc.mockImplementation(async (name: string) => ({ data: name === 'gc_stage' ? { revision: 1, completed: false, obsolete: [] } : null }))
    api.upload.mockResolvedValueOnce({ error: new Error('Falha parcial') }).mockResolvedValueOnce({ error: null })
    await synchronize('one', active)
    expect((await ownerCollections('one'))[0].status).toBe('error')
    expect(api.rpc.mock.calls.map(c => c[0])).toEqual(['gc_stage'])
    await synchronize('one', active, true)
    expect(api.rpc.mock.calls[1][1].p_mutation).toBe(api.rpc.mock.calls[0][1].p_mutation)
    expect(api.rpc.mock.calls[2][0]).toBe('gc_finish')
    expect((await ownerCollections('one'))[0].status).toBe('synced')
    expect(api.upload.mock.calls[0][0]).toBe(api.upload.mock.calls[1][0])
  })
  it('não envia offline ou com outra identidade e exibe conflito do servidor', async () => {
    const record = { ...initialCollection('one', 'infra', 10), status: 'pending' as const }
    await db.collections.add(record)
    vi.stubGlobal('navigator', { onLine: false })
    await synchronize('one', active)
    expect(api.rpc).not.toHaveBeenCalled()
    vi.stubGlobal('navigator', { onLine: true })
    api.auth.getSession.mockResolvedValueOnce({ data: { session: { user: { id: 'two' } } } })
    await synchronize('one', active)
    expect(api.rpc).not.toHaveBeenCalled()
    api.rpc.mockResolvedValue({ error: { code: 'GC409', message: 'Versão remota mais recente' } })
    await synchronize('one', active, true)
    expect((await ownerCollections('one'))[0].status).toBe('conflict')
  })
  it('descarta uma edição sem excluir a última versão sincronizada', async () => {
    const record = { ...initialCollection('one', 'lote', 10), revision: 1, status: 'synced' as const, values: { code: 'Versão sincronizada' } }
    await db.collections.add(record)
    await editCollection(record)
    await patchCollection('one', record.id, { values: { code: 'Edição local' } })
    await discardDraft(record)
    expect((await ownerCollections('one'))[0]).toMatchObject({ status: 'synced', revision: 1, values: { code: 'Versão sincronizada' } })
  })
  it('preserva a mutação anterior ao descartar envio parcialmente concluído', async () => {
    const record = { ...initialCollection('one', 'infra', 10), status: 'error' as const }
    await db.collections.add(record)
    await discardCollection(record)
    const next = (await ownerCollections('one'))[0]
    expect(next).toMatchObject({ previousMutation: record.mutation, deleted: true, status: 'pending' })
    expect(next.mutation).not.toBe(record.mutation)
  })
})
