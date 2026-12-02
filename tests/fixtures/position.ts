import type { Reading, XY } from '../../src/domain/types'

export function fictitiousPosition(index: number): Reading {
  const offsets: XY[] = [[0, 0], [.00022, 0], [.00022, .00016], [0, .00016], [-.00009, .00008]]
  const [x, y] = offsets[index % offsets.length]
  return { longitude: -38.5267 + x, latitude: -3.7319 + y, altitude: null, accuracy: null,
    altitudeAccuracy: null, source: 'EPSG:4326', time: new Date().toISOString(), method: 'demo', notes: 'Coordenada fictícia' }
}
