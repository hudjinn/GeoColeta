import { useState, type FormEvent } from 'react'
import { Cloud, CloudOff, Download, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { createCampaign, joinCampaign, loadRemote, reloadConflict } from '../data/sync'
import { supabase } from '../data/client'
import { addDemoData } from '../data/demo'
import { discardCollection } from '../data/db'
import { recordName } from '../domain/export'
import { statuses, type Collection, tolerances } from '../domain/types'
import { CollectionMap, ExportControls, issues } from './Records'
import type { Workspace } from './Wizard'

const errorText = (err: unknown) => err && typeof err === 'object' && 'message' in err ? String(err.message) : 'Não foi possível concluir a operação.'
export function Access({ beginDemo, online }: { beginDemo: () => void; online: boolean }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [signup, setSignup] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!supabase) return
    setBusy(true); setMessage('')
    try {
      const result = signup ? await supabase.auth.signUp({
        email, password, options: { emailRedirectTo: new URL(import.meta.env.BASE_URL, window.location.origin).href },
      }) : await supabase.auth.signInWithPassword({ email, password })
      if (result.error) throw result.error
      if (signup && !result.data.session) setMessage('Abra o link de confirmação no seu e-mail e depois entre com a senha.')
    } catch (e) { setMessage(errorText(e)) }
    finally { setBusy(false) }
  }
  return <div className="stack narrow">
    <div><h1>Acesso ao GeoColeta</h1><p className="muted">Entre com a conta do curso para consultar e sincronizar suas coletas.</p></div>
    <form className="panel stack" onSubmit={submit}>
      {!supabase && <p className="notice neutral">O Supabase precisa ser configurado para habilitar contas e sincronização.</p>}
      {!online && <p className="notice warn">A primeira autenticação exige internet.</p>}
      <label>E-mail<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
      <label>Senha<input type="password" autoComplete={signup ? 'new-password' : 'current-password'} minLength={6} required value={password} onChange={e => setPassword(e.target.value)} /></label>
      {message && <p role="status" className="notice neutral">{message}</p>}
      <div className="actions">
        <button className="button primary" disabled={!online || !supabase || busy}>{signup ? 'Criar conta de aluno' : 'Entrar'}</button>
        <button className="button" type="button" onClick={() => { setSignup(!signup); setMessage('') }}>{signup ? 'Já tenho conta' : 'Criar conta'}</button>
      </div>
    </form>
    <div className="panel stack"><h2>Praticar sem conta</h2><p className="muted">Use os três formulários com coordenadas fictícias. As coletas de demonstração ficam neste dispositivo.</p>
      <button className="button" onClick={beginDemo}>Entrar na demonstração</button>
    </div>
  </div>
}

export function Settings({ workspace, theme, onTheme, onTolerance, onDemo, onLogout, localDemo, identity, install }: {
  workspace: Workspace; theme: string; onTheme: (v: string) => void; onTolerance: (v: number) => void
  onDemo: (value: boolean) => void; onLogout: () => void; localDemo: boolean; identity: string; install?: () => void
}) {
  const [invite, setInvite] = useState('')
  const [message, setMessage] = useState('')
  return <div className="stack narrow"><div><h1>Configurações</h1><p className="muted">Preferências, acesso e instalação em campo.</p></div>
    <section className="panel stack">
      <h2>Preferências</h2>
      <div className="field-grid">
        <label>Tema<select value={theme} onChange={e => onTheme(e.target.value)}><option value="dark">Escuro</option><option value="light">Claro</option><option value="system">Automático</option></select></label>
        <label>Tolerância padrão<select value={workspace.tolerance} onChange={e => onTolerance(Number(e.target.value))}>{tolerances.map(t => <option key={t} value={t}>{t} m</option>)}</select></label>
      </div>
      <p className="muted">A tolerância segue o objetivo didático da atividade. Uma campanha define seu próprio valor.</p>
      <label className="check"><input type="checkbox" checked={workspace.demo} disabled={localDemo} onChange={e => onDemo(e.target.checked)} /> Disponibilizar coordenadas fictícias</label>
      {localDemo && <button className="button" onClick={() => void addDemoData(workspace.tolerance).then(() => setMessage('Três coletas fictícias disponíveis em Minhas coletas.')).catch(e => setMessage(errorText(e)))}>Carregar exemplos fictícios</button>}
    </section>
    {!localDemo && <form className="panel stack" onSubmit={async e => {
      e.preventDefault(); setMessage('')
      try { await joinCampaign(invite.trim()); await workspace.refresh(); setInvite(''); setMessage('Campanha adicionada.') }
      catch (e) { setMessage(errorText(e)) }
    }}><h2>Campanhas</h2><p className="muted">Insira o código compartilhado pelo professor para participar de uma campanha de treinamento.</p>
      <label>Código da campanha<input value={invite} onChange={e => setInvite(e.target.value)} required /></label>
      <button className="button" disabled={!workspace.online}>Participar</button>
      {workspace.campaigns.map(c => <small key={c.id}>{c.name} · {c.training ? 'Treinamento' : 'Real'} · {c.tolerance} m</small>)}
      {workspace.role === 'professor' && <Link className="button" to="/professor">Área do professor</Link>}
    </form>}
    {message && <p className="notice neutral" role="status">{message}</p>}
    <section className="panel stack"><h2>Instalar no celular</h2>
      {install && <button className="button primary" onClick={install}><Download size={17} /> Instalar GeoColeta</button>}
      <p>Android: no menu do Chrome, toque em Instalar app ou Adicionar à tela inicial.</p>
      <p>iPhone: no Safari, toque em Compartilhar e depois em Adicionar à Tela de Início.</p>
    </section>
    <section className="panel stack"><h2>Conta neste dispositivo</h2><p>{identity}</p>
      <p className="muted">Cada conta acessa seus próprios rascunhos no aplicativo. Em aparelhos compartilhados, o armazenamento local exige controles adicionais para entrevistas reais.</p>
      <button className="button danger" onClick={onLogout}>{localDemo ? 'Sair da demonstração' : 'Sair da conta'}</button>
    </section>
  </div>
}

export function SyncView({ records, workspace, localDemo, onSync }: { records: Collection[]; workspace: Workspace; localDemo: boolean; onSync: () => Promise<void> }) {
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [resolve, setResolve] = useState('')
  const items = records.filter(r => !['draft', 'synced'].includes(r.status))
  return <div className="stack"><div className="page-heading"><div><h1>Sincronização</h1><p className="muted">Acompanhe o envio das coletas e das fotografias.</p></div>
    <button className="button primary" disabled={!workspace.online || busy || localDemo} onClick={async () => {
      setBusy(true); setMessage('')
      try { await onSync() } catch (e) { setMessage(errorText(e)) } finally { setBusy(false) }
    }}><RefreshCw size={17} /> {busy ? 'Sincronizando…' : 'Sincronizar agora'}</button></div>
    <div className="panel section-heading"><span className="actions">{workspace.online ? <Cloud size={20} /> : <CloudOff size={20} />}{workspace.online ? 'Conectado' : 'Offline'}</span><strong>{items.length} na fila</strong></div>
    {localDemo && <p className="notice neutral">Demonstração local. As coletas desta sessão podem ser consultadas e exportadas neste dispositivo.</p>}
    {message && <p className="notice bad" role="alert">{message}</p>}
    {items.length ? items.map(r => <article className="panel stack" key={r.id}>
      <div className="section-heading"><strong>{r.deleted ? 'Exclusão · ' : ''}{recordName(r)}</strong><span className={'chip status-' + r.status}>{statuses[r.status]}</span></div>
      {r.error && <p className="muted">{r.error}</p>}
      {r.status === 'conflict' && <>
        <div className="actions">
          <button className="button" disabled={!workspace.online} onClick={() => setResolve(r.id + ':remote')}>Carregar versão remota</button>
          {!r.deleted && <button className="button" onClick={() => setResolve(r.id + ':local')}>Manter cópia como novo rascunho</button>}
        </div>
        {resolve.startsWith(r.id + ':') && <div className="notice warn stack" role="alertdialog" aria-label="Resolver conflito">
          <p>{resolve.endsWith(':remote') ? 'Substituir a versão local pela versão remota?' : 'Criar um rascunho independente com a versão local e recuperar o original remoto?'}</p>
          <div className="actions"><button className="button" disabled={!workspace.online} onClick={async () => {
            try { await reloadConflict(r, resolve.endsWith(':local')); setResolve(''); setMessage('') }
            catch (e) { setMessage(errorText(e)) }
          }}>Confirmar</button><button className="button" onClick={() => setResolve('')}>Cancelar</button></div>
        </div>}
      </>}
      {r.status === 'error' && !r.deleted && <details><summary>Opções de recuperação</summary>
        <Link to="/coletas">Consultar detalhes da coleta</Link>
        <button className="button danger" onClick={() => setResolve(r.id + ':discard')}>Excluir coleta</button>
        {resolve === r.id + ':discard' && <button className="button danger" onClick={() => void discardCollection(r).then(() => setResolve('')).catch(e => setMessage(errorText(e)))}>Confirmar exclusão</button>}
      </details>}
    </article>) : <div className="panel empty"><h2>Fila vazia</h2><p className="muted">As coletas concluídas aparecerão aqui até o envio.</p></div>}
  </div>
}

export function Teacher({ workspace }: { workspace: Workspace }) {
  const [name, setName] = useState('')
  const [limit, setLimit] = useState(workspace.tolerance)
  const [training, setTraining] = useState(true)
  const [selected, setSelected] = useState('')
  const [result, setResult] = useState<{ id: string; records: Collection[] }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const owned = workspace.campaigns.filter(c => c.owner_id === workspace.owner)
  async function fetchCampaign(id: string) {
    setSelected(id); setError(''); setResult(undefined)
    if (!id) return
    setBusy(true)
    try { setResult({ id, records: await loadRemote(workspace.owner, id) }) }
    catch (e) { setError(errorText(e)) }
    finally { setBusy(false) }
  }
  if (workspace.role !== 'professor') return <p className="notice bad" role="alert">Esta área exige perfil de professor.</p>
  const records = result?.id === selected && workspace.online ? result.records : []
  const flags = records.flatMap(record => { const found = issues(record); return found.length ? [{ name: recordName(record), issues: found }] : [] })
  return <div className="stack">
    <div><h1>Área do professor</h1><p className="muted">Gerencie campanhas e acompanhe a qualidade das entregas.</p></div>
    <form className="panel stack" onSubmit={async e => {
      e.preventDefault(); setError(''); setBusy(true)
      try { const id = await createCampaign(name, limit, training); await workspace.refresh(); setName(''); await fetchCampaign(id) }
      catch (e) { setError(errorText(e)) } finally { setBusy(false) }
    }}><h2>Criar campanha</h2><div className="field-grid">
      <label>Nome<input value={name} onChange={e => setName(e.target.value)} maxLength={160} required /></label>
      <label>Tolerância<select value={limit} onChange={e => setLimit(Number(e.target.value))}>{tolerances.map(t => <option key={t} value={t}>{t} m</option>)}</select></label>
      <label>Finalidade<select value={training ? 'training' : 'real'} onChange={e => setTraining(e.target.value === 'training')}><option value="training">Treinamento</option><option value="real">Real · requer liberação institucional</option></select></label>
    </div><button className="button primary" disabled={!workspace.online || busy}>Criar campanha</button></form>
    <section className="panel stack">
      <div className="section-heading"><h2>Entregas da turma</h2>{selected && <button type="button" className="button" disabled={!workspace.online || busy} onClick={() => void fetchCampaign(selected)}><RefreshCw size={17} /> Atualizar</button>}</div>
      <label>Campanha<select value={selected} disabled={!workspace.online || busy} onChange={e => void fetchCampaign(e.target.value)}>
        <option value="">Selecione uma campanha</option>{owned.map(c => <option key={c.id} value={c.id}>{c.name} · {c.training ? 'Treinamento' : 'Real'}</option>)}
      </select></label>
      {selected && owned.find(c => c.id === selected)?.training && <label>Código para os alunos<input value={selected} readOnly onFocus={e => e.target.select()} /></label>}
      {!workspace.online && <p className="notice warn">Conecte-se para consultar as entregas autorizadas.</p>}
      {busy && <p role="status">Consultando campanha…</p>}
      {error && <p className="notice bad" role="alert">{error}</p>}
      {result?.id === selected && workspace.online && <div className="stack">
        <dl className="stats"><div><dt>Registros recebidos</dt><dd>{records.length}</dd></div>
          <div><dt>Envios incompletos</dt><dd>{records.filter(r => r.status !== 'synced').length}</dd></div>
          <div><dt>Registros com alertas</dt><dd>{flags.length}</dd></div></dl>
        {flags.length > 0 && <ul className="plain">{flags.map((f, i) => <li key={i}>{f.name} · {f.issues.join(' · ')}</li>)}</ul>}
      </div>}
    </section>
    {result?.id === selected && workspace.online && <>
      <ExportControls records={records.filter(r => r.status === 'synced')} workspace={workspace} />
      <CollectionMap key={selected} records={records} workspace={workspace} teacher />
    </>}
  </div>
}
