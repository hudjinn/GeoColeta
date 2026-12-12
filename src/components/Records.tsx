import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { FileDown, LocateFixed, Pencil, Trash2 } from 'lucide-react'
import { canSendIndividual, discardCollection, editCollection, sendIndividualsToCampaign } from '../data/db'
import { reloadConflict } from '../data/sync'
import { downloadExport, recordName, type ExportFormat } from '../domain/export'
import { conservation, infraFields, interview, lotFields, quality, validateCollection, yes } from '../domain/forms'
import { collectorName } from '../domain/people'
import { demoOwner, modules, statuses, type Collection, type Kind, type Status } from '../domain/types'
import { CoordinateDetails } from './Capture'
import { FieldMap, type MapItem } from './FieldMap'
import { LotResult, Quality } from './LotResult'
import { Photos } from './Photos'
import type { Workspace } from './Wizard'

export function ExportControls({ records, workspace }: { records: Collection[]; workspace: Workspace }) {
  const [type, setType] = useState<ExportFormat>('geojson')
  const [lots, setLots] = useState<'polygons' | 'vertices'>('polygons')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  return <details className="panel exports"><summary><FileDown size={18} /> Exportar coletas exibidas</summary>
    <div className="field-grid">
      <label>Formato<select value={type} onChange={e => setType(e.target.value as ExportFormat)}><option value="geojson">GeoJSON · WGS 84</option><option value="csv">CSV</option><option value="xlsx">XLSX</option></select></label>
      {records.some(r => r.kind === 'lote') && <label>Camada de lotes<select value={lots} onChange={e => setLots(e.target.value as typeof lots)}><option value="polygons">Polígonos</option><option value="vertices">Vértices</option></select></label>}
    </div>
    <button className="button primary" type="button" disabled={busy} onClick={async () => {
      setNotice(''); setBusy(true)
      try {
        const exported = records.map(record => record.owner === workspace.owner && workspace.fullName
          ? { ...record, collectorName: workspace.fullName } : record)
        await downloadExport(type, exported, workspace.categories, lots)
        setNotice('Arquivo gerado.')
      }
      catch (e) { setNotice((e as Error).message) }
      finally { setBusy(false) }
    }}>Baixar arquivo</button>
    {notice && <p role="status">{notice}</p>}
  </details>
}

export function Details({ record, workspace, own = false }: { record: Collection; workspace: Workspace; own?: boolean }) {
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<'delete' | 'conflict'>()
  const [destination, setDestination] = useState('')
  const [sending, setSending] = useState(false)
  const [queued, setQueued] = useState(false)
  const category = workspace.categories.find(c => c.id === record.values.category)
  const campaign = workspace.campaigns.find(c => c.id === record.campaignId)
  const destinations = own && canSendIndividual(record, workspace.owner)
    ? workspace.campaigns.filter(c => c.training && !c.archived_at) : []
  const author = collectorName(record, record.owner === workspace.owner ? workspace.fullName : undefined)
  const attributes = record.kind === 'lote' ? lotFields : record.kind === 'infra' ? infraFields : interview.flatMap(s => s.fields)
  const rows = attributes.filter(f => (!f.when || record.values[f.when] === yes) && record.values[f.key] !== undefined)
  const update = async (action: () => Promise<unknown>) => {
    try { await action(); setConfirm(undefined) }
    catch (e) { setError(e && typeof e === 'object' && 'message' in e ? String(e.message) : String(e)) }
  }
  return <article className="panel stack record-details">
    <div className="section-heading"><div><h2>{recordName(record)}</h2><p className="muted">{modules[record.kind].title} · {new Date(record.updatedAt).toLocaleString('pt-BR')}</p></div><span className={'chip status-' + record.status}>{statuses[record.status]}</span></div>
    {record.owner !== demoOwner && <p className="muted">{campaign?.name ?? (record.campaignId ? 'Coleta de campanha' : 'Coleta individual')}</p>}
    {queued && record.status === 'synced' && <p className="notice good" role="status">Coleta enviada à campanha.</p>}
    {queued && record.status !== 'synced' && <p className="notice neutral" role="status">Envio à campanha na fila. Acompanhe em <Link to="/sincronizacao">Sincronização</Link>.</p>}
    {record.kind === 'diagnostico' && <p className="notice neutral">{record.fictitious ? 'Entrevista didática com dados fictícios' : 'Entrevista real autorizada'}</p>}
    {record.square && <p><strong>{record.square.name}</strong> · {record.square.district}, {record.square.municipality} · {category?.label}</p>}
    <dl className="attributes">
      {author && <div><dt>Responsável pela coleta</dt><dd>{author}</dd></div>}
      {rows.map(f => <div key={f.key}><dt>{f.label}</dt><dd>{String(record.values[f.key])}</dd></div>)}
      {category?.fields.filter(f => record.extra[f.key] !== undefined).map(f => <div key={f.key}><dt>{f.label}</dt><dd>{String(record.extra[f.key])}</dd></div>)}</dl>
    {record.kind === 'lote' && record.geometry ? <LotResult record={record} online={workspace.online} /> : <Quality record={record} />}
    {record.reading && <CoordinateDetails reading={record.reading} />}
    {record.photos.length > 0 && <Photos photos={record.photos} />}
    {record.error && <p className="notice bad" role="alert">{record.error}</p>}
    {error && <p className="notice bad" role="alert">{error}</p>}
    {destinations.length > 0 && <form className="stack" onSubmit={async e => {
      e.preventDefault()
      const target = destinations.find(c => c.id === destination)
      if (!target || sending) return
      setSending(true); setError('')
      try { await sendIndividualsToCampaign(workspace.owner, [record], target); setQueued(true) }
      catch (e) { setError((e as Error).message) }
      finally { setSending(false) }
    }}>
      <label>Campanha para envio<select value={destination} onChange={e => setDestination(e.target.value)} required>
        <option value="">Selecione a campanha da turma</option>
        {destinations.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select></label>
      <button type="submit" className="button primary" disabled={!destination || sending}>Enviar à campanha</button>
    </form>}
    {own && <div className="actions">
      {record.status === 'draft' && <Link className="button" to={'/editar/' + record.id}><Pencil size={16} /> Editar rascunho</Link>}
      {record.status === 'synced' && <button className="button" onClick={() => void update(async () => {
        await editCollection(record)
        navigate('/editar/' + record.id)
      })}><Pencil size={16} /> Editar coleta</button>}
      {record.geometry && <Link className="button" to={'/mapa?coleta=' + record.id}><LocateFixed size={16} /> Ver no mapa</Link>}
      {record.status === 'conflict' && !record.deleted && <button className="button" disabled={!workspace.online} onClick={() => setConfirm('conflict')}>Carregar versão remota</button>}
      <button className="button danger" disabled={record.status === 'syncing'} onClick={() => setConfirm('delete')}><Trash2 size={16} /> Excluir coleta</button>
    </div>}
    {confirm && <div className="notice warn stack" role="alertdialog" aria-label="Confirmar alteração">
      <p>{confirm === 'delete' ? 'Excluir a coleta e as fotografias deste registro?' : 'Substituir a versão local pela versão remota?'}</p>
      <div className="actions">
        <button className="button danger" onClick={() => void update(() => confirm === 'delete' ? discardCollection(record) : reloadConflict(record))}>Confirmar</button>
        <button className="button" onClick={() => setConfirm(undefined)}>Cancelar</button>
      </div>
    </div>}
  </article>
}

type Props = { records: Collection[]; workspace: Workspace }

function BatchDelivery({ records, workspace }: Props) {
  const [destination, setDestination] = useState('')
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState<{ error: boolean; text: string }>()
  const eligible = records.filter(record => canSendIndividual(record, workspace.owner))
  const campaigns = workspace.campaigns.filter(c => c.training && !c.archived_at)
  const target = campaigns.find(c => c.id === destination)
  return <>
    {eligible.length > 0 && <details className="panel exports">
      <summary>Enviar coletas em lote</summary>
      {campaigns.length ? <form className="stack" onSubmit={async e => {
        e.preventDefault()
        if (!target || sending) return
        setSending(true); setMessage(undefined)
        try {
          await sendIndividualsToCampaign(workspace.owner, eligible, target)
          setDestination('')
          setMessage({ error: false, text: eligible.length === 1
            ? '1 coleta entrou na fila de envio.' : eligible.length + ' coletas entraram na fila de envio.' })
        } catch (error) { setMessage({ error: true, text: (error as Error).message }) }
        finally { setSending(false) }
      }}>
        <p className="muted">O envio inclui as coletas individuais prontas para envio nos filtros atuais.</p>
        <label>Campanha para envio em lote<select value={destination} onChange={e => setDestination(e.target.value)} required>
          <option value="">Selecione a campanha da turma</option>
          {campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select></label>
        <button type="submit" className="button primary" disabled={!target || sending}>
          {eligible.length === 1 ? 'Enviar 1 coleta' : 'Enviar ' + eligible.length + ' coletas'}
        </button>
      </form> : <p className="muted">Nenhuma campanha ativa disponível. Atualize a lista em <Link to="/configuracoes">Configurações → Campanhas</Link>.</p>}
    </details>}
    {message && <p className={'notice ' + (message.error ? 'bad' : 'neutral')} role={message.error ? 'alert' : 'status'}>
      {message.text}{!message.error && <> Acompanhe em <Link to="/sincronizacao">Sincronização</Link>.</>}
    </p>}
  </>
}

export function Records({ records, workspace }: Props) {
  const [kind, setKind] = useState<Kind | ''>('')
  const [campaign, setCampaign] = useState('')
  const [status, setStatus] = useState<Status | ''>('')
  const [date, setDate] = useState('')
  const [selected, select] = useState('')
  const visible = records.filter(r => !r.deleted && (!kind || r.kind === kind) && (!campaign || (r.campaignId ?? 'individual') === campaign) &&
    (!status || r.status === status) && (!date || String(r.values.date ?? new Date(r.createdAt).toLocaleDateString('sv-SE')).slice(0, 10) === date))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const item = visible.find(r => r.id === selected)
  return <div className="stack">
    <div className="page-heading"><div><h1>Minhas coletas</h1><p className="muted">Consulte registros, rascunhos e a qualidade das leituras.</p></div><Link className="button primary" to="/">Nova coleta</Link></div>
    <div className="panel field-grid four">
      <label>Formulário<select value={kind} onChange={e => setKind(e.target.value as Kind | '')}><option value="">Todos</option>{Object.entries(modules).map(([id, m]) => <option key={id} value={id}>{m.title}</option>)}</select></label>
      <label>Campanha<select value={campaign} onChange={e => setCampaign(e.target.value)}><option value="">Todas</option><option value="individual">Coleta individual</option>{workspace.campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>Data da coleta<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      <label>Situação<select value={status} onChange={e => setStatus(e.target.value as Status | '')}><option value="">Todas</option>{Object.entries(statuses).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
    </div>
    <BatchDelivery records={visible} workspace={workspace} />
    <ExportControls records={visible} workspace={workspace} />
    {visible.length ? <div className="record-list">{visible.map(r => <button key={r.id} className="record-row" aria-pressed={r.id === selected} onClick={() => select(r.id)}>
      <span><strong>{recordName(r)}</strong><small>{modules[r.kind].title}{r.owner !== demoOwner &&
        ' · ' + (workspace.campaigns.find(c => c.id === r.campaignId)?.name ?? (r.campaignId ? 'Coleta de campanha' : 'Coleta individual'))}</small></span><span className={'chip status-' + r.status}>{statuses[r.status]}</span></button>)}</div> :
      <div className="panel empty"><h2>Nenhuma coleta para exibir</h2><p className="muted">Inicie uma atividade ou ajuste os filtros.</p></div>}
    {item && <Details key={item.id} record={item} workspace={workspace} own />}
  </div>
}

export function CollectionMap({ records, workspace, initialId = '', teacher = false }: Props & { initialId?: string; teacher?: boolean }) {
  const [category, setCategory] = useState('')
  const [condition, setCondition] = useState('')
  const [selection, select] = useState<string[]>(initialId ? [initialId] : [])
  const visible = records.filter(r => !r.deleted && r.geometry && (!category || r.values.category === category) && (!condition || r.values.conservation === condition))
  const items: MapItem[] = visible.map(r => ({ id: r.id, geometry: r.geometry!, color: workspace.categories.find(c => c.id === r.values.category)?.color }))
  return <div className="stack">
    <div className="panel stack">
      <div className="field-grid">
        <label>Categoria<select value={category} onChange={e => setCategory(e.target.value)}><option value="">Todas</option>{workspace.categories.map(c => <option value={c.id} key={c.id}>{c.label}</option>)}</select></label>
        <label>Conservação<select value={condition} onChange={e => setCondition(e.target.value)}><option value="">Todas</option>{conservation.map(c => <option key={c}>{c}</option>)}</select></label>
      </div>
      <FieldMap online={workspace.online && !visible.some(r => r.kind === 'diagnostico' && !r.fictitious)} items={items} onSelect={select} focusId={initialId} />
      {!workspace.online && <small>Mapa-base indisponível offline. As geometrias salvas continuam visíveis.</small>}
      <ul className="legend">{workspace.categories.map(c => <li key={c.id}><i style={{ background: c.color }} />{c.label}</li>)}</ul>
      {visible.length > 0 && <label>Coleta no mapa<select value={selection.length === 1 && visible.some(r => r.id === selection[0]) ? selection[0] : ''} onChange={e => select(e.target.value ? [e.target.value] : [])}>
        <option value="">Selecione uma coleta</option>{visible.map(r => <option key={r.id} value={r.id}>
          {[recordName(r), teacher ? collectorName(r) : null].filter(Boolean).join(' · ')}
        </option>)}
      </select></label>}
    </div>
    {visible.filter(r => selection.includes(r.id)).map(r => <Details key={r.id} record={r} workspace={workspace} own={!teacher && r.owner === workspace.owner} />)}
  </div>
}

export function issues(record: Collection) {
  const result = [] as string[]
  if (record.status !== 'synced') result.push('Envio incompleto')
  try { validateCollection(record) }
  catch (error) { result.push((error as Error).message) }
  if (quality(record).above) result.push('Acima da tolerância')
  return result
}
