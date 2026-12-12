import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { CircleCheck, Undo2 } from 'lucide-react'
import { completeCollection, db, discardDraft, patchCollection, saveSquareForDraft } from '../data/db'
import { infraFields, interview, lotFields, squareFields, validateCollection, validateIdentification, yes } from '../domain/forms'
import { polygon, utm, xy } from '../domain/spatial'
import { demoOwner, modules, type Campaign, type Category, type Collection, type Field, type Reading, type Square, type Values } from '../domain/types'
import { Capture } from './Capture'
import { FieldList } from './FieldList'
import { FieldMap } from './FieldMap'
import { LotResult, Vertices } from './LotResult'
import { Photos } from './Photos'

export type Workspace = { owner: string; fullName?: string; online: boolean; tolerance: number; campaigns: Campaign[]; categories: Category[]; squares: Square[]; role: 'aluno' | 'professor'; refresh: () => Promise<void> }
// Mantém as chaves de etapa usadas por rascunhos salvos em versões anteriores.
const lotSteps = [{ key: 0, label: 'Sobre o lote' }, { key: 1, label: 'Marcar os cantos' }, { key: 3, label: 'Revisar o lote' }]
const infraSteps = [{ key: 0, label: 'Coletar elementos' }]
const interviewSteps = ['Apresentação e posição', 'Família e serviços', 'Estudo e trabalho', 'Produção e dívidas', 'Cultura e participação', 'Bem-estar e serviços', 'Observações e foto']
const mainInterviewFields = [
  ['respondent', 'community'], ['people', 'water', 'internet'],
  ['schoolYears', 'youth', 'dropout', 'dropReason'], ['land', 'tools', 'debt', 'debtImpact'],
  ['culture', 'frequency', 'traditionLost', 'lostName'], ['food', 'policyArrives', 'policyMissing'],
  ['problems', 'strengths', 'priorities'],
]
const allowedReal = (c?: Campaign) => !!c && !c.training && c.real_authorized
const interviewIdentification = (values: Values): Values => Object.fromEntries(
  ['date', 'interviewId'].filter(key => values[key] !== undefined).map(key => [key, values[key]]),
)

function FormFields({ fields, main, values, onChange, more = 'Mais informações' }: {
  fields: Field[]; main: string[]; values: Values; onChange: (key: string, value: string | number) => void; more?: string
}) {
  const optional = fields.filter(f => !main.includes(f.key))
  return <>
    <FieldList fields={fields.filter(f => main.includes(f.key))} values={values} onChange={onChange} />
    {optional.length > 0 && <details className="form-detail"><summary>{more}</summary><FieldList fields={optional} values={values} onChange={onChange} /></details>}
  </>
}

export function WizardRoute({ workspace }: { workspace: Workspace }) {
  const { id } = useParams()
  const state = useLiveQuery(async () => ({ record: id && await db.collections.get([workspace.owner, id]) }), [workspace.owner, id])
  if (!state) return <p role="status">Abrindo rascunho…</p>
  if (!state.record || state.record.status !== 'draft' || state.record.deleted) return <div className="stack"><p>Rascunho indisponível.</p><Link to="/coletas">Voltar a Minhas coletas</Link></div>
  return <Wizard key={state.record.id} record={state.record} workspace={workspace} />
}

function Wizard({ record, workspace }: { record: Collection; workspace: Workspace }) {
  const { owner, id, values, extra, vertices, kind, tolerance } = record
  const { campaigns, categories, online } = workspace
  const [error, setError] = useState('')
  const [recapture, setRecapture] = useState<number>()
  const [squareDraft, setSquareDraft] = useState<Values>({})
  const [squareTab, setSquareTab] = useState<'cadastro' | 'elementos'>('elementos')
  const [savingSquare, setSavingSquare] = useState(false)
  const [showDiscard, setShowDiscard] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [savingPhotos, setSavingPhotos] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()
  const localSquares = useLiveQuery(async () => {
    if (kind !== 'infra') return []
    const [catalog, drafts] = await Promise.all([
      db.squares.where('owner').equals(owner).toArray(),
      db.collections.where('owner').equals(owner).toArray(),
    ])
    const saved = catalog.map(({ id, name, municipality, district }) => ({ id, name, municipality, district }))
    return [...saved, ...drafts.flatMap(c => !c.deleted && c.square ? [c.square] : [])]
  }, [owner, kind], [])
  const squares = [...new Map([...workspace.squares, ...localSquares, ...(record.square ? [record.square] : [])].map(s => [s.id, s])).values()]
  const category = categories.find(c => c.id === values.category)
  const steps = kind === 'lote' ? lotSteps : kind === 'infra' ? infraSteps : interviewSteps.map((label, key) => ({ key, label }))
  const step = kind === 'infra' ? 0 : kind === 'lote' && record.step === 2 ? 1 : record.step
  const stage = steps.findIndex(s => s.key === step)
  const next = steps[stage + 1]
  useEffect(() => { window.scrollTo(0, 0) }, [step])
  const activeCampaign = campaigns.find(c => c.id === record.campaignId)
  const activeCampaigns = campaigns.filter(c => !c.archived_at)
  const canContinue = kind === 'infra' && record.revision === 0 && !activeCampaign?.archived_at
  const access = activeCampaign?.training === false ? allowedReal(activeCampaign) && !record.fictitious : record.fictitious
  const consented = kind !== 'diagnostico' || access && values.consent === yes
  const patch = (change: Parameters<typeof patchCollection>[2]) => patchCollection(owner, id, change)
  const save = (change: Parameters<typeof patchCollection>[2]) => void patch(change).catch(() => setError('Não foi possível salvar o rascunho neste dispositivo.'))
  const field = (key: string, value: string | number) => save(current => {
    const next = { ...current.values, [key]: value }
    if (value === '') delete next[key]
    if (kind === 'diagnostico') {
      for (const dependent of interview.flatMap(s => s.fields)) if (dependent.when === key && value !== yes) delete next[dependent.key]
      if (key === 'consent' && value !== yes) return { values: { ...interviewIdentification(current.values), consent: value }, step: 0, reading: undefined, geometry: undefined, history: [], photos: [] }
    }
    return { values: next }
  })
  async function nextStep(index: number) {
    if (savingPhotos) return
    setError('')
    try {
      await patch(current => {
        if (step === 0 && index > step) {
          if (kind === 'diagnostico' && !access) throw new Error('Use uma campanha autorizada e confirme o tipo de entrevista.')
          validateIdentification(current)
          if (kind === 'diagnostico' && !current.reading) throw new Error('Capture a posição antes de continuar.')
        }
        return { step: index, ...(kind === 'lote' && index === 3 ? { geometry: polygon(current.vertices).geometry } : {}) }
      })
      setRecapture(undefined)
    } catch (e) { setError((e as Error).message) }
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
        vertices: recapture === undefined ? [...current.vertices, { ...vertex, id: readingId }] :
          current.vertices.map((v, i) => i === recapture ? { ...vertex, id: v.id ?? readingId } : v),
        vertexCaptureOrder: recapture === undefined ? [...(current.vertexCaptureOrder ?? []), readingId] : current.vertexCaptureOrder,
      }))
      setRecapture(undefined)
    } else save(current => ({ history: [...current.history, reading], reading, geometry: { type: 'Point', coordinates: xy(reading) } }))
  }
  function selectCampaign(campaignId: string) {
    const selected = campaigns.find(c => c.id === campaignId)
    save(current => ({ campaignId: selected?.id ?? null, campaignChosen: true, tolerance: selected?.tolerance ?? workspace.tolerance,
      ...(current.kind === 'diagnostico' && !current.fictitious && !allowedReal(selected) ?
        { fictitious: true, values: interviewIdentification(current.values), reading: undefined, geometry: undefined, history: [], photos: [], step: 0 } : {}) }))
  }
  async function addSquare() {
    if (savingSquare) return
    const square: Square = { id: crypto.randomUUID(), name: String(squareDraft.name ?? '').trim(),
      municipality: String(squareDraft.municipality ?? '').trim(), district: String(squareDraft.district ?? '').trim() }
    if (!square.name || !square.municipality || !square.district) { setError('Preencha nome, município e bairro da praça.'); return }
    setSavingSquare(true); setError('')
    try {
      await saveSquareForDraft(owner, id, square)
      setSquareDraft({})
      setSquareTab('elementos')
    } catch (e) { setError((e as Error).message) }
    finally { setSavingSquare(false) }
  }
  async function complete(continueCollecting = false) {
    setSubmitting(true); setError('')
    try {
      const nextId = await completeCollection(owner, id, c => {
        const selected = campaigns.find(campaign => campaign.id === c.campaignId)
        if (!c.campaignId && !c.campaignChosen && c.revision === 0 && activeCampaigns.length) {
          throw new Error('Escolha a campanha da turma ou selecione Coleta individual.')
        }
        if (selected?.archived_at && c.revision === 0 && Date.parse(c.createdAt) >= Date.parse(selected.archived_at)) {
          throw new Error('Esta campanha foi arquivada antes do início da coleta. Escolha outra campanha.')
        }
        if (selected?.training === false && (!allowedReal(selected) || c.fictitious)) throw new Error('A campanha real exige autorização institucional e dados de campo.')
        if (kind === 'diagnostico' && !c.fictitious && !allowedReal(selected)) throw new Error('Campanha real sem autorização institucional.')
        validateCollection(c)
      }, continueCollecting && canContinue ? activeCampaign?.tolerance ?? workspace.tolerance : undefined)
      if (nextId) navigate('/editar/' + nextId, { replace: true, state: { elementSaved: true } })
      else navigate('/coletas')
    } catch (e) { setError((e as Error).message); setSubmitting(false) }
  }
  const captureSection = (manual = false) => <Capture key={'capture-' + (recapture ?? 'next')} tolerance={tolerance} online={online && (kind !== 'diagnostico' || record.fictitious)}
    history={record.history} manual={manual} saved={kind === 'lote' ? vertices.at(recapture ?? -1) : record.reading}
    label={kind === 'lote' ? recapture === undefined ? 'Marcar canto ' + (vertices.length + 1) : 'Marcar novamente o canto ' + (recapture + 1) :
      record.reading ? 'Capturar posição novamente' : 'Capturar posição'}
    instruction={kind === 'lote' ? 'Vá até cada canto e marque a posição. Siga a ordem do contorno do lote.' : 'No local da coleta, use o GPS do aparelho para salvar a posição.'}
    onRecord={capture} onDiscard={r => save(c => ({ history: [...c.history, { ...r, notes: ['Leitura descartada', r.notes].filter(Boolean).join(' · ') }] }))} />
  const photos = <Photos photos={record.photos} onBusy={setSavingPhotos} onChange={update => patch(r => ({ photos: update(r.photos) }))} />
  return <div className="stack wizard">
    <div className="page-heading"><div><Link to="/coletas" className="muted">Minhas coletas</Link><h1>{modules[kind].title}</h1></div><span className="chip"><CircleCheck size={16} /> Rascunho local</span></div>
    {kind === 'infra' && <div className="actions" role="group" aria-label="Modo de inventário">
      <button type="button" className={'button' + (squareTab === 'cadastro' ? ' primary' : '')} aria-pressed={squareTab === 'cadastro'}
        disabled={savingSquare || savingPhotos || submitting} onClick={() => { setError(''); setSquareTab('cadastro') }}>Cadastrar praça</button>
      <button type="button" className={'button' + (squareTab === 'elementos' ? ' primary' : '')} aria-pressed={squareTab === 'elementos'}
        disabled={savingSquare || submitting} onClick={() => { setError(''); setSquareTab('elementos') }}>Coletar elementos</button>
    </div>}
    {kind === 'infra' && squareTab === 'cadastro' ? <form className="panel stack" onSubmit={e => { e.preventDefault(); void addSquare() }}>
      <h2>Cadastro de praça</h2>
      <FieldList fields={squareFields} values={squareDraft} onChange={(k, v) => setSquareDraft(previous => ({ ...previous, [k]: v }))} />
      {error && <p className="notice bad" role="alert">{error}</p>}
      <button className="button primary" disabled={savingSquare}>Salvar praça</button>
    </form> : <section className="panel stack">
      <div className="section-heading"><h2>{steps[stage].label}</h2>{kind !== 'infra' && <span className="muted">Etapa {stage + 1} de {steps.length}</span>}</div>
      {kind !== 'infra' && <progress className="form-progress" aria-label="Progresso do formulário" value={stage + 1} max={steps.length} />}
      {kind === 'infra' && location.state?.elementSaved && <p className="notice good" role="status">Elemento salvo. Registre o próximo na mesma praça.</p>}
      {(activeCampaign || activeCampaigns.length > 0) && <label>Campanha<select
        value={record.campaignId ?? (record.campaignChosen || record.revision > 0 ? 'individual' : '')}
        onChange={e => selectCampaign(e.target.value)}>
        <option value="" disabled>Selecione o destino da coleta</option>
        <option value="individual">Coleta individual</option>{campaigns.filter(c => !c.archived_at || c.id === record.campaignId).map(c =>
          <option key={c.id} value={c.id}>{c.name}{c.archived_at ? ' · Arquivada' : c.training ? '' : ' · Real'}</option>)}
      </select></label>}
      {owner !== demoOwner && !record.campaignId && !activeCampaigns.length && <p className="notice neutral">
        Esta coleta ficará como individual. Se a turma já tem uma campanha, atualize a lista em <Link to="/configuracoes">Configurações → Campanhas</Link>.
      </p>}
      {kind === 'lote' && step === 0 && <FormFields fields={lotFields} main={['municipality', 'district', 'use']} values={values} onChange={field} />}
      {kind === 'lote' && step === 1 && <>
        {captureSection(true)}
        <p role="status">{vertices.length} {vertices.length === 1 ? 'canto marcado' : 'cantos marcados'}. Marque pelo menos 3 para fechar o lote.</p>
        {vertices.length > 0 && <FieldMap online={online} vertices={vertices} label="Mapa dos cantos marcados" />}
        {vertices.length > 0 && <details className="form-detail"><summary>Revisar ou corrigir os cantos</summary><Vertices vertices={vertices} onRecapture={index => { setRecapture(index); window.scrollTo(0, 0) }} onDelete={index => { setRecapture(undefined); updateVertices(list => list.filter((_, i) => i !== index)) }}
          onMove={(index, by) => { setRecapture(undefined); updateVertices(list => { const copy = [...list]; [copy[index], copy[index + by]] = [copy[index + by], copy[index]]; return copy }) }} />
        <button type="button" className="button" disabled={!vertices.length} onClick={() => {
          setRecapture(undefined)
          save(current => {
            const order = (current.vertexCaptureOrder ?? []).filter(key => current.vertices.some(v => v.id === key))
            const last = order.pop()
            return { geometry: undefined, vertexCaptureOrder: order, vertices: last ? current.vertices.filter(v => v.id !== last) : current.vertices.slice(0, -1) }
          })
        }}><Undo2 size={17} /> Desfazer última captura</button>
        </details>}
      </>}
      {kind === 'lote' && step === 3 && <><LotResult record={record} online={online} compact />{photos}</>}
      {kind === 'infra' && <>
        {squares.length > 0 ? <label>Praça *<select value={record.square?.id ?? ''} onChange={e => {
          save({ square: squares.find(s => s.id === e.target.value) })
        }}><option value="">Selecione</option>
          {squares.map(s => <option key={s.id} value={s.id}>{s.name} · {s.district}, {s.municipality}</option>)}</select></label> :
          <p className="muted">Abra a aba Cadastrar praça para começar.</p>}
        <label>Tipo de infraestrutura *<select value={values.category ?? ''} onChange={e => {
          const value = e.target.value
          save(c => ({ values: { ...c.values, category: value }, extra: {} }))
        }}><option value="">Selecione</option>{categories.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
        <FormFields fields={infraFields} main={['conservation']} values={values} onChange={field} />
        {category && category.fields.length > 0 && <details className="form-detail" key={category.id}><summary>Detalhes de {category.label.toLocaleLowerCase('pt-BR')}</summary>
          <FieldList fields={category.fields} values={extra} onChange={(k, v) => save(current => {
            const extra = { ...current.extra, [k]: v }
            if (v === '') delete extra[k]
            return { extra }
          })} />
          {category.code === 'rampa' && <p className="notice neutral">Registre a condição observada. A avaliação técnica de acessibilidade depende de medições específicas.</p>}
        </details>}
        {captureSection()}{photos}
      </>}
      {kind === 'diagnostico' && <>
        {step === 0 && <>
          <p className="notice neutral">{activeCampaign?.training === false ? activeCampaign.real_authorized ? 'Confirme a entrevista real e registre o consentimento antes da coleta.' : 'Campanha real aguardando liberação institucional.' : 'Entrevista didática. Utilize nomes e informações fictícias.'}</p>
          {allowedReal(activeCampaign) && <label className="check"><input type="checkbox" checked={!record.fictitious}
            onChange={e => { const fictitious = !e.target.checked; save(c => ({ fictitious, values: interviewIdentification(c.values), reading: undefined, geometry: undefined, history: [], photos: [], step: 0 })) }} /> Entrevista real nesta campanha</label>}
          <FieldList fields={interview[0].fields.filter(f => f.key === 'consent')} values={values} onChange={field} />
        </>}
        {consented && <>
          {step === 5 && <p className="notice neutral">Registre as respostas autorrelatadas pela família.</p>}
          <FormFields key={step} fields={interview[step].fields.filter(f => f.key !== 'consent')} main={mainInterviewFields[step]}
            values={values} onChange={field} more="Perguntas complementares" />
          {step === 0 && captureSection()}
          {step === 6 && <><p className="muted">As fotografias são opcionais. Evite imagens que identifiquem pessoas.</p>{photos}</>}
        </>}
      </>}
      {error && <p className="notice bad" role="alert">{error}</p>}
      <div className="wizard-footer actions">
        {stage > 0 && <button className="button" type="button" onClick={() => void nextStep(steps[stage - 1].key)} disabled={savingPhotos}>Voltar</button>}
        {canContinue ? <>
          <button className="button" type="button" disabled={submitting || savingPhotos} onClick={() => void complete()}>Salvar e encerrar</button>
          <button className="button primary" type="button" disabled={submitting || savingPhotos} onClick={() => void complete(true)}>Salvar e coletar próximo</button>
        </> : next ? <button className="button primary" type="button" onClick={() => void nextStep(next.key)}>{kind === 'lote' && step === 1 ? 'Fechar o lote' : 'Continuar'}</button> :
          <button className="button primary" type="button" disabled={submitting || savingPhotos} onClick={() => void complete()}><CircleCheck size={18} /> Concluir coleta</button>}
      </div>
    </section>}
    <button className="button danger" type="button" disabled={savingPhotos} onClick={() => setShowDiscard(true)}>Descartar rascunho</button>
    {showDiscard && <div className="panel stack" role="alertdialog" aria-label="Descartar rascunho">
      <p>{record.revision ? 'Descartar as alterações e restaurar a última versão sincronizada?' : 'Descartar este rascunho e suas fotografias?'}</p><div className="actions">
        <button className="button danger" type="button" onClick={() => void discardDraft(record).then(() => navigate('/coletas')).catch(e => { setError(e.message); setShowDiscard(false) })}>Confirmar descarte</button>
        <button className="button" type="button" onClick={() => setShowDiscard(false)}>Cancelar</button>
      </div></div>}
  </div>
}
