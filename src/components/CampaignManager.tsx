import { useState, type FormEvent } from 'react'
import { Archive, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { archiveCampaign, createCampaign, deleteCampaign, updateCampaign } from '../data/sync'
import { type Campaign, tolerances } from '../domain/types'
import type { Workspace } from './Wizard'

type Editor = { id?: string; name: string; tolerance: number; training: boolean }
type Confirmation = { campaign: Campaign; action: 'archive' | 'delete' }

export function CampaignManager({ workspace, campaigns, selected, onSelect }: {
  workspace: Workspace; campaigns: Campaign[]; selected: string; onSelect: (id: string) => void
}) {
  const [editor, setEditor] = useState<Editor>()
  const [confirmation, setConfirmation] = useState<Confirmation>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const campaign = campaigns.find(item => item.id === selected)
  const canManage = !!campaign && campaign.archived_at !== undefined && workspace.online && !busy

  async function change(action: () => Promise<void>) {
    setError(''); setNotice(''); setBusy(true)
    try {
      await action()
      try { await workspace.refresh() }
      catch { setError('A alteração foi salva, mas a lista não pôde ser atualizada. Reabra o aplicativo para consultar a lista.') }
    } catch (cause) {
      setError(cause && typeof cause === 'object' && 'message' in cause ? String(cause.message) : 'Não foi possível salvar a alteração.')
    } finally { setBusy(false) }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor || !editor.name.trim() || busy || !workspace.online) return
    const { id, name, tolerance, training } = editor
    void change(async () => {
      if (id) {
        await updateCampaign(id, name.trim(), tolerance, training)
        setNotice('Campanha atualizada.')
      } else {
        const created = await createCampaign(name.trim(), tolerance, training)
        onSelect(created)
        setNotice('Campanha criada.')
      }
      setEditor(undefined)
    })
  }

  function confirm() {
    if (!confirmation || busy || !workspace.online) return
    const { campaign, action } = confirmation
    void change(async () => {
      if (action === 'archive') {
        await archiveCampaign(campaign.id, true)
        setNotice('Campanha arquivada.')
      } else {
        await deleteCampaign(campaign.id)
        onSelect('')
        setNotice('Campanha excluída.')
      }
      setConfirmation(undefined)
    })
  }

  return <section className="panel stack" aria-labelledby="campaign-heading">
    <div className="section-heading">
      <h2 id="campaign-heading">Campanhas</h2>
      <button type="button" className="button primary" disabled={!workspace.online || busy || !!editor || !!confirmation}
        onClick={() => { setEditor({ name: '', tolerance: workspace.tolerance, training: true }); setError(''); setNotice('') }}>
        <Plus size={18} /> Nova campanha
      </button>
    </div>
    {campaigns.length === 0 ? <p className="muted">Você ainda não tem campanhas.</p> :
      <div className="record-list" aria-label="Suas campanhas">
        {campaigns.map(item => <button type="button" className="record-row" key={item.id} aria-pressed={item.id === selected}
          disabled={!workspace.online || busy || !!editor || !!confirmation}
          onClick={() => { setError(''); setNotice(''); onSelect(item.id) }}>
          <span><strong>{item.name}</strong><small>{item.training ? 'Treinamento' : 'Real'} · {item.tolerance} m</small></span>
          {item.archived_at && <span className="chip">Arquivada</span>}
        </button>)}
      </div>}
    {campaign && !editor && !confirmation && <>
      {workspace.online && campaign.archived_at === undefined &&
        <p className="notice neutral">Aplique a migration de campanhas no Supabase para editar, arquivar ou excluir.</p>}
      <div className="actions">
        <button type="button" className="button" disabled={!canManage} onClick={() => {
          setEditor({ id: campaign.id, name: campaign.name, tolerance: campaign.tolerance, training: campaign.training })
          setError(''); setNotice('')
        }}><Pencil size={17} /> Editar campanha</button>
        {campaign.archived_at ? <button className="button" type="button" disabled={!canManage} onClick={() => void change(async () => {
          await archiveCampaign(campaign.id, false)
          setNotice('Campanha reativada.')
        })}><RotateCcw size={17} /> Reativar</button> :
          <button className="button" type="button" disabled={!canManage} onClick={() => { setConfirmation({ campaign, action: 'archive' }); setError(''); setNotice('') }}>
            <Archive size={17} /> Arquivar
          </button>}
        <button type="button" className="button danger" disabled={!canManage} onClick={() => { setConfirmation({ campaign, action: 'delete' }); setError(''); setNotice('') }}>
          <Trash2 size={17} /> Excluir campanha
        </button>
      </div>
    </>}
    {editor && <form className="panel inner stack" onSubmit={save}>
      <h3>{editor.id ? 'Editar campanha' : 'Criar campanha'}</h3>
      <div className="field-grid">
        <label>Nome<input value={editor.name} onChange={e => setEditor({ ...editor, name: e.target.value })} maxLength={160} required /></label>
        <label>Tolerância<select value={editor.tolerance} onChange={e => setEditor({ ...editor, tolerance: Number(e.target.value) })}>
          {tolerances.map(t => <option key={t} value={t}>{t} m</option>)}</select></label>
        <label>Finalidade<select value={editor.training ? 'training' : 'real'} onChange={e => setEditor({ ...editor, training: e.target.value === 'training' })}>
          <option value="training">Treinamento</option><option value="real">Real · requer liberação institucional</option></select></label>
      </div>
      <div className="actions">
        <button className="button primary" disabled={!workspace.online || busy || !editor.name.trim()}>{editor.id ? 'Salvar alterações' : 'Criar campanha'}</button>
        <button className="button" type="button" disabled={busy} onClick={() => { setEditor(undefined); setError('') }}>Cancelar</button>
      </div>
    </form>}
    {confirmation && <div className="notice warn stack" role="alertdialog" aria-label={confirmation.action === 'archive' ? 'Confirmar arquivamento' : 'Confirmar exclusão'}>
      <p>{confirmation.action === 'archive' ? 'Arquivar ' : 'Excluir '}<strong>{confirmation.campaign.name}</strong>?</p>
      <p>{confirmation.action === 'archive' ? 'A campanha será fechada para novos convites e novas coletas. Você continuará com acesso às entregas.' :
        'A exclusão é definitiva e está disponível para campanhas sem participantes ou coletas.'}</p>
      <div className="actions">
        <button type="button" className={'button ' + (confirmation.action === 'delete' ? 'danger' : 'primary')} disabled={busy || !workspace.online} onClick={confirm}>
          {confirmation.action === 'archive' ? 'Confirmar arquivamento' : 'Confirmar exclusão'}</button>
        <button type="button" className="button" disabled={busy} onClick={() => { setConfirmation(undefined); setError('') }}>Cancelar</button>
      </div>
    </div>}
    {notice && <p className="notice good" role="status">{notice}</p>}
    {error && <p className="notice bad" role="alert">{error}</p>}
  </section>
}
