import { infraFields, interview, lotFields } from './forms'
import { quality } from './forms'
import { bpcNote, interviewColumns } from './interviewWorkbook'
import { collectorName } from './people'
import { polygon, sirgas, utm, xy } from './spatial'
import type { Category, Collection, Field, Geometry, Reading, XY } from './types'

type Cell = string | number | boolean | null
type Row = Record<string, Cell>
type Sheet = { name: string; headers: string[]; rows: Row[]; sourceLayout?: { number: number; title: string } }
export type ExportFormat = 'csv' | 'xlsx' | 'geojson'
export function recordName(r: Collection) {
  const legacyCode = r.values.code || r.values.interviewId
  if (legacyCode && legacyCode !== r.id) return String(legacyCode)
  if (r.kind === 'diagnostico') return String(r.values.respondent || 'Entrevista')
  if (r.kind === 'infra') return r.square ? 'Infraestrutura · ' + r.square.name : 'Elemento de praça'
  const location = r.values.street || r.values.district || r.values.municipality
  return location ? 'Lote · ' + location : 'Lote'
}
const fieldsToRow = (fields: Field[], values: Collection['values']) => Object.fromEntries(fields.map(f => [f.label, values[f.key] ?? null]))
const author = (r: Collection): Row => ({ 'UUID do responsável': r.owner, 'Responsável pela coleta': collectorName(r) ?? null })
const coordinateHeaders = ['Latitude WGS 84', 'Longitude WGS 84', 'Latitude SIRGAS 2000', 'Longitude SIRGAS 2000', 'Este UTM 24S (m)', 'Norte UTM 24S (m)',
  'SRC origem', 'SRC geográfico de entrega', 'SRC projetado de entrega', 'Incerteza horizontal (m)', 'Altitude (m)', 'Incerteza vertical (m)', 'Horário da leitura', 'Método', 'Condições do ambiente', 'Leituras da média']
function readingRow(reading?: Reading): Row {
  if (!reading) return {}
  const [x, y] = sirgas(xy(reading))
  const grid = utm(xy(reading))
  const values: Cell[] = [reading.latitude, reading.longitude, y, x, grid?.[0] ?? null, grid?.[1] ?? null, 'EPSG:4326',
    'EPSG:4674', grid ? 'EPSG:31984' : null, reading.accuracy, reading.altitude, reading.altitudeAccuracy, reading.time,
    reading.method, reading.notes, reading.samples ? JSON.stringify(reading.samples) : null]
  return Object.fromEntries(coordinateHeaders.map((key, i) => [key, values[i]]))
}
const metadata = (r: Collection): Row => ({
  UUID: r.id, 'UUID da campanha': r.campaignId, ...author(r), 'Tolerância (m)': r.tolerance, Atualização: r.updatedAt, 'Dados fictícios': r.fictitious,
  Fotografias: r.photos.length, 'Histórico de leituras': JSON.stringify(r.history),
})
const wkt = (ring: XY[], convert: (p: XY) => XY | null) => {
  const coordinates = ring.map(convert)
  return coordinates.every(p => p !== null) ? 'POLYGON ((' + coordinates.map(p => p!.join(' ')).join(', ') + '))' : null
}
function lotData(r: Collection): Row {
  const result = polygon(r.vertices)
  const q = quality(r)
  const geometry = result.geometry
  const ring = geometry.type === 'Polygon' ? geometry.coordinates[0] : []
  return { ...metadata(r), 'Identificador do lote': r.values.code ?? r.id, ...fieldsToRow(lotFields, r.values), 'Área (m²)': result.squareMeters,
    'Área (ha)': result.squareMeters / 10_000, 'Perímetro (m)': result.perimeter, Vértices: r.vertices.length,
    'Incerteza média (m)': q.average, 'Incerteza máxima (m)': q.maximum, 'Acima da tolerância': q.above,
    'WKT EPSG:4326': wkt(ring, p => p), 'WKT EPSG:4674': wkt(ring, sirgas), 'WKT EPSG:31984': wkt(ring, utm) }
}
function infraData(r: Collection, categories: Category[]): Row {
  const c = categories.find(c => c.id === r.values.category)
  return { ...metadata(r), 'Identificador do elemento': r.values.code ?? r.id, ...fieldsToRow(infraFields, r.values), Praça: r.square?.name ?? null, Município: r.square?.municipality ?? null,
    Bairro: r.square?.district ?? null, Categoria: c?.label ?? String(r.values.category ?? ''), ...fieldsToRow(c?.fields ?? [], r.extra), ...readingRow(r.reading) }
}
export function sheets(records: Collection[], categories: Category[], lots: 'polygons' | 'vertices') {
  const result: Sheet[] = []
  const lot = records.filter(r => r.kind === 'lote' && r.geometry?.type === 'Polygon')
  const infra = records.filter(r => r.kind === 'infra' && r.geometry?.type === 'Point')
  const interviews = records.filter(r => r.kind === 'diagnostico' && r.reading)
  if (lot.length) result.push(lots === 'polygons' ? { name: 'Lotes', headers: [], rows: lot.map(lotData) } : {
    name: 'Vértices', headers: [], rows: lot.flatMap(r => r.vertices.map((v, i) => ({ UUID: r.id, ...author(r), Lote: recordName(r), Vértice: i + 1, ...readingRow(v) }))),
  })
  if (infra.length) result.push({ name: 'Infraestrutura', headers: [], rows: infra.map(r => infraData(r, categories)) })
  if (interviews.length) result.push(...interview.map((step, i) => {
    const columns = interviewColumns[i]
    const rows = interviews.map(r => {
      const answers = Object.fromEntries(columns.map(([key, label]) => [
        label, key === 'coordinates' && r.reading ? r.reading.latitude + ', ' + r.reading.longitude :
          key === 'collector' ? collectorName(r) ?? null : r.values[key] ?? null,
      ]))
      return { ...answers, UUID: r.id, ...(i === 0 ? { ...readingRow(r.reading), ...metadata(r) } : {}) }
    })
    return {
      name: step.code, headers: [...columns.map(([, label]) => label), 'UUID', ...(i === 0 ? coordinateHeaders : [])],
      rows, sourceLayout: { number: i + 1, title: step.title },
    }
  }))
  return result
}
const point = (coordinates: XY): Geometry => ({ type: 'Point', coordinates })
export function geojson(records: Collection[], categories: Category[], lots: 'polygons' | 'vertices') {
  const features = records.flatMap<{ type: string; id: string; geometry: Geometry; properties: Row }>(r => {
    if (!r.geometry) return []
    if (r.kind === 'lote' && lots === 'vertices') return r.vertices.map((v, i) => ({
      type: 'Feature', id: r.id + '-V' + (i + 1), geometry: point(xy(v)),
      properties: { UUID: r.id, ...author(r), Lote: recordName(r), Vértice: i + 1, ...readingRow(v) },
    }))
    let geometry = r.geometry
    if (geometry.type === 'Polygon') {
      const ring = geometry.coordinates[0]
      const signed = ring.slice(1).reduce((total, p, i) => total + ring[i][0] * p[1] - p[0] * ring[i][1], 0)
      if (signed < 0) geometry = { type: 'Polygon', coordinates: [ring.slice().reverse()] }
    }
    const attributes = r.kind === 'lote' ? lotData(r) : r.kind === 'infra' ? infraData(r, categories) :
      { ...metadata(r), ...r.values, collector: collectorName(r) ?? null, ...readingRow(r.reading) }
    return [{ type: 'Feature', id: r.id, geometry, properties: { Formulário: r.kind, ...attributes } }]
  })
  return { type: 'FeatureCollection', features }
}
function headerNames(sheet: Sheet) {
  return [...new Set([...sheet.headers, ...sheet.rows.flatMap(Object.keys)])]
}
function escapeCsv(value: Cell | undefined) {
  const initial = value === undefined || value === null ? '' : String(value)
  const safe = typeof value === 'string' && /^[\s]*[=+\-@\t\r]/.test(initial) ? "'" + initial : initial
  return '"' + safe.replaceAll('"', '""') + '"'
}
export function csv(data: Sheet[]) {
  const rows = data.flatMap(sheet => sheet.rows.map(row => ({ Aba: sheet.name, ...row })))
  const keys = [...new Set(['Aba', ...data.flatMap(headerNames)])]
  return [keys.map(escapeCsv).join(';'), ...rows.map(row => keys.map(key => escapeCsv((row as Row)[key])).join(';'))].join('\r\n')
}
export async function xlsx(data: Sheet[]) {
  const { Workbook } = await import('exceljs')
  const workbook = new Workbook()
  for (const sheet of data) {
    const offset = sheet.sourceLayout ? 1 : 0
    const headerRow = sheet.sourceLayout ? 3 : 1
    const tab = workbook.addWorksheet(sheet.name, { views: [{ state: 'frozen', ySplit: headerRow }] })
    const keys = headerNames(sheet)
    if (sheet.sourceLayout) {
      tab.getColumn(1).width = 4
      tab.getCell('C1').value = sheet.sourceLayout.number
      tab.getCell('D1').value = sheet.sourceLayout.title.toLocaleUpperCase('pt-BR')
      tab.getRow(1).font = { bold: true, size: 14 }
    }
    keys.forEach((key, i) => {
      const column = i + offset + 1
      tab.getColumn(column).width = Math.min(48, Math.max(18, key.length + 2))
      const cell = tab.getCell(headerRow, column)
      cell.value = key
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF192B41' } }
      cell.alignment = { vertical: 'middle', wrapText: true }
    })
    tab.getRow(headerRow).height = 32
    for (const row of sheet.rows) tab.addRow([...Array<null>(offset).fill(null), ...keys.map(key => row[key] ?? null)])
    tab.autoFilter = { from: { row: headerRow, column: offset + 1 }, to: { row: headerRow + sheet.rows.length, column: keys.length + offset } }
    if (sheet.name === 'PSEI') tab.getCell(Math.max(22, headerRow + sheet.rows.length + 2), 3).value = bpcNote
  }
  return new Uint8Array(await workbook.xlsx.writeBuffer())
}
export async function downloadExport(kind: ExportFormat, records: Collection[], categories: Category[], lots: 'polygons' | 'vertices') {
  const eligible = records.filter(r => !r.deleted && r.status !== 'draft' && r.geometry)
  if (!eligible.length) throw new Error('Selecione coletas concluídas com geometria para exportar.')
  const data = sheets(eligible, categories, lots)
  const content = kind === 'geojson' ? [JSON.stringify(geojson(eligible, categories, lots))] : kind === 'csv' ? ['\uFEFF', csv(data)] : [await xlsx(data)]
  const type = kind === 'geojson' ? 'application/geo+json' : kind === 'csv' ? 'text/csv;charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  const url = URL.createObjectURL(new Blob(content, { type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'geocoleta-' + new Date().toISOString().slice(0, 10) + '.' + kind
  document.body.append(anchor); anchor.click(); anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 3000)
}
