import { useState } from 'react'
import { loadProjectStudents } from '../data/sync'

export function ProjectStudents({ online }: { online: boolean }) {
  const [students, setStudents] = useState<Awaited<ReturnType<typeof loadProjectStudents>>>()
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function load(after: string | null) {
    if (!online || busy) return
    setBusy(true); setError('')
    try {
      const rows = await loadProjectStudents(after)
      setStudents(previous => after ? [...(previous ?? []), ...rows] : rows)
      setMore(rows.length === 100)
    } catch {
      setError('Não foi possível consultar os alunos cadastrados. Confira se a migração de campanhas e alunos foi aplicada.')
    } finally { setBusy(false) }
  }

  return <section className="panel stack">
    <h2>Alunos cadastrados no projeto</h2>
    <button type="button" className="button" disabled={!online || busy} onClick={() => void load(null)}>
      {students ? 'Atualizar alunos cadastrados' : 'Consultar alunos cadastrados'}
    </button>
    {busy && <p role="status">Consultando alunos…</p>}
    {error && <p className="notice bad" role="alert">{error}</p>}
    {students?.length === 0 && <p className="muted">Nenhum aluno cadastrado.</p>}
    {!!students?.length && <ul className="plain">{students.map(student => <li key={student.student_id}>
      {student.full_name ?? 'Nome não informado'} · {student.student_id.slice(0, 8)}
    </li>)}</ul>}
    {more && students && <button type="button" className="button" disabled={!online || busy}
      onClick={() => void load(students.at(-1)!.student_id)}>Carregar mais alunos</button>}
  </section>
}
