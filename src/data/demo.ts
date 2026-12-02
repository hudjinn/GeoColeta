import { db } from './db'
import { fictitiousPosition, polygon, xy } from '../domain/spatial'
import { categories, yes } from '../domain/forms'
import { demoOwner, initialCollection, type Collection } from '../domain/types'

const plazaId = 'f1c71000-0000-4000-8000-000000000004'
const fixtureIds = ['f1c71000-0000-4000-8000-000000000001', 'f1c71000-0000-4000-8000-000000000002', 'f1c71000-0000-4000-8000-000000000003']
export async function addDemoData(tolerance: number) {
  const lot = initialCollection(demoOwner, 'lote', tolerance)
  const infra = initialCollection(demoOwner, 'infra', tolerance)
  const diagnosis = initialCollection(demoOwner, 'diagnostico', tolerance)
  const vertices = [0, 1, 2, 3].map(fictitiousPosition)
  const reading = fictitiousPosition(4)
  const date = new Date().toISOString().slice(0, 10)
  const samples: Collection[] = [
    { ...lot, id: fixtureIds[0], status: 'pending', vertices, history: vertices, geometry: polygon(vertices).geometry,
      values: { code: 'Lote fictício A', collector: 'Equipe de exemplo', municipality: 'Fortaleza', date, use: 'Terreno vazio' } },
    { ...infra, id: fixtureIds[1], status: 'pending', reading, history: [reading], geometry: { type: 'Point', coordinates: xy(reading) },
      square: { id: plazaId, name: 'Praça de exemplo', municipality: 'Fortaleza', district: 'Bairro fictício' },
      values: { code: 'Árvore fictícia 01', collector: 'Equipe de exemplo', date: date + 'T08:30', category: categories[0].id, conservation: 'Bom' },
      extra: { size: 'Médio', species: 'Espécie de exemplo' } },
    { ...diagnosis, id: fixtureIds[2], status: 'pending', reading: fictitiousPosition(2), geometry: { type: 'Point', coordinates: xy(fictitiousPosition(2)) },
      values: { interviewId: 'Entrevista fictícia 01', date, respondent: 'Ana Exemplo', collector: 'Equipe de exemplo', consent: yes, income: 1200, people: 3, water: yes } },
  ]
  await db.transaction('rw', db.collections, async () => {
    for (const sample of samples) if (!(await db.collections.get([sample.owner, sample.id]))) await db.collections.add(sample)
  })
}
