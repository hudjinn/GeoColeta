import { useEffect, useRef, useState } from 'react'
import { Crosshair, LocateFixed, RefreshCw } from 'lucide-react'
import { experimentalMean, formatAngle, meters, readingFromPosition, sirgas, utm, validXY, xy } from '../domain/spatial'
import type { Reading } from '../domain/types'
import { FieldMap } from './FieldMap'

const options: PositionOptions = { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
const methods = { gps: 'Geolocalização do dispositivo', demo: 'Simulação fictícia', manual: 'Inserção manual', mean: 'Média experimental' }
const states = { 1: 'Permissão de localização negada. Autorize o acesso nas configurações do navegador.', 2: 'O dispositivo não conseguiu obter a localização.', 3: 'Tempo de espera excedido. Tente novamente.' }
const dateTime = (time: string) => new Date(time).toLocaleString('pt-BR')
const metric = (value: number | null) => value === null ? 'Indisponível' : value.toFixed(1) + ' m'

export function CoordinateDetails({ reading }: { reading: Reading }) {
  const [format, setFormat] = useState<'DD' | 'GMS' | 'GMD' | 'UTM'>('DD')
  const [src, setSrc] = useState('EPSG:4674')
  const [x, y] = src === 'EPSG:4674' ? sirgas(xy(reading)) : xy(reading)
  const grid = utm(xy(reading))
  return <div className="stack coordinate-details">
    <div className="field-grid">
      <label>Formato<select value={format} onChange={e => setFormat(e.target.value as typeof format)}>
        <option>DD</option><option>GMS</option><option>GMD</option><option>UTM</option>
      </select></label>
      {format !== 'UTM' && <label>SRC exibido<select value={src} onChange={e => setSrc(e.target.value)}>
        <option value="EPSG:4674">SIRGAS 2000 · EPSG:4674</option><option value="EPSG:4326">WGS 84 · EPSG:4326</option>
      </select></label>}
    </div>
    <dl className="stats">
      {format === 'UTM' ? grid ? <><div><dt>Este (E)</dt><dd>{grid[0].toFixed(3)} m</dd></div><div><dt>Norte (N)</dt><dd>{grid[1].toFixed(3)} m</dd></div></>
        : <div><dt>UTM 24S</dt><dd>Fora da zona</dd></div>
        : <><div><dt>Latitude</dt><dd>{formatAngle(y, true, format)}</dd></div><div><dt>Longitude</dt><dd>{formatAngle(x, false, format)}</dd></div></>}
      <div><dt>Altitude</dt><dd>{metric(reading.altitude)}</dd></div>
      <div><dt>Incerteza horizontal</dt><dd>{metric(reading.accuracy)}</dd></div>
      <div><dt>Incerteza vertical</dt><dd>{metric(reading.altitudeAccuracy)}</dd></div>
      <div><dt>Horário</dt><dd>{dateTime(reading.time)}</dd></div>
    </dl>
    <small>{methods[reading.method]} · Origem WGS 84 ({reading.source}) · Entrega SIRGAS 2000 (EPSG:4674 / UTM 24S EPSG:31984).</small>
    <small>DD, GMS e GMD escrevem a mesma coordenada geográfica. UTM é uma representação projetada. As incertezas informadas pelo dispositivo são estimativas.</small>
    {reading.notes && <small>Condições registradas: {reading.notes}</small>}
    {reading.samples && <small>{reading.samples.length} leituras · Dispersão máxima em relação à média: {Math.max(...reading.samples.map(p => meters(xy(p), xy(reading)))).toFixed(1)} m. A média não garante maior acurácia nem elimina erros sistemáticos.</small>}
  </div>
}

type Props = { tolerance: number; online: boolean; history: Reading[]; saved?: Reading; label: string; instruction: string
  onRecord: (reading: Reading) => void; onDiscard: (reading: Reading) => void; manual?: boolean }
export function Capture({ tolerance, online, history, saved, label, instruction, onRecord, onDiscard, manual }: Props) {
  const [reading, setReading] = useState<Reading>()
  const [samples, setSamples] = useState<Reading[]>([])
  const [experimental, setExperimental] = useState(false)
  const [error, setError] = useState('')
  const [started, setStarted] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [notes, setNotes] = useState('')
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  const [waiting, setWaiting] = useState(false)
  const watch = useRef<number | undefined>(undefined)
  const attempts = useRef(0)
  const active = useRef(true)
  const stop = () => {
    if (watch.current !== undefined) navigator.geolocation.clearWatch(watch.current)
    watch.current = undefined
    attempts.current++
  }
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      if (watch.current !== undefined) navigator.geolocation.clearWatch(watch.current)
      watch.current = undefined
    }
  }, [])
  useEffect(() => {
    if (!started) return
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [started])
  function locate(continuous: boolean, savePosition = false) {
    stop()
    const attempt = attempts.current
    setReading(undefined); setError(''); setElapsed(0); setStarted(Date.now()); setWaiting(true)
    if (!navigator.geolocation) { setError('Geolocalização indisponível neste navegador.'); setWaiting(false); setStarted(0); return }
    const success = (p: GeolocationPosition) => {
      if (!active.current || attempt !== attempts.current) return
      try {
        const position = readingFromPosition(p)
        if (savePosition) saveReading(position)
        else setReading(position)
        setError('')
      }
      catch (e) { setError((e as Error).message); setReading(undefined) }
      setWaiting(false)
      if (!continuous) setStarted(0)
    }
    const failure = (e: GeolocationPositionError) => {
      if (!active.current || attempt !== attempts.current) return
      setError(states[e.code as keyof typeof states] || 'Erro de localização.')
      setReading(undefined); setWaiting(false)
      if (e.code === 1 || !continuous) { stop(); setStarted(0) }
    }
    if (continuous) watch.current = navigator.geolocation.watchPosition(success, failure, options)
    else navigator.geolocation.getCurrentPosition(success, failure, options)
  }
  const mean = samples.length === 5 ? experimentalMean(samples) : undefined
  const current = experimental ? mean : reading
  const sampleAvailable = reading && !samples.some(p => p.time === reading.time)
  const saveReading = (position: Reading) => {
    onRecord({ ...position, notes: notes || position.notes })
    setNotes(''); setReading(undefined); setSamples([]); setStarted(0); setElapsed(0); stop()
  }
  const manually = () => {
    const lat = Number(latitude.replace(',', '.')), lon = Number(longitude.replace(',', '.'))
    stop(); setWaiting(false); setStarted(0); setElapsed(0)
    if (!latitude.trim() || !longitude.trim() || !validXY([lon, lat])) {
      setReading(undefined)
      setError('Informe latitude e longitude válidas em graus decimais.')
      return
    }
    setError('')
    setReading({ latitude: lat, longitude: lon, accuracy: null, altitudeAccuracy: null, altitude: null,
      time: new Date().toISOString(), source: 'EPSG:4326', method: 'manual', notes: '' })
  }
  const visible = mean ?? reading ?? saved
  const accuracy = visible?.accuracy
  const color = error ? 'bad' : waiting || accuracy == null ? 'neutral' : accuracy <= tolerance ? 'good' : 'warn'
  return <section className="stack capture">
    <p>{instruction}</p>
    <button type="button" className="button primary" disabled={waiting}
      onClick={() => { setExperimental(false); locate(false, true) }}><Crosshair size={18} /> {waiting ? 'Buscando posição…' : label}</button>
    {(waiting || error || visible) && <div className={'notice ' + color} role="status">
      {error || (waiting ? 'Aguardando posição…' : <>
        {reading || mean ? 'Leitura disponível.' : 'Posição salva.'} {accuracy == null ? 'Incerteza indisponível.' : 'Incerteza de ' + metric(accuracy) + '.'}
        {accuracy != null && (accuracy <= tolerance ? ' Dentro da tolerância configurada.' : ' Acima da tolerância de ' + tolerance + ' m. Você pode repetir a medição.')}
        {visible?.method === 'demo' && ' Coordenada simulada de uma coleta anterior.'}
        {visible && <small className="capture-coordinates">Latitude {visible.latitude.toFixed(6)}° · Longitude {visible.longitude.toFixed(6)}°</small>}
      </>)} {waiting && elapsed > 0 && ' · ' + elapsed + ' s'}
    </div>}
    <details className="form-detail"><summary>Opções e detalhes do GPS</summary><div className="stack">
        <small>Tolerância da atividade · {tolerance} m</small>
        <div className="actions">
          <button className="button" type="button" onClick={() => locate(false)}><RefreshCw size={17} /> Medir antes de salvar</button>
          <button className="button" type="button" onClick={() => locate(true)}><LocateFixed size={17} /> Acompanhar posição</button>
          {watch.current !== undefined && <button className="button" type="button" onClick={() => { stop(); setStarted(0); setWaiting(false) }}>Parar acompanhamento</button>}
        </div>
        {manual && <details><summary>Inserir coordenadas manualmente</summary><div className="field-grid compact">
          <label>Latitude DD<input value={latitude} inputMode="decimal" onChange={e => setLatitude(e.target.value)} /></label>
          <label>Longitude DD<input value={longitude} inputMode="decimal" onChange={e => setLongitude(e.target.value)} /></label>
          <button type="button" className="button" onClick={manually}>Validar coordenadas</button>
        </div></details>}
        <label className="check"><input type="checkbox" checked={experimental} onChange={e => { setExperimental(e.target.checked); setSamples([]) }} /> Modo experimental de cinco leituras</label>
        {experimental && <div className="stack">
          <p className="muted">{samples.length} de 5 leituras registradas. A média é experimental e não garante maior acurácia.</p>
          <div className="actions">
            <button type="button" className="button" disabled={!sampleAvailable || samples.length >= 5 || reading?.method === 'manual'}
              onClick={() => reading && setSamples(previous => [...previous, reading])}>Registrar leitura {Math.min(samples.length + 1, 5)}</button>
            {samples.length > 0 && <button type="button" className="button" onClick={() => setSamples([])}>Reiniciar série</button>}
          </div>
        </div>}
        {visible && <CoordinateDetails reading={visible} />}
        {(reading || samples.length > 0 || (saved && !manual)) && <FieldMap online={online} current={visible} samples={samples} label="Mapa da posição e dispersão" />}
        <label>Condições do ambiente<textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Ex.: cobertura de árvores ou prédios altos" /></label>
        <div className="actions">
          {current && <button type="button" className="button" onClick={() => saveReading(current)}>Salvar esta leitura</button>}
          {reading && <button type="button" className="button" onClick={() => { onDiscard({ ...reading, notes }); setReading(undefined); setStarted(0); setElapsed(0); setWaiting(false); stop() }}>Descartar leitura</button>}
        </div>
        {history.length > 0 && <details><summary>Leituras anteriores ({history.length})</summary><ul className="plain">
          {history.slice().reverse().map((r, i) => <li key={i}>{dateTime(r.time)} · {methods[r.method]} · {r.latitude.toFixed(7)}, {r.longitude.toFixed(7)} · {metric(r.accuracy)} {r.notes && '· ' + r.notes}</li>)}
        </ul></details>}
    </div></details>
  </section>
}
