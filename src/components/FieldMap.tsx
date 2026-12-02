import { useEffect, useRef } from 'react'
import Map from 'ol/Map'
import View from 'ol/View'
import Feature from 'ol/Feature'
import Point from 'ol/geom/Point'
import Polygon from 'ol/geom/Polygon'
import LineString from 'ol/geom/LineString'
import type Geometry from 'ol/geom/Geometry'
import { circular } from 'ol/geom/Polygon'
import TileLayer from 'ol/layer/Tile'
import VectorLayer from 'ol/layer/Vector'
import XYZ from 'ol/source/XYZ'
import VectorSource from 'ol/source/Vector'
import Cluster from 'ol/source/Cluster'
import { fromLonLat } from 'ol/proj'
import { Circle, Fill, Stroke, Style, Text } from 'ol/style'
import { createEmpty, extend, isEmpty } from 'ol/extent'
import type { Geometry as FieldGeometry, Reading, XY } from '../domain/types'
import { xy } from '../domain/spatial'
import 'ol/ol.css'

export type MapItem = { id: string; geometry: FieldGeometry; color?: string }
const defaultCenter = fromLonLat([-38.5267, -3.7319])
const colors = { amber: '#f9ad52', navy: '#17283a', ivory: '#fff9ec' }
const imageryUrl = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg'
const imageryCredits = '<a href="https://maps.eox.at/" target="_blank" rel="noopener noreferrer">EOX::Maps</a> · ' +
  '<a href="https://cloudless.eox.at/" target="_blank" rel="noopener noreferrer">EOxCloudless por EOX IT Services GmbH</a> ' +
  '(dados modificados do Copernicus Sentinel, 2025)'
function featureStyle(color: string, label?: string, size = 6, lineWidth = 2) {
  return new Style({
    fill: new Fill({ color: color + '35' }), stroke: new Stroke({ color, width: lineWidth }),
    image: new Circle({ radius: size, fill: new Fill({ color }), stroke: new Stroke({ color: colors.navy, width: 2 }) }),
    text: label ? new Text({ text: label, offsetY: -17, font: 'bold 12px sans-serif',
      fill: new Fill({ color: colors.ivory }), stroke: new Stroke({ color: colors.navy, width: 4 }) }) : undefined,
  })
}
const mapStyle = (feature: Feature) => featureStyle(feature.get('color') || colors.amber, feature.get('label'))
type Props = { online: boolean; items?: MapItem[]; vertices?: Reading[]; current?: Reading; samples?: Reading[]; onSelect?: (ids: string[]) => void; focusId?: string; label?: string }
export function FieldMap({ online, items, vertices, current, samples, onSelect, focusId, label = 'Mapa das coletas' }: Props) {
  const element = useRef<HTMLDivElement>(null)
  const callback = useRef(onSelect)
  const mapping = useRef<{ map: Map; base: TileLayer<XYZ>; shapes: VectorSource; points: VectorSource; fitted: string } | null>(null)
  useEffect(() => { callback.current = onSelect }, [onSelect])
  useEffect(() => {
    const shapes = new VectorSource()
    const points = new VectorSource()
    const base = new TileLayer({
      source: new XYZ({
        url: imageryUrl, maxZoom: 14, crossOrigin: 'anonymous',
        attributions: imageryCredits, attributionsCollapsible: false,
      }),
      visible: false,
    })
    const cluster = new Cluster({ source: points, distance: 25, minDistance: 10 })
    const field = new VectorLayer({ source: shapes, style: f => mapStyle(f as Feature) })
    const grouped = new VectorLayer({ source: cluster, style: f => {
      const members: Feature[] = f.get('features')
      return members.length === 1 ? mapStyle(members[0]) : featureStyle('#db9e48', String(members.length), 12)
    } })
    const map = new Map({
      target: element.current!, layers: [base, field, grouped],
      view: new View({ center: defaultCenter, zoom: 12, maxZoom: 21 }),
    })
    map.on('singleclick', event => {
      const ids: string[] = []
      map.forEachFeatureAtPixel(event.pixel, f => {
        const groupedItems: Feature[] | undefined = f.get('features')
        if (groupedItems) ids.push(...groupedItems.map(item => item.getId() as string))
        else if (f.getId()) ids.push(String(f.getId()))
      }, { hitTolerance: 6 })
      callback.current?.([...new Set(ids)])
    })
    mapping.current = { map, base, shapes, points, fitted: '' }
    return () => { map.setTarget(undefined); map.dispose(); mapping.current = null }
  }, [])
  useEffect(() => { mapping.current?.base.setVisible(online) }, [online])
  useEffect(() => {
    const m = mapping.current
    if (!m) return
    const extent = createEmpty()
    const focus = createEmpty()
    const features: Feature<Geometry>[] = []
    const points: Feature<Geometry>[] = []
    const add = (g: Geometry, color: string, label?: string, id?: string, grouped = false) => {
      const f = new Feature({ geometry: g, color, label })
      if (id) f.setId(id)
      ;(grouped ? points : features).push(f)
      extend(extent, g.getExtent())
      if (focusId && id === focusId) extend(focus, g.getExtent())
    }
    const project = (p: XY) => fromLonLat([p[0], Math.max(-85.051128, Math.min(85.051128, p[1]))])
    for (const item of items ?? []) {
      const { geometry, id, color = colors.amber } = item
      if (geometry.type === 'Point') add(new Point(project(geometry.coordinates)), color, undefined, id, !!onSelect)
      else add(new Polygon(geometry.coordinates.map(ring => ring.map(project))), color, undefined, id)
    }
    if (vertices && vertices.length > 1 && !items?.some(i => i.geometry.type === 'Polygon')) {
      add(new LineString(vertices.map(p => project(xy(p)))), colors.amber)
    }
    vertices?.forEach((p, i) => add(new Point(project(xy(p))), p.method === 'manual' ? '#a78bfa' : colors.amber, 'V' + (i + 1)))
    samples?.forEach((p, i) => add(new Point(project(xy(p))), '#67d6ea', 'L' + (i + 1)))
    if (current) {
      if (current.accuracy && Math.abs(current.latitude) < 85) add(circular(xy(current), current.accuracy).transform('EPSG:4326', 'EPSG:3857'), '#4baeed')
      add(new Point(project(xy(current))), current.method === 'mean' ? '#f9ad52' : '#4baeed', current.method === 'mean' ? 'Média' : undefined)
    }
    m.shapes.clear()
    m.points.clear()
    m.shapes.addFeatures(features)
    m.points.addFeatures(points)
    const key = JSON.stringify([focusId, items?.map(i => [i.id, i.geometry]), vertices?.map(xy), samples?.map(xy), current && xy(current)])
    if (m.fitted !== key && !isEmpty(extent)) {
      m.map.getView().fit(isEmpty(focus) ? extent : focus, { padding: [32, 32, 32, 32], maxZoom: 18 })
      m.fitted = key
    }
  }, [focusId, items, vertices, current, samples, onSelect])
  return <div className="field-map" aria-label={label} role="region" ref={element} tabIndex={0} />
}
