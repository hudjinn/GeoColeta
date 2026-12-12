import { useState } from 'react'
import { canRecoverProjectStudents, loadProjectStudents } from '../data/sync'
import { RecoveryCode } from './StudentRecovery'

export function ProjectStudents({ online }: { online: boolean }) {
  const [students, setStudents] = useState<Awaited<ReturnType<typeof loadProjectStudents>>>()
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [permitted, setPermitted] = useState(false)
  const [selected, setSelected] = useState('')

  async function load(after: string | null) {
    if (!online || busy) return
    setBusy(true); setError('')
    if (!after) setSelected('')
    try {
      const [rows, permission] = await Promise.all([
        loadProjectStudents(after),
        canRecoverProjectStudents().catch(() => false),
      ])
      setPermitted(permission)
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
    {!!students?.length && !permitted && <p className="muted">A recuperação fora de uma campanha requer permissão no projeto.</p>}
    {!!students?.length && <ul className="plain">{students.map(student => <li key={student.student_id}>
      <div className="section-heading">
        <span>{student.full_name ?? 'Nome não informado'} · {student.student_id.slice(0, 8)}</span>
        {permitted && <button type="button" className="button" disabled={!online || busy}
          aria-expanded={selected === student.student_id}
          aria-label={'Resetar senha de ' + (student.full_name ?? student.student_id)}
          onClick={() => setSelected(selected === student.student_id ? '' : student.student_id)}>Resetar senha</button>}
      </div>
      {permitted && selected === student.student_id && <div className="stack">
        <RecoveryCode key={selected} studentId={selected} online={online} />
      </div>}
    </li>)}</ul>}
    {more && students && <button type="button" className="button" disabled={!online || busy}
      onClick={() => void load(students.at(-1)!.student_id)}>Carregar mais alunos</button>}
  </section>
}
