import { useCallback, useEffect, useRef, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { CloudUpload, FlaskConical, House, LogIn, Map as MapIcon, MapPinned, Settings2, ShieldCheck, Signal, SignalZero, Sun, ClipboardList } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { registerSW } from 'virtual:pwa-register'
import type { User } from '@supabase/supabase-js'
import { authKey, supabase } from './data/client'
import { completedPracticeCollections, db, ownerCollections, transferPracticeCollections } from './data/db'
import { loadReference, loadRemote, synchronize } from './data/sync'
import { categories } from './domain/forms'
import { fullName } from './domain/people'
import { demoOwner, initialCollection, tolerances, type Kind } from './domain/types'
import { Home } from './components/Home'
import { CollectionMap, Records } from './components/Records'
import { Access, NewPassword, Settings, SyncView, Teacher } from './components/Settings'
import { WizardRoute, type Workspace } from './components/Wizard'

type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }
type Identity = { id: string; fullName?: string }
const marker = 'geocoleta-local-session'
const recoveryMarker = 'geocoleta-password-recovery'
const tabs = [
  { path: '/', label: 'Início', icon: House }, { path: '/coletas', label: 'Minhas coletas', icon: ClipboardList },
  { path: '/mapa', label: 'Mapa', icon: MapIcon }, { path: '/sincronizacao', label: 'Sincronização', icon: CloudUpload },
  { path: '/configuracoes', label: 'Configurações', icon: Settings2 },
]
const stored = (key: string) => localStorage.getItem(key)
const persist = (key: string, value: string) => localStorage.setItem(key, value)
function cachedIdentity(): Identity | null {
  if (!supabase) return null
  try {
    const confirmed = JSON.parse(stored(marker) || 'null') as Identity | null
    const session = JSON.parse(stored(authKey) || 'null')
    return confirmed && confirmed.id === session?.user?.id
      ? { id: confirmed.id, fullName: fullName(session.user.user_metadata?.full_name) ?? fullName(confirmed.fullName) } : null
  } catch { return null }
}

export default function App() {
  const [account, setAccount] = useState<Identity | null>(() => cachedIdentity())
  const [authReady, setAuthReady] = useState(!supabase || !navigator.onLine)
  const [exchangingCode, setExchangingCode] = useState(() => !!supabase && !!new URLSearchParams(window.location.search).get('code'))
  const [recoveryOwner, setRecoveryOwner] = useState(() => sessionStorage.getItem(recoveryMarker))
  const [localDemo, setLocalDemo] = useState(() => sessionStorage.getItem('geocoleta-demo') === '1')
  const [online, setOnline] = useState(navigator.onLine)
  const [theme, setTheme] = useState(stored('geocoleta-theme') || 'dark')
  const [install, setInstall] = useState<InstallPrompt>()
  const [offlineReady, setOfflineReady] = useState(false)
  const [update, setUpdate] = useState<() => void>()
  const [notice, setNotice] = useState('')
  const navigate = useNavigate()
  const location = useLocation()

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    persist('geocoleta-theme', theme)
  }, [theme])
  useEffect(() => {
    const change = () => setOnline(navigator.onLine)
    const prompt = (e: Event) => { e.preventDefault(); setInstall(e as InstallPrompt) }
    const installed = () => setInstall(undefined)
    window.addEventListener('online', change); window.addEventListener('offline', change)
    window.addEventListener('beforeinstallprompt', prompt); window.addEventListener('appinstalled', installed)
    return () => {
      window.removeEventListener('online', change); window.removeEventListener('offline', change)
      window.removeEventListener('beforeinstallprompt', prompt); window.removeEventListener('appinstalled', installed)
    }
  }, [])
  useEffect(() => {
    if (!import.meta.env.PROD) return
    const updater = registerSW({
      onNeedRefresh: () => setUpdate(() => () => void updater(true)),
      onOfflineReady: () => setOfflineReady(true),
      onRegisterError: () => setNotice('O navegador não conseguiu preparar o aplicativo para abrir offline.'),
    })
  }, [])
  useEffect(() => {
    if (!supabase) return
    const client = supabase
    const accept = (user?: User, permitCached = false) => {
      if (user) {
        const identity = { id: user.id, fullName: fullName(user.user_metadata?.full_name) }
        persist(marker, JSON.stringify(identity)); setAccount(identity)
      } else if (permitCached) setAccount(cachedIdentity())
      else { localStorage.removeItem(marker); setAccount(null) }
      setAuthReady(true)
    }
    let active = true
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (!active) return
      if (event === 'SIGNED_OUT') {
        sessionStorage.removeItem(recoveryMarker)
        setRecoveryOwner(null)
        accept()
      } else {
        if (event === 'PASSWORD_RECOVERY' && session?.user) {
          sessionStorage.setItem(recoveryMarker, session.user.id)
          setRecoveryOwner(session.user.id)
        }
        accept(session?.user, !navigator.onLine)
      }
    })
    const url = new URL(window.location.href)
    const code = url.searchParams.get('code')
    if (code) {
      const invalidLink = () => {
        if (active) setNotice('O link está inválido ou expirou. Abra-o no navegador em que foi solicitado ou peça um novo link.')
      }
      void client.auth.exchangeCodeForSession(code).then(({ error }) => {
        if (error) invalidLink()
      }).catch(invalidLink).finally(() => {
        if (!active) return
        url.searchParams.delete('code')
        url.searchParams.delete('sb_flow_id')
        window.history.replaceState(window.history.state, '', url)
        setExchangingCode(false)
      })
    } else {
      const fragment = new URLSearchParams(url.hash.slice(1))
      if (url.searchParams.has('error_code') || fragment.has('error_code')) {
        setNotice('O link está inválido ou expirou. Volte à tela de entrada para solicitar outro.')
        for (const key of ['error', 'error_code', 'error_description', 'sb_flow_id']) url.searchParams.delete(key)
        if (fragment.has('error_code')) url.hash = ''
        window.history.replaceState(window.history.state, '', url)
      }
      void client.auth.getSession().then(({ data, error }) => {
        if (active) accept(data.session?.user, !navigator.onLine || !!error)
      }).catch(() => { if (active) accept(undefined, true) })
    }
    return () => { active = false; data.subscription.unsubscribe() }
  }, [])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [location.pathname])

  const owner = account?.id ?? (localDemo ? demoOwner : '')
  const recovering = !!account && account.id === recoveryOwner
  const demo = owner === demoOwner
  const leave = async () => {
    if (demo) { sessionStorage.removeItem('geocoleta-demo'); setLocalDemo(false); navigate('/'); return }
    if (!supabase) return
    setNotice('')
    if (navigator.onLine) {
      try { const { error } = await supabase.auth.signOut({ scope: 'local' }); if (error) throw error; navigate('/'); return }
      catch { setNotice('A sessão foi encerrada neste dispositivo.') }
    }
    await supabase.auth.stopAutoRefresh()
    localStorage.removeItem(marker)
    localStorage.removeItem(authKey)
    setAccount(null)
    window.location.replace(new URL(import.meta.env.BASE_URL, window.location.origin).href)
  }
  const beginDemo = () => { sessionStorage.setItem('geocoleta-demo', '1'); setLocalDemo(true); navigate('/') }
  const connect = () => {
    sessionStorage.removeItem('geocoleta-demo')
    setLocalDemo(false)
    navigate('/acesso')
  }
  return <>
    <header className="app-header"><div className="header-inner">
      <NavLink className="brand" to="/" aria-label="GeoColeta, início"><span className="brand-icon"><MapPinned size={23} /></span><span>Geo<span>Coleta</span><small>WEBGIS DE CAMPO</small></span></NavLink>
      <div className="header-actions">
        {demo && <span className="chip demo-chip"><FlaskConical size={15} /> Prática local</span>}
        <span className={'chip connection ' + (online ? 'connected' : '')}>{online ? <Signal size={15} /> : <SignalZero size={15} />}{online ? 'Online' : 'Offline'}</span>
        <button className="button icon theme-toggle" type="button" aria-label="Alternar tema" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}><Sun size={19} /></button>
        {!owner && authReady && <NavLink to="/acesso" className="button login"><LogIn size={16} /> Entrar</NavLink>}
      </div>
    </div></header>
    {notice && <div className="app-message notice warn" role="status">{notice}<button className="button" onClick={() => setNotice('')}>Fechar</button></div>}
    {update && <div className="app-message notice neutral" role="status">Uma atualização está disponível.<button className="button" onClick={update}>Atualizar aplicativo</button></div>}
    {offlineReady && <div className="app-message notice good" role="status">Aplicativo pronto para abrir offline.<button className="button" onClick={() => setOfflineReady(false)}>Fechar</button></div>}
    <main className="app-main">
      {exchangingCode ? <p role="status">Validando link…</p> : recovering ?
        <NewPassword owner={owner} online={online} onSaved={() => {
          sessionStorage.removeItem(recoveryMarker)
          setRecoveryOwner(null)
          setNotice('Senha atualizada.')
          navigate('/', { replace: true })
        }} /> : owner ? <WorkspaceApp key={owner} owner={owner} online={online} localDemo={demo} fullName={account?.fullName}
        theme={theme} setTheme={setTheme} leave={() => void leave()} connect={connect} install={install ? () => { void install.prompt().then(() => install.userChoice).finally(() => setInstall(undefined)) } : undefined} /> :
        <Routes>
          <Route path="/" element={<Home onStart={() => navigate('/acesso')} active={false} online={online} pending={0} demo={false} />} />
          <Route path="/acesso" element={<Access beginDemo={beginDemo} online={online} />} />
          <Route path="*" element={authReady ? <Navigate to="/acesso" replace /> : <p role="status">Carregando sessão…</p>} />
        </Routes>}
    </main>
    <nav className="bottom-nav" aria-label="Navegação principal"><div>
      {tabs.map(({ path, label, icon: Icon }) => <NavLink key={path} title={label} to={path} end={path === '/'}><Icon size={22} /><span>{label}</span></NavLink>)}
    </div></nav>
  </>
}

function WorkspaceApp({ owner, online, localDemo, fullName, theme, setTheme, leave, connect, install }: {
  owner: string; online: boolean; localDemo: boolean; fullName?: string; theme: string; setTheme: (theme: string) => void
  leave: () => void; connect: () => void; install?: () => void
}) {
  const records = useLiveQuery(() => ownerCollections(owner), [owner], [])
  const practice = useLiveQuery(completedPracticeCollections, [], [])
  const reference = useLiveQuery(() => db.references.get(owner), [owner])
  const key = 'geocoleta-preferences-' + owner
  const [prefs, setPrefs] = useState<{ tolerance: number }>(() => {
    try {
      const value = JSON.parse(stored(key) || '{}')
      return { tolerance: tolerances.includes(value.tolerance) ? value.tolerance : 10 }
    } catch { return { tolerance: 10 } }
  })
  const [error, setError] = useState('')
  const [transferNotice, setTransferNotice] = useState('')
  const [transferring, setTransferring] = useState(false)
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const active = useRef(true)
  const onlineRef = useRef(online)
  useEffect(() => { onlineRef.current = online }, [online])
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  useEffect(() => { persist(key, JSON.stringify(prefs)) }, [prefs, key])

  const refresh = useCallback(async () => {
    if (!localDemo && onlineRef.current) await loadReference(owner)
  }, [owner, localDemo])
  const sync = useCallback(async (retry = false) => {
    if (localDemo || !onlineRef.current) return
    await synchronize(owner, () => active.current, retry)
    if (active.current && onlineRef.current) await loadRemote(owner)
  }, [owner, localDemo])
  const count = records.filter(r => r.status === 'pending').length
  const pending = records.filter(r => !['draft', 'synced'].includes(r.status)).length
  useEffect(() => {
    if (localDemo || !online) return
    let current = true
    const failed = () => { if (current) setError('Não foi possível atualizar os dados da nuvem. Seus dados locais continuam disponíveis.') }
    void Promise.all([refresh(), sync(true)]).then(() => { if (current) setError('') }).catch(failed)
    const timer = window.setInterval(() => void Promise.all([refresh(), sync()]).catch(failed), 45_000)
    return () => { current = false; clearInterval(timer) }
  }, [refresh, sync, localDemo, online])
  useEffect(() => {
    if (!count || localDemo || !online) return
    void sync().catch(() => { if (active.current) setError('Não foi possível consultar a fila de sincronização.') })
  }, [count, localDemo, online, sync])

  const workspace: Workspace = { owner, fullName, online, tolerance: prefs.tolerance,
    campaigns: reference?.campaigns ?? [], categories: reference?.categories.length ? reference.categories : categories,
    squares: reference?.squares ?? [], role: reference?.role ?? 'aluno', refresh }
  async function start(kind: Kind) {
    setError('')
    try {
      const draft = initialCollection(owner, kind, workspace.tolerance)
      await db.collections.add(draft)
      navigate('/editar/' + draft.id)
    } catch { setError('Não foi possível criar um rascunho. Verifique o espaço de armazenamento.') }
  }
  async function sendPractice() {
    if (transferring || !online) return
    if (localDemo) { connect(); return }
    setTransferring(true); setError(''); setTransferNotice('')
    try {
      const session = await supabase?.auth.getSession()
      if (!active.current) return
      if (session?.data.session?.user.id !== owner) {
        setError('Entre novamente na sua conta para enviar as coletas locais.')
        return
      }
      const moved = await transferPracticeCollections(owner, practice.map(record => record.id))
      if (!moved || !active.current) return
      setTransferNotice(moved === 1 ? '1 coleta local foi adicionada à fila da sua conta.' : moved + ' coletas locais foram adicionadas à fila da sua conta.')
      navigate('/sincronizacao')
      await sync(true)
    } catch {
      if (active.current) setError('Não foi possível concluir o envio. Confira suas coletas e tente novamente em Sincronização.')
    } finally { setTransferring(false) }
  }
  return <div className="stack">
    {error && <p className="notice warn" role="alert">{error}</p>}
    {localDemo && <div className="demo-banner"><FlaskConical size={17} /> Prática local · coletas neste dispositivo <NavLink to="/configuracoes">Configurações</NavLink></div>}
    {practice.length > 0 && ['/', '/coletas', '/sincronizacao'].includes(pathname) && <section className="panel stack">
      <p>{practice.length === 1 ? 'Há 1 coleta concluída neste aparelho.' : 'Há ' + practice.length + ' coletas concluídas neste aparelho.'} {localDemo
        ? 'Entre ou crie uma conta para enviá-las.' : 'Se essas coletas são suas, envie-as para a sua conta como coletas individuais.'}</p>
      <button className="button primary" type="button" disabled={!online || transferring} onClick={() => void sendPractice()}>
        {localDemo ? 'Entrar para enviar coletas' : transferring ? 'Enviando…' : 'Enviar coletas locais'}
      </button>
    </section>}
    {transferNotice && pathname === '/sincronizacao' && <p className="notice neutral" role="status">{transferNotice}</p>}
    {workspace.role === 'professor' && <NavLink className="teacher-link" to="/professor"><ShieldCheck size={18} /> Área do professor</NavLink>}
    <Routes>
      <Route path="/" element={<div className="stack">
        {!localDemo && !fullName && <p className="notice neutral">Para o professor identificar suas entregas, informe seu nome completo em <NavLink to="/configuracoes">Configurações</NavLink>.</p>}
        <Home onStart={kind => void start(kind)} active online={online} pending={pending} demo={localDemo} />
      </div>} />
      <Route path="/acesso" element={<Navigate to="/" replace />} />
      <Route path="/editar/:id" element={<WizardRoute workspace={workspace} />} />
      <Route path="/coletas" element={<Records records={records} workspace={workspace} />} />
      <Route path="/mapa" element={<MapPage records={records} workspace={workspace} />} />
      <Route path="/sincronizacao" element={<SyncView records={records} workspace={workspace} localDemo={localDemo} onSync={() => sync(true)} />} />
      <Route path="/configuracoes" element={<Settings workspace={workspace} theme={theme} onTheme={setTheme}
        onTolerance={tolerance => setPrefs(p => ({ ...p, tolerance }))} onLogout={leave}
        localDemo={localDemo} install={install} />} />
      <Route path="/professor" element={<Teacher workspace={workspace} />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </div>
}

function MapPage({ records, workspace }: { records: Awaited<ReturnType<typeof ownerCollections>>; workspace: Workspace }) {
  const [search] = useSearchParams()
  const id = search.get('coleta') ?? ''
  return <div className="stack"><div><h1>Mapa de coletas</h1><p className="muted">Explore a distribuição espacial de seus registros.</p></div>
    <CollectionMap key={id} initialId={id} records={records} workspace={workspace} /></div>
}
