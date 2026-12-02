import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { CircleCheck, Flag, Undo2 } from 'lucide-react'
import { completeCollection, db, discardDraft, patchCollection } from '../data/db'
import { infraFields, interview, lotFields, squareFields, validateCollection, yes } from '../domain/forms'
import { polygon, utm, xy } from '../domain/spatial'
import { modules, type Campaign, type Category, type Collection, type Reading, type Square, type Values } from '../domain/types'
import { Capture, CoordinateDetails } from './Capture'
import { FieldList } from './FieldList'
import { FieldMap } from './FieldMap'
import { LotResult, Quality, Vertices } from './LotResult'
import { Photos } from './Photos'

export type Workspace = { owner: string; online: boolean; demo: boolean; tolerance: number; campaigns: Campaign[]; categories: Category[]; squares: Square[]; role: 'aluno' | 'professor'; refresh: () => Promise<void> }
const lotSteps = ['Identificação', 'Levantamento dos vértices', 'Construção do polígono', 'Resultado do levantamento']
const infraSteps = ['Identificação e categoria', 'Coordenadas', 'Fotografias e revisão']
const allowedReal = (c?: Campaign) => !!c && !c.training && c.real_authorized

export function WizardRoute({ workspace }: { workspace: Workspace }) {
  const { id } = useParams()
  const state = useLiveQuery(async () => ({ record: id && await db.collections.get([workspace.owner, id]) }), [workspace.owner, id])
  if (!state) return <p role="status">Abrindo rascunho…</p>
  if (!state.record || state.record.status !== 'draft' || state.record.deleted) return <div className="stack"><p>Rascunho indisponível.</p><Link to="/coletas">Voltar a Minhas coletas</Link></div>
  return <Wizard key={state.record.id} record={state.record} workspace={workspace} />
}

function Wizard({ record, workspace }: { record: Collection; workspace: Workspace }) {
  const { owner, id, values, extra, step, vertices, kind, tolerance } = record
  const { campaigns, categories, online } = workspace
  const [error, setError] = useState('')
  const [recapture, setRecapture] = useState<number>()
  const [squareDraft, setSquareDraft] = useState<Values>()
  const [showDiscard, setShowDiscard] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [savingPhotos, setSavingPhotos] = useState(false)
  const navigate = useNavigate()
  const otherCollections = useLiveQuery(() => db.collections.where('owner').equals(owner).toArray(), [owner], [])
  const squares = [...new Map([...workspace.squares, ...otherCollections.flatMap(c => c.square ? [c.square] : [])].map(s => [s.id, s])).values()]
  const category = categories.find(c => c.id === values.category)
  const steps = kind === 'lote' ? lotSteps : kind === 'infra' ? infraSteps : interview.map(s => s.title)
  const activeCampaign = campaigns.find(c => c.id === record.campaignId)
  const access = activeCampaign?.training === false ? allowedReal(activeCampaign) && !record.fictitious : record.fictitious
  const consented = kind !== 'diagnostico' || access && values.consent === yes
  const patch = (change: Parameters<typeof patchCollection>[2]) => patchCollection(owner, id, change)
  const save = (change: Parameters<typeof patchCollection>[2]) => void patch(change).catch(() => setError('Não foi possível salvar o rascunho neste dispositivo.'))
  const field = (key: string, value: string | number) => save(current => {
    const next = { ...current.values, [key]: value }
    if (value === '') delete next[key]
    if (kind === 'diagnostico') {
      for (const dependent of interview.flatMap(s => s.fields)) if (dependent.when === key && value !== yes) delete next[dependent.key]
      if (key === 'consent' && value !== yes) return { values: { consent: value }, step: 0, reading: undefined, geometry: undefined, history: [], photos: [] }
    }
    return { values: next }
  })
  const nextStep = (index: number) => {
    if (savingPhotos) return
    setError('')
    if (kind === 'diagnostico' && !consented && index > 0) { setError('Confirme o consentimento antes de iniciar a entrevista.'); return }
    if (kind === 'lote' && index === 3 && !record.geometry) { setError('Finalize o polígono para abrir o resultado.'); return }
    setRecapture(undefined)
    save({ step: index })
  }
  const updateVertices = (action: (current: Reading[]) => Reading[]) =>
    save(current => ({ vertices: action(current.vertices), geometry: undefined }))
  function capture(reading: Reading) {
    setError('')
    if (kind === 'lote') {
      const readingId = crypto.randomUUID()
      const grid = utm(xy(reading))
      const vertex = { ...reading, utmEast: grid?.[0], utmNorth: grid?.[1] }
      save(current => ({
        history: [...current.history, reading], geometry: undefined,
        fictitious: current.fictitious || reading.method === 'demo' || !!reading.samples?.some(p => p.method === 'demo'),
        vertices: recapture === undefined ? [...current.vertices, { ...vertex, id: readingId }] :
          current.vertices.map((v, i) => i === recapture ? { ...vertex, id: v.id ?? readingId } : v),
        vertexCaptureOrder: recapture === undefined ? [...(current.vertexCaptureOrder ?? []), readingId] : current.vertexCaptureOrder,
      }))
      setRecapture(undefined)
    } else save(current => ({ fictitious: current.fictitious || reading.method === 'demo' || !!reading.samples?.some(p => p.method === 'demo'), history: [...current.history, reading], reading, geometry: { type: 'Point', coordinates: xy(reading) } }))
  }
  function finishPolygon() {
    try { const result = polygon(record.vertices); save({ geometry: result.geometry, step: 3 }); setError('') }
    catch (e) { setError((e as Error).message) }
  }
  function selectCampaign(campaignId: string) {
    const selected = campaigns.find(c => c.id === campaignId)
    save(current => ({ campaignId: selected?.id ?? null, tolerance: selected?.tolerance ?? workspace.tolerance,
      ...(current.fictitious || allowedReal(selected) ? {} : { fictitious: true, values: {}, reading: undefined, geometry: undefined, history: [], photos: [], step: 0 }) }))
  }
  function addSquare() {
    if (!squareDraft) return
    const square: Square = { id: crypto.randomUUID(), name: String(squareDraft.name ?? '').trim(),
      municipality: String(squareDraft.municipality ?? '').trim(), district: String(squareDraft.district ?? '').trim() }
    if (!square.name || !square.municipality || !square.district) { setError('Preencha nome, município e bairro da praça.'); return }
    save({ square }); setSquareDraft(undefined); setError('')
  }
  async function complete() {
    setSubmitting(true); setError('')
    try {
      await completeCollection(owner, id, c => {
        const selected = campaigns.find(campaign => campaign.id === c.campaignId)
        if (selected?.training === false && (!allowedReal(selected) || c.fictitious)) throw new Error('A campanha real exige autorização institucional e dados de campo.')
        if (kind === 'diagnostico' && !c.fictitious && !allowedReal(selected)) throw new Error('Campanha real sem autorização institucional.')
        validateCollection(c)
      })
      navigate('/coletas')
    } catch (e) { setError((e as Error).message); setSubmitting(false) }
  }
  const captureSection = (manual = false) => <Capture key={'capture-' + (recapture ?? 'next')} tolerance={tolerance} online={online && (kind !== 'diagnostico' || record.fictitious)}
    demo={workspace.demo && activeCampaign?.training !== false && (kind !== 'diagnostico' || record.fictitious)} startIndex={recapture ?? vertices.length}
    history={record.history} manual={manual} label={kind === 'lote' ? recapture === undefined ? 'Capturar próximo vértice' : 'Recapturar V' + (recapture + 1) : 'Capturar posição atual'}
    onRecord={capture} onDiscard={r => save(c => ({ history: [...c.history, { ...r, notes: ['Leitura descartada', r.notes].filter(Boolean).join(' · ') }] }))} />
  const photos = <Photos photos={record.photos} onBusy={setSavingPhotos} onChange={update => patch(r => ({ photos: update(r.photos) }))} />
  return <div className="stack wizard">
    <div className="page-heading"><div><Link to="/coletas" className="muted">Minhas coletas</Link><h1>{modules[kind].title}</h1></div><span className="chip"><CircleCheck size={16} /> Rascunho local</span></div>
    <ol className="steps" aria-label="Etapas" style={{ '--step-count': steps.length } as React.CSSProperties}>
      {steps.map((title, i) => <li key={title}><button type="button" aria-current={i === step ? 'step' : undefined} onClick={() => nextStep(i)}><span>{i + 1}</span><small>{kind === 'diagnostico' ? interview[i].code : title}</small></button></li>)}
    </ol>
    <section className="panel stack">
      <div className="section-heading"><h2>{steps[step]}</h2><span className="muted">Etapa {step + 1} de {steps.length}</span></div>
      {step === 0 && <label>Campanha de levantamento<select value={record.campaignId ?? ''} onChange={e => selectCampaign(e.target.value)}>
        <option value="">Coleta individual</option>{campaigns.map(c => <option key={c.id} value={c.id}>{c.name} · {c.training ? 'Treinamento' : 'Real'}</option>)}
      </select></label>}
      {kind === 'lote' && step === 0 && <FieldList fields={lotFields} values={values} onChange={field} />}
      {kind === 'lote' && step === 1 && <>
        {captureSection(true)}
        <div className="section-heading"><h3>Perímetro em levantamento</h3><span className="chip">{vertices.length} vértice(s)</span></div>
        <FieldMap online={online} vertices={vertices} label="Mapa dos vértices" />
        <Vertices vertices={vertices} onRecapture={setRecapture} onDelete={index => { setRecapture(undefined); updateVertices(list => list.filter((_, i) => i !== index)) }}
          onMove={(index, by) => { setRecapture(undefined); updateVertices(list => { const copy = [...list]; [copy[index], copy[index + by]] = [copy[index + by], copy[index]]; return copy }) }} />
        <button type="button" className="button" disabled={!vertices.length} onClick={() => {
          setRecapture(undefined)
          save(current => {
            const order = (current.vertexCaptureOrder ?? []).filter(key => current.vertices.some(v => v.id === key))
            const last = order.pop()
            return { geometry: undefined, vertexCaptureOrder: order, vertices: last ? current.vertices.filter(v => v.id !== last) : current.vertices.slice(0, -1) }
          })
        }}><Undo2 size={17} /> Desfazer última captura</button>
      </>}
      {kind === 'lote' && step === 2 && <>
        <p>Confira a ordem dos vértices. O último ponto será conectado ao primeiro ao finalizar.</p>
        <FieldMap online={online} vertices={vertices} label="Mapa do perímetro antes de fechar" />
        <Quality record={record} />
        <button className="button primary" type="button" onClick={finishPolygon}><Flag size={18} /> Finalizar polígono</button>
      </>}
      {kind === 'lote' && step === 3 && <><LotResult record={record} online={online} />{photos}</>}
      {kind === 'infra' && step === 0 && <>
        <div className="field-grid">
          <label>Praça *<select value={record.square?.id ?? ''} onChange={e => {
            const value = e.target.value
            if (value === 'new') setSquareDraft({})
            else { setSquareDraft(undefined); save({ square: squares.find(s => s.id === value) }) }
          }}><option value="">Selecione</option><option value="new">Cadastrar praça…</option>
            {squares.map(s => <option key={s.id} value={s.id}>{s.name} · {s.municipality}</option>)}</select></label>
          {!squareDraft && <button className="button align-end" type="button" onClick={() => setSquareDraft({})}>Cadastrar praça</button>}
        </div>
        {squareDraft && <div className="panel inner stack">
          <FieldList fields={squareFields} values={squareDraft} onChange={(k, v) => setSquareDraft(previous => ({ ...previous, [k]: v }))} />
          <div className="actions"><button className="button" type="button" onClick={addSquare}>Salvar praça</button><button className="button" type="button" onClick={() => setSquareDraft(undefined)}>Cancelar</button></div>
        </div>}
        {record.square && <small>{record.square.name} · {record.square.district}, {record.square.municipality}</small>}
        <FieldList fields={infraFields} values={values} onChange={field} />
        <label>Tipo de infraestrutura *<select value={values.category ?? ''} onChange={e => {
          const value = e.target.value
          save(c => ({ values: { ...c.values, category: value }, extra: {} }))
        }}><option value="">Selecione</option>{categories.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
        {category && <>
          <FieldList fields={category.fields} values={extra} onChange={(k, v) => save(current => {
            const extra = { ...current.extra, [k]: v }
            if (v === '') delete extra[k]
            return { extra }
          })} />
          {category.code === 'rampa' && <p className="notice neutral">Registre a condição observada. A avaliação técnica de acessibilidade depende de medições específicas.</p>}
        </>}
      </>}
      {kind === 'infra' && step === 1 && <>{captureSection()}{record.reading && <div className="panel inner stack"><h3>Posição registrada</h3><CoordinateDetails reading={record.reading} /></div>}</>}
      {kind === 'infra' && step === 2 && <><Quality record={record} />{photos}</>}
      {kind === 'diagnostico' && <>
        {step === 0 && <>
          <p className="notice neutral">{activeCampaign?.training === false ? activeCampaign.real_authorized ? 'Confirme a entrevista real e registre o consentimento antes da coleta.' : 'Campanha real aguardando liberação institucional.' : 'Entrevista didática. Utilize nomes e informações fictícias.'}</p>
          {allowedReal(activeCampaign) && <label className="check"><input type="checkbox" checked={!record.fictitious}
            onChange={e => save({ fictitious: !e.target.checked, values: {}, reading: undefined, geometry: undefined, history: [], photos: [], step: 0 })} /> Entrevista real nesta campanha</label>}
          <FieldList fields={interview[0].fields.filter(f => f.key === 'consent')} values={values} onChange={field} />
        </>}
        {consented && <>
          {step === 5 && <p className="notice neutral">Registre as respostas autorrelatadas pela família.</p>}
          <FieldList fields={interview[step].fields.filter(f => f.key !== 'consent')} values={values} onChange={field} />
          {step === 0 && <>{captureSection()}{record.reading && <div className="panel inner stack"><h3>Posição registrada</h3><CoordinateDetails reading={record.reading} /></div>}</>}
          {step === 6 && <><p className="muted">As fotografias são opcionais. Evite imagens que identifiquem pessoas.</p>{photos}</>}
        </>}
      </>}
      {error && <p className="notice bad" role="alert">{error}</p>}
      <div className="wizard-footer actions">
        <button className="button" type="button" onClick={() => nextStep(step - 1)} disabled={!step}>Voltar</button>
        {step < steps.length - 1 ? <button className="button primary" type="button" onClick={() => nextStep(step + 1)}>Continuar</button> :
          <button className="button primary" type="button" disabled={submitting || savingPhotos} onClick={() => void complete()}><CircleCheck size={18} /> Concluir coleta</button>}
      </div>
    </section>
    <button className="button danger" type="button" disabled={savingPhotos} onClick={() => setShowDiscard(true)}>Descartar rascunho</button>
    {showDiscard && <div className="panel stack" role="alertdialog" aria-label="Descartar rascunho">
      <p>{record.revision ? 'Descartar as alterações e restaurar a última versão sincronizada?' : 'Descartar este rascunho e suas fotografias?'}</p><div className="actions">
        <button className="button danger" type="button" onClick={() => void discardDraft(record).then(() => navigate('/coletas')).catch(e => { setError(e.message); setShowDiscard(false) })}>Confirmar descarte</button>
        <button className="button" type="button" onClick={() => setShowDiscard(false)}>Cancelar</button>
      </div></div>}
  </div>
}
