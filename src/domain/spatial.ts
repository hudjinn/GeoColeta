import proj4 from 'proj4'
import area from '@turf/area'
import distance from '@turf/distance'
import type { Geometry, Reading, XY } from './types'

proj4.defs('EPSG:4674', '+proj=longlat +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +no_defs +type=crs')
proj4.defs('EPSG:31984', '+proj=utm +zone=24 +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs +type=crs')
export const xy = (p: Reading): XY => [p.longitude, p.latitude]
export const validXY = ([x, y]: XY) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 180 && Math.abs(y) <= 90
export const sirgas = (p: XY): XY => proj4('EPSG:4326', 'EPSG:4674', p) as XY
export const utm = (p: XY): XY | null => p[0] >= -42 && p[0] < -36 && p[1] < 0 && p[1] >= -80
  ? proj4('EPSG:4326', 'EPSG:31984', p) as XY : null
export const meters = (a: XY, b: XY) => distance(a, b, { units: 'meters' })
const same = (a: XY, b: XY) => a[0] === b[0] && a[1] === b[1]
const turn = (a: XY, b: XY, c: XY) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
const on = (a: XY, b: XY, c: XY) =>
  c[0] >= Math.min(a[0], b[0]) && c[0] <= Math.max(a[0], b[0]) &&
  c[1] >= Math.min(a[1], b[1]) && c[1] <= Math.max(a[1], b[1])
function intersects(a: XY, b: XY, c: XY, d: XY) {
  const [p, q, r, s] = [turn(a, b, c), turn(a, b, d), turn(c, d, a), turn(c, d, b)]
  return (p === 0 && on(a, b, c)) || (q === 0 && on(a, b, d)) ||
    (r === 0 && on(c, d, a)) || (s === 0 && on(c, d, b)) ||
    ((p > 0 && q < 0 || p < 0 && q > 0) && (r > 0 && s < 0 || r < 0 && s > 0))
}
export function polygon(vertices: Reading[]) {
  const pts = vertices.map(xy)
  if (pts.length < 3) throw new Error('Capture pelo menos três vértices.')
  if (pts.some(p => !validXY(p))) throw new Error('Há coordenadas inválidas.')
  if (pts.some((p, i) => pts.slice(i + 1).some(q => same(p, q)))) throw new Error('Há vértices duplicados.')
  if (pts.every(p => turn(pts[0], pts[1], p) === 0)) throw new Error('Os vértices são colineares.')
  const ring = [...pts, pts[0]]
  for (let i = 0; i < pts.length; i++) {
    const previous = pts[(i + pts.length - 1) % pts.length]
    const next = ring[i + 1]
    if (turn(previous, ring[i], next) === 0 && (on(previous, ring[i], next) || on(ring[i], next, previous))) {
      throw new Error('Há segmentos adjacentes sobrepostos.')
    }
  }
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 2; j < pts.length; j++) {
      if (i === 0 && j === pts.length - 1) continue
      if (intersects(ring[i], ring[i + 1], ring[j], ring[j + 1])) throw new Error('O perímetro apresenta autointerseção.')
    }
  }
  if (ring.some((p, i) => i > 0 && Math.abs(p[0] - ring[i - 1][0]) > 180)) throw new Error('O perímetro cruza o antimeridiano.')
  const geometry: Geometry = { type: 'Polygon', coordinates: [ring] }
  const squareMeters = area(geometry)
  if (squareMeters <= 0.000001) throw new Error('O polígono tem área nula.')
  const perimeter = pts.reduce((total, p, i) => total + meters(p, ring[i + 1]), 0)
  return { geometry, squareMeters, perimeter }
}

export function formatAngle(value: number, lat: boolean, mode: 'DD' | 'GMS' | 'GMD') {
  if (mode === 'DD') return value.toFixed(7) + '°'
  const cardinal = lat ? (value < 0 ? 'S' : 'N') : (value < 0 ? 'O' : 'L')
  const scale = mode === 'GMS' ? 360000 : 60000
  const units = Math.round(Math.abs(value) * scale)
  const degrees = Math.floor(units / scale)
  const rest = units % scale
  if (mode === 'GMD') return degrees + '° ' + (rest / 1000).toFixed(3) + '′ ' + cardinal
  return degrees + '° ' + Math.floor(rest / 6000) + '′ ' + ((rest % 6000) / 100).toFixed(2) + '″ ' + cardinal
}
export function readingFromPosition(p: GeolocationPosition): Reading {
  const { latitude, longitude, accuracy, altitude, altitudeAccuracy } = p.coords
  if (!validXY([longitude, latitude]) || !Number.isFinite(accuracy) || accuracy < 0) throw new Error('Leitura inválida.')
  return { latitude, longitude, accuracy, altitude, altitudeAccuracy, time: new Date(p.timestamp).toISOString(),
    source: 'EPSG:4326', method: 'gps', notes: '' }
}
export function experimentalMean(samples: Reading[]): Reading {
  if (samples.length !== 5) throw new Error('Registre cinco leituras.')
  const radians = Math.PI / 180
  const x = samples.reduce((sum, p) => sum + Math.cos(p.longitude * radians), 0)
  const y = samples.reduce((sum, p) => sum + Math.sin(p.longitude * radians), 0)
  return {
    ...samples[4], method: 'mean', accuracy: null, altitude: null, altitudeAccuracy: null,
    latitude: samples.reduce((sum, p) => sum + p.latitude, 0) / 5,
    longitude: Math.atan2(y, x) / radians, samples,
  }
}
export function fictitiousPosition(index: number): Reading {
  const offsets: XY[] = [[0, 0], [.00022, 0], [.00022, .00016], [0, .00016], [-.00009, .00008]]
  const [x, y] = offsets[index % offsets.length]
  return { longitude: -38.5267 + x, latitude: -3.7319 + y, altitude: null, accuracy: null,
    altitudeAccuracy: null, source: 'EPSG:4326', time: new Date().toISOString(), method: 'demo', notes: 'Coordenada fictícia' }
}
