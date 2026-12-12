import { useState } from 'react'
import { client } from '../data/client'

type Student = { student_id: string; full_name: string | null }

export function RecoveryCode({ studentId, campaignId, online }: { studentId: string; campaignId?: string; online: boolean }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function generate() {
    if (!online || busy || !studentId) return
    setBusy(true); setError(''); setCode('')
    try {
      const { data, error } = await client().functions.invoke<{ code: string }>('recuperar-aluno', {
        body: { campaignId, studentId },
      })
      if (error || !data?.code) throw new Error()
      setCode(data.code)
    } catch {
      setError('Não foi possível gerar o código. Confira se o aluno tem uma conta confirmada e se o serviço de recuperação está ativo.')
    } finally { setBusy(false) }
  }
  return <>
    <button className="button primary" type="button" disabled={!online || busy || !studentId} onClick={() => void generate()}>
      {busy ? 'Gerando código…' : 'Gerar código de recuperação'}
    </button>
    {code && <>
      <label>Código de recuperação<input readOnly value={code} onFocus={e => e.target.select()} /></label>
      <p className="notice neutral">Envie o código somente ao aluno selecionado. Em Esqueci a senha, ele deve tocar em Tenho um código do professor.</p>
    </>}
    {error && <p className="notice bad" role="alert">{error}</p>}
  </>
}

export function StudentRecovery({ campaignId, online }: { campaignId: string; online: boolean }) {
  const [students, setStudents] = useState<Student[]>()
  const [studentId, setStudentId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    setBusy(true); setError(''); setStudentId('')
    try {
      const { data, error } = await client().rpc('gc_campaign_recovery_students', { p_campaign_id: campaignId })
      if (error) throw error
      setStudents(data ?? [])
    } catch {
      setStudents(undefined)
      setError('Não foi possível consultar os alunos. Confira a configuração da recuperação no Supabase.')
    } finally { setBusy(false) }
  }

  return <section className="panel stack">
    <h2>Recuperar acesso de aluno</h2>
    <button className="button" type="button" disabled={!online || busy} onClick={() => void load()}>
      {students ? 'Atualizar lista de alunos' : 'Carregar alunos da campanha'}
    </button>
    {students?.length === 0 && <p className="muted">Nenhum aluno com conta confirmada nesta campanha.</p>}
    {!!students?.length && <>
      <label>Aluno<select value={studentId} disabled={busy} onChange={e => setStudentId(e.target.value)}>
        <option value="">Selecione o aluno</option>
        {students.map(s => <option key={s.student_id} value={s.student_id}>
          {s.full_name ? s.full_name + ' · ' + s.student_id.slice(0, 8) : s.student_id}
        </option>)}
      </select></label>
      <RecoveryCode key={studentId} studentId={studentId} campaignId={campaignId} online={online} />
    </>}
    {error && <p className="notice bad" role="alert">{error}</p>}
  </section>
}
