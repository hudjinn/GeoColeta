import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { csv, geojson, sheets, xlsx } from '../../src/domain/export'
import { binary, categories, interview, validateCollection } from '../../src/domain/forms'
import { bpcNote, interviewColumns } from '../../src/domain/interviewWorkbook'
import { polygon, xy } from '../../src/domain/spatial'
import { fictitiousPosition } from '../fixtures/position'
import { initialCollection, type Collection } from '../../src/domain/types'

const base = initialCollection('owner', 'diagnostico', 10)
const reading = fictitiousPosition(0)
const diagnosis: Collection = { ...base, status: 'pending', reading, geometry: { type: 'Point', coordinates: xy(reading) },
  values: { interviewId: 'ID 1', respondent: '=1+1', date: '2026-11-10', collector: 'Pessoa fictícia', consent: 'Sim', dropout: 'Não', income: 850, people: 2 } }
describe('diagnóstico e exportação', () => {
  it('preserva ausência de resposta e impede conclusão sem consentimento', () => {
    expect(binary).toContain('Prefere não responder')
    interview.forEach((step, i) => {
      const originals = interviewColumns[i].filter(([key]) => !['coordinates', 'interviewId', 'collector'].includes(key)).map(([key]) => key)
      const fields = step.fields.filter(f => f.key !== 'interviewId').map(f => f.key)
      expect([...originals].sort()).toEqual([...fields].sort())
    })
    expect(() => validateCollection(diagnosis)).not.toThrow()
    expect(() => validateCollection({ ...diagnosis, values: { ...diagnosis.values, consent: 'Não' } })).toThrow(/consentimento/)
    expect(interview[2].fields.find(f => f.key === 'dropReason')?.when).toBe('dropout')
  })
  it('escreve sete abas XLSX com ID e UUID comuns, tipos numéricos e respostas em branco', async () => {
    const bytes = await xlsx(sheets([diagnosis], categories, 'polygons'))
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(bytes.buffer)
    expect(book.worksheets.map(s => s.name)).toEqual(['ID', 'PSEI', 'E&T', 'AP&E', 'AC&P', 'V&AS', 'OBG&PT'])
    expect(book.worksheets.every((s, i) => s.getCell(4, interviewColumns[i].length + 2).value === base.id && s.getCell('B4').value === 'ID 1')).toBe(true)
    expect(book.getWorksheet('ID')?.getCell('H3').value).toBe('Coordenada GPS')
    expect(book.getWorksheet('ID')?.getCell('I4').value).toBe('Pessoa fictícia')
    expect(book.getWorksheet('PSEI')?.getCell('C4').value).toBe(850)
    expect(book.getWorksheet('PSEI')?.getCell('E4').value).toBeNull()
    expect(book.getWorksheet('PSEI')?.getCell('C22').value).toBe(bpcNote)
    expect(csv(sheets([diagnosis], categories, 'polygons'))).toContain('"\'=1+1"')
  })
  it('exporta GeoJSON na ordem X/Y e distingue vértices de polígonos', () => {
    const vertices = [0, 1, 2, 3].map(fictitiousPosition)
    const lot: Collection = { ...initialCollection('owner', 'lote', 10), status: 'pending', vertices, geometry: polygon(vertices).geometry }
    const data = geojson([diagnosis, lot], categories, 'vertices')
    expect(data.features).toHaveLength(5)
    expect(data.features[0].geometry).toEqual({ type: 'Point', coordinates: [-38.5267, -3.7319] })
    expect(geojson([lot], categories, 'polygons').features[0].geometry.type).toBe('Polygon')
  })
})
