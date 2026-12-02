import { describe, expect, it } from 'vitest'
import { experimentalMean, formatAngle, polygon, readingFromPosition, sirgas, utm, validXY, xy } from '../../src/domain/spatial'
import { fictitiousPosition } from '../fixtures/position'
import type { Reading } from '../../src/domain/types'

const samples = [0, 1, 2, 3, 4].map(fictitiousPosition)
const coords = (x: number, y: number): Reading => ({ ...samples[0], longitude: x, latitude: y })
describe('coordenadas e geometrias', () => {
  it('usa longitude/latitude para operações e Este/Norte na zona 24S', () => {
    expect(xy(samples[0])).toEqual([-38.5267, -3.7319])
    expect(sirgas(xy(samples[0]))[0]).toBeCloseTo(-38.5267, 6)
    const grid = utm([-39, -4])
    expect(grid?.[0]).toBeCloseTo(500000, 1)
    expect(grid?.[1]).toBeCloseTo(9557872.61, 2)
    expect(utm([-35, -4])).toBeNull()
    expect(validXY([-181, 0])).toBe(false)
    expect(validXY([0, 91])).toBe(false)
    expect(validXY([NaN, 0])).toBe(false)
  })
  it('converte formatos e carrega segundos corretamente', () => {
    expect(formatAngle(-38.5, false, 'GMS')).toBe('38° 30′ 0.00″ O')
    expect(formatAngle(-3.25, true, 'GMD')).toBe('3° 15.000′ S')
    expect(formatAngle(-3.25, true, 'DD')).toBe('-3.2500000°')
    expect(formatAngle(-2.999999999, true, 'GMS')).toBe('3° 0′ 0.00″ S')
  })
  it('fecha o perímetro e calcula dimensões em metros', () => {
    const result = polygon(samples.slice(0, 4))
    expect(result.geometry.type).toBe('Polygon')
    expect(result.geometry.coordinates[0][0]).toEqual(result.geometry.coordinates[0][4])
    expect(result.squareMeters).toBeCloseTo(434.3, 0)
    expect(result.perimeter).toBeCloseTo(84.3, 0)
  })
  it('rejeita duplicatas, colinearidade, sobreposição e autointerseção', () => {
    expect(() => polygon([samples[0], samples[1], samples[0]])).toThrow(/duplicados/)
    expect(() => polygon([coords(0, 0), coords(1, 1), coords(2, 2)])).toThrow(/colineares/)
    expect(() => polygon([coords(0, 0), coords(2, 0), coords(1, 0), coords(1, 1)])).toThrow(/sobrepostos/)
    expect(() => polygon([samples[0], samples[2], samples[1], samples[3]])).toThrow(/autointerseção/)
  })
  it('preserva os metadados originais e não inventa incerteza para a média', () => {
    const position = { timestamp: 1234, coords: { latitude: -3, longitude: -38, altitude: null, accuracy: 8, altitudeAccuracy: null } } as GeolocationPosition
    expect(readingFromPosition(position)).toMatchObject({ latitude: -3, longitude: -38, accuracy: 8, altitude: null, time: '1970-01-01T00:00:01.234Z' })
    const result = experimentalMean(samples)
    expect(result.accuracy).toBeNull()
    expect(result.samples?.length).toBe(5)
    expect(() => experimentalMean(samples.slice(0, 2))).toThrow(/cinco/)
  })
})
