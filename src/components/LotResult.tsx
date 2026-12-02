import { MoveUp, MoveDown, RefreshCw, Trash2 } from 'lucide-react'
import type { Collection, Reading } from '../domain/types'
import { meters, polygon, utm, xy } from '../domain/spatial'
import { quality } from '../domain/forms'
import { FieldMap } from './FieldMap'

const number = (value: number, digits = 1) => value.toLocaleString('pt-BR', { maximumFractionDigits: digits, minimumFractionDigits: digits })
const uncertainty = (value: number | null) => value === null ? 'Indisponível' : number(value) + ' m'
const method = { gps: 'Dispositivo', manual: 'Manual', demo: 'Fictício', mean: 'Média experimental' }

export function Vertices({ vertices, onMove, onDelete, onRecapture }: {
  vertices: Reading[]; onMove?: (index: number, change: number) => void; onDelete?: (index: number) => void; onRecapture?: (index: number) => void
}) {
  if (!vertices.length) return <p className="muted">Nenhum vértice registrado.</p>
  return <div className="table-scroll"><table>
    <thead><tr><th>Vértice</th><th>Latitude</th><th>Longitude</th><th>UTM E / N</th><th>Incerteza</th><th>Trecho anterior</th><th>Método</th>{onMove && <th>Ações</th>}</tr></thead>
    <tbody>{vertices.map((p, i) => {
      const grid = utm(xy(p))
      const name = 'V' + (i + 1)
      return <tr key={p.id ?? i}><th scope="row">{name}</th><td>{number(p.latitude, 7)}</td><td>{number(p.longitude, 7)}</td>
        <td>{grid ? grid.map(n => number(n, 2)).join(' / ') : 'Fora da zona'}</td><td>{uncertainty(p.accuracy)}</td>
        <td>{i ? number(meters(xy(vertices[i - 1]), xy(p)), 2) + ' m' : '—'}</td><td>{method[p.method]}</td>
        {onMove && <td><div className="actions nowrap">
          <button className="button icon" type="button" aria-label={'Subir ' + name} disabled={!i} onClick={() => onMove(i, -1)}><MoveUp size={15} /></button>
          <button className="button icon" type="button" aria-label={'Descer ' + name} disabled={i === vertices.length - 1} onClick={() => onMove(i, 1)}><MoveDown size={15} /></button>
          <button className="button icon" type="button" aria-label={'Recapturar ' + name} onClick={() => onRecapture?.(i)}><RefreshCw size={15} /></button>
          <button className="button icon" type="button" aria-label={'Excluir ' + name} onClick={() => onDelete?.(i)}><Trash2 size={15} /></button>
        </div></td>}</tr>
    })}</tbody>
  </table></div>
}

export function Quality({ record }: { record: Collection }) {
  const q = quality(record)
  return <div className="stack">
    <dl className="stats">
      <div><dt>Estimativa média</dt><dd>{uncertainty(q.average)}</dd></div>
      <div><dt>Maior estimativa</dt><dd>{uncertainty(q.maximum)}</dd></div>
      <div><dt>Tolerância</dt><dd>{record.tolerance} m</dd></div>
    </dl>
    {q.above > 0 && <p className="notice warn">{q.above} leitura(s) acima da tolerância definida para a atividade.</p>}
    {q.unknown > 0 && <p className="notice neutral">{q.unknown} leitura(s) sem estimativa horizontal.</p>}
  </div>
}

export function LotResult({ record, online, compact = false }: { record: Collection; online: boolean; compact?: boolean }) {
  if (record.geometry?.type !== 'Polygon') return <p className="notice warn">Finalize o polígono para calcular o resultado.</p>
  try {
    const result = polygon(record.vertices)
    return <div className="stack">
      <FieldMap online={online} items={[{ id: record.id, geometry: result.geometry }]} vertices={record.vertices} />
      <dl className="stats">
        <div><dt>Área</dt><dd>{number(result.squareMeters, 2)} m²</dd></div>
        {!compact && <div><dt>Área em hectares</dt><dd>{number(result.squareMeters / 10_000, 5)} ha</dd></div>}
        <div><dt>Perímetro</dt><dd>{number(result.perimeter, 2)} m</dd></div>
        <div><dt>Vértices</dt><dd>{record.vertices.length}</dd></div>
        {!compact && <div><dt>Fechamento do perímetro</dt><dd>{number(meters(xy(record.vertices[0]), xy(record.vertices.at(-1)!)), 2)} m</dd></div>}
      </dl>
      <p className="muted">A área obtida com o smartphone é uma estimativa didática. Levantamentos cadastrais ou topográficos de precisão exigem procedimentos e equipamentos específicos.</p>
      {compact ? <details className="form-detail"><summary>Qualidade e coordenadas dos cantos</summary>
        <Quality record={record} /><Vertices vertices={record.vertices} />
      </details> : <><Quality record={record} /><Vertices vertices={record.vertices} /></>}
    </div>
  } catch (error) { return <p className="notice bad" role="alert">{(error as Error).message}</p> }
}
