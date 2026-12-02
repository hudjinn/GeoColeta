import { Camera, Images, Trash2 } from 'lucide-react'
import { useEffect, useState, type ChangeEvent } from 'react'
import type { Photo } from '../domain/types'
import { photoBlob } from '../data/sync'

export async function compressPhoto(file: Blob): Promise<Blob> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('O navegador não conseguiu processar a imagem.')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(img, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob =>
      blob && blob.type === 'image/jpeg' ? resolve(blob) : reject(new Error('Falha ao gerar JPEG.')), 'image/jpeg', .78))
  } finally { URL.revokeObjectURL(url) }
}
export function PhotoPreview({ photo }: { photo: Photo }) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState(false)
  useEffect(() => {
    if (photo.blob) {
      const src = URL.createObjectURL(photo.blob)
      setUrl(src)
      return () => URL.revokeObjectURL(src)
    }
    let active = true
    let remoteUrl = ''
    if (photo.path) photoBlob(photo.path).then(blob => { if (active) { remoteUrl = URL.createObjectURL(blob); setUrl(remoteUrl) } }).catch(() => { if (active) setError(true) })
    return () => { active = false; if (remoteUrl) URL.revokeObjectURL(remoteUrl) }
  }, [photo.blob, photo.path])
  return url && !error ? <img src={url} alt={photo.caption || 'Fotografia da coleta'} onError={() => setError(true)} /> :
    <div className="photo-placeholder">{error ? 'Imagem indisponível' : 'Carregando imagem…'}</div>
}

export function Photos({ photos, onChange, onBusy }: { photos: Photo[]; onBusy?: (busy: boolean) => void; onChange?: (update: (previous: Photo[]) => Photo[]) => Promise<void> }) {
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  async function choose(event: ChangeEvent<HTMLInputElement>, replace?: string) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (!files.length || !onChange) return
    setWorking(true); onBusy?.(true)
    setError('')
    try {
      const results = await Promise.allSettled(files.map(async file => ({
        id: crypto.randomUUID(), caption: '', time: new Date().toISOString(), blob: await compressPhoto(file),
      })))
      const valid = results.flatMap(r => r.status === 'fulfilled' ? [r.value] : [])
      if (valid.length) await onChange(previous => replace ? previous.map(p => p.id === replace ? { ...valid[0], caption: p.caption } : p) : [...previous, ...valid])
      if (valid.length !== files.length) setError('Algumas imagens não puderam ser abertas. Tente usar JPEG ou PNG.')
    } catch { setError('Não foi possível salvar as fotografias neste dispositivo.') }
    finally { setWorking(false); onBusy?.(false) }
  }
  const change = (update: (previous: Photo[]) => Photo[]) => void onChange?.(update).catch(() => setError('Não foi possível salvar a alteração.'))
  return <section className="stack">
    <h3>Fotografias</h3>
    {onChange && <div className="actions">
      <label className="button file"><Camera size={18} /> Câmera traseira<input type="file" accept="image/*" capture="environment" disabled={working} onChange={choose} /></label>
      <label className="button file"><Images size={18} /> Galeria<input type="file" accept="image/*" multiple disabled={working} onChange={choose} /></label>
    </div>}
    {working && <p role="status">Comprimindo imagens…</p>}
    {error && <p className="notice bad" role="alert">{error}</p>}
    {!photos.length && <p className="muted">Nenhuma fotografia.</p>}
    <div className="photo-grid">{photos.map(photo => <article className="photo" key={photo.id}>
      <PhotoPreview photo={photo} />
      <div className="stack">
        <small>{new Date(photo.time).toLocaleString('pt-BR')}</small>
        {onChange ? <>
          <label>Legenda<input value={photo.caption} onChange={e => { const caption = e.target.value; change(p => p.map(i => i.id === photo.id ? { ...i, caption } : i)) }} /></label>
          <div className="actions">
            <label className="button file">Substituir<input type="file" accept="image/*" disabled={working} onChange={e => void choose(e, photo.id)} /></label>
            <button type="button" className="button icon" aria-label="Excluir fotografia" onClick={() => change(p => p.filter(i => i.id !== photo.id))}><Trash2 size={16} /></button>
          </div>
        </> : photo.caption && <p>{photo.caption}</p>}
      </div>
    </article>)}</div>
  </section>
}
