import { Building2, Compass, Crosshair, LandPlot, MapPin, NotebookPen, Radio, Waypoints } from 'lucide-react'
import { Link } from 'react-router-dom'
import { modules, type Kind } from '../domain/types'

const icons = { lote: LandPlot, infra: Building2, diagnostico: NotebookPen }
const tags = { lote: 'Polígono', infra: 'Pontos', diagnostico: '7 etapas' }
export function Home({ onStart, active, online, pending, demo }: { onStart: (kind: Kind) => void; active: boolean; online: boolean; pending: number; demo: boolean }) {
  return <div className="home stack">
    <section className="hero">
      <div className="hero-copy">
        <span className="eyebrow"><Crosshair size={15} /> GeoColeta em campo</span>
        <h1>Do campo<br />ao <em>mapa.</em></h1>
        <p>Capture coordenadas, registre observações e transforme sua coleta de campo em dados espaciais.</p>
        <button className="button primary hero-button" type="button" onClick={() => document.getElementById('modulos')?.scrollIntoView({ behavior: 'smooth' })}><Compass size={19} /> Iniciar coleta</button>
      </div>
      <div className="hero-map" aria-hidden="true">
        <div className="map-axis x" /><div className="map-axis y" />
        <div className="plot"><div className="plot-halo" /><div className="plot-point"><MapPin size={26} /></div></div>
        <span className="map-north">N</span>
        <span className="map-coordinate">3°43′55″ S<br />38°31′36″ O</span>
        <span className="map-caption">Mapa ilustrativo · Fortaleza, CE</span>
      </div>
    </section>
    <section id="modulos" className="stack modules">
      <div className="page-heading"><div><h2>Módulos de coleta</h2><p className="muted">Escolha a atividade que você vai realizar.</p></div></div>
      <div className="modules-grid">{(Object.keys(modules) as Kind[]).map(kind => {
        const Icon = icons[kind]
        return <button key={kind} onClick={() => onStart(kind)} className={'module-card ' + kind} type="button">
          <span className="card-top"><span className="module-icon"><Icon size={23} /></span></span>
          <strong>{modules[kind].title}</strong>
          <span className="module-description">{modules[kind].description}</span>
          <span className="module-tag">{tags[kind]}</span>
        </button>
      })}</div>
    </section>
    <Link className="field-status" to={active ? '/sincronizacao' : '/acesso'}>
      <div className="status-icon"><Radio size={20} /></div>
      <div><strong>{demo ? 'Demonstração local' : online ? 'Pronto para o campo' : 'Modo offline'}</strong>
        <p>{demo ? 'Coordenadas fictícias disponíveis para praticar.' : active ? 'Rascunhos e fotografias são salvos neste dispositivo.' : 'Entre com sua conta ou explore com dados fictícios.'}</p></div>
      <span className="chip"><Waypoints size={15} /> {pending} pendente{pending === 1 ? '' : 's'}</span>
    </Link>
  </div>
}
