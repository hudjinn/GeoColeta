import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Cloud, CloudOff, Copy, Download, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { getSignupCode, joinCampaign, loadRemote, reloadConflict } from '../data/sync'
import { supabase } from '../data/client'
import { discardCollection } from '../data/db'
import { recordName } from '../domain/export'
import { collectorName, fullName } from '../domain/people'
import { statuses, type Collection, tolerances } from '../domain/types'
import { CollectionMap, Details, ExportControls, issues } from './Records'
import { CampaignManager } from './CampaignManager'
import { StudentRecovery } from './StudentRecovery'
import type { Workspace } from './Wizard'

const errorText = (err: unknown) => err && typeof err === 'object' && 'message' in err ? String(err.message) : 'Não foi possível concluir a operação.'
export function Access({ beginDemo, online }: { beginDemo: () => void; online: boolean }) {
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [signupCode, setSignupCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [signup, setSignup] = useState(false)
  const [reset, setReset] = useState(false)
  const [useCode, setUseCode] = useState(false)
  const [recoveryCode, setRecoveryCode] = useState('')
  const [registration, setRegistration] = useState<'checking' | 'code' | 'email'>('checking')
  useEffect(() => {
    if (!signup || !supabase || !online) return
    let active = true
    void supabase.rpc('gc_signup_code_enabled').then(({ error }) => {
      if (active) setRegistration(error?.code === 'PGRST202' ? 'email' : 'code')
    })
    return () => { active = false }
  }, [signup, online])
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!supabase || !online || busy || (signup && (registration === 'checking' || registration === 'code' && !signupCode.trim()))) return
    const completeName = fullName(name)
    if (signup && !completeName) { setMessage('Informe seu nome completo.'); return }
    setBusy(true); setMessage('')
    try {
      if (reset) {
        if (useCode) {
          const { data, error } = await supabase.auth.verifyOtp({ email: email.trim(), token: recoveryCode.trim(), type: 'recovery' })
          if (error || !data.session) setMessage('Código inválido ou expirado. Confira o e-mail ou solicite outro ao professor.')
          return
        }
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: new URL(import.meta.env.BASE_URL, window.location.origin).href,
        })
        if (error && (!error.status || error.status >= 500)) {
          setMessage('Não foi possível solicitar o link agora. Tente novamente ou fale com o professor.')
        } else {
          setMessage('Se o endereço estiver cadastrado, você receberá um link. Confira também o spam e abra o link neste mesmo navegador.')
        }
        return
      }
      const result = signup ? await supabase.auth.signUp({
        email, password, options: {
          data: { full_name: completeName, ...(registration === 'code' ? { geocoleta_signup_code: signupCode.trim() } : {}) },
          emailRedirectTo: new URL(import.meta.env.BASE_URL, window.location.origin).href,
        },
      }) : await supabase.auth.signInWithPassword({ email, password })
      if (result.error) throw result.error
      if (signup) {
        setSignupCode('')
        if (!result.data.session) setMessage(registration === 'email'
          ? 'Abra o link de confirmação enviado ao seu e-mail e depois entre com a senha.'
          : 'A conta ainda está pendente. Consulte o professor sobre a liberação do cadastro.')
      }
    } catch (e) { setMessage(reset ? 'Não foi possível solicitar o link agora. Tente novamente ou fale com o professor.' : errorText(e)) }
    finally { setBusy(false) }
  }
  return <div className="stack narrow">
    <div><h1>{reset ? 'Recuperar senha' : 'Acesso ao GeoColeta'}</h1><p className="muted">{reset
      ? 'Informe o e-mail que você usou no cadastro.' : 'Entre com a conta do curso para consultar e sincronizar suas coletas.'}</p></div>
    <form className="panel stack" onSubmit={submit}>
      {!supabase && <p className="notice neutral">O Supabase precisa ser configurado para habilitar contas e sincronização.</p>}
      {!online && <p className="notice warn">A primeira autenticação exige internet.</p>}
      {signup && <label>Nome completo<input autoComplete="name" maxLength={120} required value={name} onChange={e => setName(e.target.value)} /></label>}
      <label>E-mail<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
      {reset && useCode && <label>Código de recuperação<input value={recoveryCode} onChange={e => setRecoveryCode(e.target.value)}
        inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" maxLength={10} required /></label>}
      {!reset && <label>Senha<input type="password" autoComplete={signup ? 'new-password' : 'current-password'} minLength={6} required value={password} onChange={e => setPassword(e.target.value)} /></label>}
      {signup && registration === 'code' && <label>Código do professor<input autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={64}
        required value={signupCode} onChange={e => setSignupCode(e.target.value)} /></label>}
      {message && <p role="status" className="notice neutral">{message}</p>}
      <div className="actions">
        <button className="button primary" disabled={!online || !supabase || busy || signup &&
          (registration === 'checking' || registration === 'code' && !signupCode.trim())}>{reset
            ? useCode ? 'Validar código' : 'Enviar link de recuperação' : signup ? 'Criar conta de aluno' : 'Entrar'}</button>
        {reset && <button className="button" type="button" disabled={busy} onClick={() => {
          setUseCode(!useCode); setRecoveryCode(''); setMessage('')
        }}>{useCode ? 'Receber link por e-mail' : 'Tenho um código do professor'}</button>}
        {reset ? <button className="button" type="button" disabled={busy} onClick={() => {
          setReset(false); setUseCode(false); setRecoveryCode(''); setMessage('')
        }}>Voltar para entrar</button>
          : <button className="button" type="button" disabled={busy} onClick={() => {
          setSignup(!signup); setRegistration('checking'); setSignupCode(''); setMessage('')
        }}>{signup ? 'Já tenho conta' : 'Criar conta'}</button>}
        {!reset && !signup && <button className="button" type="button" disabled={busy}
          onClick={() => { setReset(true); setPassword(''); setMessage('') }}>Esqueci a senha</button>}
      </div>
    </form>
    <div className="panel stack"><h2>Praticar sem conta</h2><p className="muted">Use a localização do aparelho. As coletas ficam neste dispositivo.</p>
      <button className="button" onClick={beginDemo}>Praticar neste dispositivo</button>
    </div>
  </div>
}

export function NewPassword({ owner, online, onSaved }: { owner: string; online: boolean; onSaved: () => void }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !online || busy) return
    const fields = new FormData(event.currentTarget)
    const password = String(fields.get('password') ?? '')
    if (password !== fields.get('confirmation')) { setMessage('As senhas precisam ser iguais.'); return }
    setBusy(true); setMessage('')
    try {
      const { data } = await supabase.auth.getSession()
      if (data.session?.user.id !== owner) throw new Error('A sessão de recuperação expirou. Solicite outro link.')
      const { error } = await supabase.auth.updateUser({ password })
      if (error?.code === 'same_password') throw new Error('Escolha uma senha diferente da anterior.')
      if (error?.code === 'weak_password') throw new Error('Escolha uma senha mais forte.')
      if (error) throw new Error('Não foi possível salvar a senha. Tente novamente ou solicite outro link.')
      onSaved()
    } catch (error) { setMessage(errorText(error)) }
    finally { setBusy(false) }
  }
  return <div className="stack narrow">
    <h1>Definir nova senha</h1>
    <form className="panel stack" onSubmit={save}>
      <label>Nova senha<input name="password" type="password" minLength={6} autoComplete="new-password" required /></label>
      <label>Confirme a nova senha<input name="confirmation" type="password" minLength={6} autoComplete="new-password" required /></label>
      {!online && <p className="notice warn">Conecte-se à internet para salvar a senha.</p>}
      {message && <p className="notice bad" role="alert">{message}</p>}
      <button className="button primary" disabled={!online || busy}>Salvar nova senha</button>
    </form>
  </div>
}

export function Settings({ workspace, theme, onTheme, onTolerance, onLogout, localDemo, install }: {
  workspace: Workspace; theme: string; onTheme: (v: string) => void; onTolerance: (v: number) => void
  onLogout: () => void; localDemo: boolean; install?: () => void
}) {
  const [invite, setInvite] = useState('')
  const [message, setMessage] = useState('')
  const [profileMessage, setProfileMessage] = useState('')
  const [savingProfile, setSavingProfile] = useState(false)
  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!workspace.online || savingProfile || !supabase) return
    const name = fullName(new FormData(event.currentTarget).get('full_name'))
    if (!name) { setProfileMessage('Informe seu nome completo.'); return }
    setSavingProfile(true); setProfileMessage('')
    try {
      const { error } = await supabase.auth.updateUser({ data: { full_name: name } })
      if (error) throw error
      setProfileMessage('Nome salvo.')
    } catch (e) { setProfileMessage(errorText(e)) }
    finally { setSavingProfile(false) }
  }
  return <div className="stack narrow"><div><h1>Configurações</h1><p className="muted">Preferências, acesso e instalação em campo.</p></div>
    <section className="panel stack">
      <h2>Preferências</h2>
      <div className="field-grid">
        <label>Tema<select value={theme} onChange={e => onTheme(e.target.value)}><option value="dark">Escuro</option><option value="light">Claro</option><option value="system">Automático</option></select></label>
        <label>Tolerância padrão<select value={workspace.tolerance} onChange={e => onTolerance(Number(e.target.value))}>{tolerances.map(t => <option key={t} value={t}>{t} m</option>)}</select></label>
      </div>
      <p className="muted">A tolerância segue o objetivo didático da atividade. Uma campanha define seu próprio valor.</p>
    </section>
    {!localDemo && <form className="panel stack" onSubmit={async e => {
      e.preventDefault(); setMessage('')
      try { await joinCampaign(invite.trim()); await workspace.refresh(); setInvite(''); setMessage('Campanha adicionada.') }
      catch (e) { setMessage(errorText(e)) }
    }}><h2>Campanhas</h2><p className="muted">Insira o código compartilhado pelo professor para participar de uma campanha de treinamento.</p>
      <label>Código da campanha<input value={invite} onChange={e => setInvite(e.target.value)} required /></label>
      <button className="button" disabled={!workspace.online}>Participar</button>
      {workspace.campaigns.map(c => <small key={c.id}>{c.name} · {c.training ? 'Treinamento' : 'Real'} · {c.tolerance} m{c.archived_at ? ' · Arquivada' : ''}</small>)}
      {workspace.role === 'professor' && <Link className="button" to="/professor">Área do professor</Link>}
    </form>}
    {message && <p className="notice neutral" role="status">{message}</p>}
    <section className="panel stack"><h2>Instalar no celular</h2>
      {install && <button className="button primary" onClick={install}><Download size={17} /> Instalar GeoColeta</button>}
      <p>Android: no menu do Chrome, toque em Instalar app ou Adicionar à tela inicial.</p>
      <p>iPhone: no Safari, toque em Compartilhar e depois em Adicionar à Tela de Início.</p>
    </section>
    <section className="panel stack"><h2>Conta neste dispositivo</h2>
      {localDemo ? <p>Prática sem conta</p> : <form className="stack" onSubmit={saveProfile}>
        <label>Nome completo<input key={workspace.fullName} name="full_name" autoComplete="name" maxLength={120} required defaultValue={workspace.fullName} /></label>
        <button className="button" disabled={!workspace.online || savingProfile}>Salvar nome</button>
        {profileMessage && <p role="status">{profileMessage}</p>}
      </form>}
      <p className="muted">Cada conta acessa seus próprios rascunhos no aplicativo. Em aparelhos compartilhados, o armazenamento local exige controles adicionais para entrevistas reais.</p>
      <button className="button danger" onClick={onLogout}>{localDemo ? 'Sair da prática local' : 'Sair da conta'}</button>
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
    {localDemo && <p className="notice neutral">Prática local. Você pode consultar e exportar as coletas neste dispositivo.</p>}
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

function SignupCode({ online }: { online: boolean }) {
  const [invitation, setInvitation] = useState<Awaited<ReturnType<typeof getSignupCode>>>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const expiration = invitation ? Date.parse(invitation.expires_at) : 0
  const code = invitation?.code.match(/.{6}/g)?.join('-')
  useEffect(() => {
    if (!expiration) return
    const timer = window.setTimeout(() => {
      setInvitation(undefined)
      setNotice('O código expirou. Gere outro para os próximos cadastros.')
    }, Math.max(expiration - Date.now(), 0))
    return () => clearTimeout(timer)
  }, [expiration])
  async function getCode() {
    setBusy(true); setError(''); setNotice('')
    try { setInvitation(await getSignupCode()) }
    catch (cause) {
      setError(cause && typeof cause === 'object' && 'code' in cause && cause.code === 'PGRST202'
        ? 'Aplique a migration de cadastro no Supabase para gerar o código.' : errorText(cause))
    } finally { setBusy(false) }
  }
  async function copy() {
    if (!code || expiration <= Date.now()) return
    try { await navigator.clipboard.writeText(code); setNotice('Código copiado.') }
    catch { field.current?.focus(); field.current?.select(); setNotice('O código foi selecionado para você copiar.') }
  }
  return <section className="panel stack" aria-labelledby="signup-code-heading">
    <h2 id="signup-code-heading">Cadastro dos alunos</h2>
    <p className="muted">Compartilhe este código com a turma para criar contas. Ele vale por 24 horas.</p>
    {code ? <>
      <label>Código de cadastro<input ref={field} value={code} readOnly onFocus={e => e.currentTarget.select()} /></label>
      <small>Válido até {new Date(expiration).toLocaleString('pt-BR')}</small>
      <button className="button" type="button" onClick={() => void copy()}><Copy size={17} /> Copiar código</button>
    </> : <button className="button" type="button" disabled={!online || busy} onClick={() => void getCode()}>
      {busy ? 'Consultando código…' : 'Gerar código de cadastro'}
    </button>}
    {notice && <p role="status" className="notice neutral">{notice}</p>}
    {error && <p role="alert" className="notice bad">{error}</p>}
  </section>
}

export function Teacher({ workspace }: { workspace: Workspace }) {
  const [selected, setSelected] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [opened, setOpened] = useState('')
  const [result, setResult] = useState<{ id: string; attempt: number; records: Collection[]; error?: string }>()
  const owned = workspace.campaigns.filter(c => c.owner_id === workspace.owner)
  const campaign = selected ? owned.find(c => c.id === selected) : owned.find(c => !c.archived_at) ?? owned[0]
  const id = campaign?.id
  const { owner, online, role } = workspace
  useEffect(() => {
    if (!id || !online || role !== 'professor') return
    let current = true
    void loadRemote(owner, id).then(records => {
      if (current) setResult({ id, attempt, records })
    }).catch(e => {
      if (current) setResult({ id, attempt, records: [], error: errorText(e) })
    })
    return () => { current = false }
  }, [owner, id, online, role, attempt])
  if (workspace.role !== 'professor') return <p className="notice bad" role="alert">Esta área exige perfil de professor.</p>
  const response = id && online && result?.id === id && result.attempt === attempt ? result : undefined
  const busy = !!id && online && !response
  const records = response?.records ?? []
  const flags = records.flatMap(record => { const found = issues(record); return found.length ? [{ name: recordName(record), issues: found }] : [] })
  const openedRecord = records.find(record => record.id === opened)
  return <div className="stack">
    <div><h1>Área do professor</h1><p className="muted">Gerencie campanhas e acompanhe a qualidade das entregas.</p></div>
    <SignupCode online={workspace.online} />
    <CampaignManager workspace={workspace} campaigns={owned} selected={id ?? ''} onSelect={setSelected} />
    {campaign && !campaign.archived_at && <StudentRecovery key={campaign.id} campaignId={campaign.id} online={online} />}
    <section className="panel stack">
      <div className="section-heading"><h2>Entregas da turma</h2>{campaign && <button type="button" className="button" disabled={!online || busy} onClick={() => setAttempt(n => n + 1)}><RefreshCw size={17} /> Atualizar</button>}</div>
      {campaign ? <h3>{campaign.name}</h3> : <p className="muted">Selecione uma campanha para consultar as entregas.</p>}
      {campaign?.training && !campaign.archived_at && <label>Código para os alunos<input value={campaign.id} readOnly onFocus={e => e.target.select()} /></label>}
      {!workspace.online && <p className="notice warn">Conecte-se para consultar as entregas autorizadas.</p>}
      {busy && <p role="status">Consultando campanha…</p>}
      {response?.error && <p className="notice bad" role="alert">{response.error}</p>}
      {response && !response.error && <div className="stack">
        <dl className="stats"><div><dt>Registros recebidos</dt><dd>{records.length}</dd></div>
          <div><dt>Envios incompletos</dt><dd>{records.filter(r => r.status !== 'synced').length}</dd></div>
          <div><dt>Registros com alertas</dt><dd>{flags.length}</dd></div></dl>
        {flags.length > 0 && <ul className="plain">{flags.map((f, i) => <li key={i}>{f.name} · {f.issues.join(' · ')}</li>)}</ul>}
        {records.length ? <div className="record-list">{records.map(record => <button key={record.id} type="button"
          className="record-row" aria-pressed={opened === record.id} onClick={() => setOpened(opened === record.id ? '' : record.id)}>
          <span><strong>{recordName(record)}</strong><small>{collectorName(record) ?? record.owner}</small></span>
          <span className={'chip status-' + record.status}>{record.status === 'synced' ? 'Recebido' : 'Envio incompleto'}</span>
        </button>)}</div> : <p className="muted">Nenhuma coleta chegou a esta campanha. Se o aluno salvou como coleta individual, ele pode enviá-la à campanha em Minhas coletas.</p>}
      </div>}
    </section>
    {openedRecord && <Details key={openedRecord.id} record={openedRecord} workspace={workspace} />}
    {records.length > 0 && <>
      <ExportControls records={records.filter(r => r.status === 'synced')} workspace={workspace} />
      <CollectionMap key={id} records={records} workspace={workspace} teacher />
    </>}
  </div>
}
