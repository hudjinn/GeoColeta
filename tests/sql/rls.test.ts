import { readFileSync, readdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { postgis } from '@electric-sql/pglite-postgis'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { categories } from '../../src/domain/forms'
import { fictitiousPosition } from '../fixtures/position'
import { initialCollection, type Collection } from '../../src/domain/types'

const pg = new PGlite({ extensions: { postgis } })
const student = '10000000-0000-4000-8000-000000000001'
const other = '10000000-0000-4000-8000-000000000002'
const teacher = '10000000-0000-4000-8000-000000000003'
const outsider = '10000000-0000-4000-8000-000000000004'
let campaign: string
let realCampaign: string

async function as(id: string, sql: string, params?: unknown[]) {
  return pg.transaction(async session => {
    await session.exec('set local role authenticated')
    await session.query("select set_config('request.jwt.claim.sub',$1,true)", [id])
    return (await session.query(sql, params)).rows
  })
}
const uuid = () => crypto.randomUUID()
const stage = (owner: string, r: Collection, revision = r.revision, mutation = r.mutation) => as(owner,
  'select public.gc_stage($1,$2,$3,$4,$5,$6) as result', [r.id, mutation, revision, JSON.stringify(r), false, owner])
const finish = (owner: string, r: Collection) => as(owner, 'select public.gc_finish($1,$2)', [r.id, r.mutation])
const lot = () => {
  const draft = initialCollection(student, 'lote', 10)
  return { ...draft, campaignId: campaign, vertices: [0, 1, 2, 3].map(fictitiousPosition),
    values: { code: 'Lote de teste', collector: 'Pessoa fictícia', municipality: 'Fortaleza', date: '2026-12-01' } }
}
beforeAll(async () => {
  // Apenas o contrato mínimo fornecido pelo Supabase. PostGIS, funções, políticas e permissões são reais.
  await pg.exec(`
    create role anon;
    create role authenticated;
    create role supabase_auth_admin;
    create schema auth;
    create schema extensions;
    create schema storage;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb,raw_app_meta_data jsonb,email_confirmed_at timestamptz);
    create table auth.identities(id uuid primary key,identity_data jsonb);
    create function auth.uid() returns uuid language sql stable as
      'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text references storage.buckets,name text,primary key(bucket_id,name));
    alter table storage.objects enable row level security;
    grant usage on schema auth,extensions,storage to anon,authenticated;
    grant select,insert,update,delete on storage.objects to authenticated;
    grant select on storage.objects to anon;
  `)
  const dir = new URL('../../supabase/migrations/', import.meta.url)
  const files = readdirSync(dir).sort()
  const campaignUpgrade = files.indexOf('202612010004_campanhas.sql')
  for (const file of files.slice(0, campaignUpgrade)) await pg.exec(readFileSync(new URL(file, dir), 'utf8'))
  await pg.query('insert into auth.users(id) values ($1),($2),($3),($4)', [student, other, teacher, outsider])
  await pg.query("update public.tb_perfil_usuario set role='professor' where id in ($1,$2)", [teacher, outsider])
  const campaigns = await as(teacher, "select public.gc_campaign_create('Treinamento',10,true) as id, public.gc_campaign_create('Real',10,false) as real")
  campaign = (campaigns[0] as { id: string }).id
  realCampaign = (campaigns[0] as { real: string }).real
  await as(student, 'select public.gc_campaign_join($1)', [campaign])
  await as(other, 'select public.gc_campaign_join($1)', [campaign])
  for (const file of files.slice(campaignUpgrade)) await pg.exec(readFileSync(new URL(file, dir), 'utf8'))
})
afterAll(async () => { await pg.close() })

describe('migrations com PostgreSQL/PostGIS', () => {
  it('restringe a recuperação de aluno sem campanha a um professor autorizado do projeto', async () => {
    const id = uuid()
    await pg.query('insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now())', [id, 'sem-turma@example.test'])
    const allowed = 'select public.gc_project_recovery_allowed($1) as allowed'
    try {
      expect(await as(teacher, allowed, [id])).toEqual([{ allowed: false }])
      await expect(as(teacher, 'insert into geocoleta_private.project_recovery_admins values ($1)', [teacher])).rejects.toMatchObject({ code: '42501' })
      await pg.query('insert into geocoleta_private.project_recovery_admins values ($1),($2)', [teacher, student])
      expect(await as(teacher, allowed, [null])).toEqual([{ allowed: true }])
      expect(await as(teacher, allowed, [id])).toEqual([{ allowed: true }])
      expect(await as(teacher, allowed, [outsider])).toEqual([{ allowed: false }])
      expect(await as(outsider, allowed, [id])).toEqual([{ allowed: false }])
      expect(await as(student, allowed, [id])).toEqual([{ allowed: false }])
    } finally {
      await pg.query('delete from geocoleta_private.project_recovery_admins where user_id in ($1,$2)', [teacher, student])
      await pg.query('delete from auth.users where id=$1', [id])
    }
  })

  it('mostra campanhas ativas sem convite e vincula o aluno ao enviar a primeira coleta', async () => {
    const [{ id: first, second }] = await as(teacher, "select public.gc_campaign_create('Praça',10,true) as id, public.gc_campaign_create('Lote',10,true) as second") as { id: string; second: string }[]
    const available = await as(student, 'select id from public.tb_campanha where id in ($1,$2,$3)', [first, second, realCampaign])
    expect(available).toHaveLength(2)
    expect(available).toEqual(expect.arrayContaining([{ id: first }, { id: second }]))
    const membership = 'select user_id from public.tb_campanha_membro where campaign_id=$1'
    expect(await as(teacher, membership, [first])).toEqual([])
    const record = { ...lot(), campaignId: first }
    await stage(student, record)
    await finish(student, record)
    expect(await as(teacher, membership, [first])).toEqual([{ user_id: student }])
    expect(await as(teacher, 'select id from public.tb_coleta where id=$1', [record.id])).toEqual([{ id: record.id }])
    expect(await as(other, 'select id from public.tb_coleta where id=$1', [record.id])).toEqual([])
    await as(teacher, 'select public.gc_campaign_archive($1,true)', [second])
    expect(await as(student, 'select id from public.tb_campanha where id=$1', [second])).toEqual([])
  })

  it('lista alunos sem campanha para professores e deixa os e-mails de fora', async () => {
    const id = uuid()
    await pg.query('insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3)',
      [id, 'sem-campanha@example.test', JSON.stringify({ full_name: 'Aluna sem campanha' })])
    try {
      expect(await as(teacher, 'select * from public.gc_project_students()')).toContainEqual({ student_id: id, full_name: 'Aluna sem campanha' })
      expect(await as(student, 'select * from public.gc_project_students()')).toEqual([])
    } finally { await pg.query('delete from auth.users where id=$1', [id]) }
  })

  it('restringe a recuperação aos alunos confirmados de uma campanha ativa do solicitante', async () => {
    const [row] = await as(teacher, "select public.gc_campaign_create('Recuperação',10,true) as id") as { id: string }[]
    const list = 'select * from public.gc_campaign_recovery_students($1,$2)'
    await as(student, 'select public.gc_campaign_join($1)', [row.id])
    await as(other, 'select public.gc_campaign_join($1)', [row.id])
    await as(outsider, 'select public.gc_campaign_join($1)', [row.id])
    await pg.query("update auth.users set email='aluno@example.test',email_confirmed_at=now(),raw_user_meta_data='{\"full_name\":\"Aluno Sobrenome\"}' where id=$1", [student])
    try {
      expect(await as(teacher, list, [row.id, null])).toEqual([{ student_id: student, full_name: 'Aluno Sobrenome' }])
      expect(await as(teacher, list, [row.id, other])).toEqual([])
      expect(await as(student, list, [row.id, student])).toEqual([])
      expect(await as(outsider, list, [row.id, student])).toEqual([])
      await as(teacher, 'select public.gc_campaign_archive($1,true)', [row.id])
      expect(await as(teacher, list, [row.id, student])).toEqual([])
    } finally {
      await pg.query('update auth.users set email=null,email_confirmed_at=null,raw_user_meta_data=null where id=$1', [student])
      await pg.query('delete from public.tb_campanha where id=$1', [row.id])
    }
  })

  it('exibe ao professor uma coleta individual depois que o aluno a envia à campanha', async () => {
    const record = { ...lot(), campaignId: null }
    await stage(student, record)
    await finish(student, record)
    const received = 'select campaign_id, completed, revision from public.tb_coleta where id=$1'
    expect(await as(teacher, received, [record.id])).toEqual([])
    const submission = { ...record, campaignId: campaign, revision: 1, mutation: uuid() }
    await stage(student, submission)
    await finish(student, submission)
    expect(await as(teacher, received, [record.id])).toEqual([{ campaign_id: campaign, completed: true, revision: 2 }])
    expect(await as(other, received, [record.id])).toEqual([])
    expect(await as(outsider, received, [record.id])).toEqual([])
  })

  it('aceita as tolerâncias de 50 e 100 metros nas campanhas e na sincronização', async () => {
    const [{ id }] = await as(teacher, "select public.gc_campaign_create('Coleta externa',50,true) as id") as { id: string }[]
    await as(student, 'select public.gc_campaign_join($1)', [id])
    await as(teacher, "select public.gc_campaign_update($1,'Coleta externa',100,true)", [id])
    for (const tolerance of [50,100]) {
      const record = { ...lot(), campaignId: id, tolerance }
      await stage(student, record)
      expect(await as(student, 'select tolerance from public.tb_metadado_coleta where id=$1', [record.id])).toEqual([{ tolerance }])
    }
    await expect(as(teacher, "select public.gc_campaign_create('Inválida',101,true)")).rejects.toMatchObject({ code: '23514' })
  })

  it('reutiliza o código de 24 horas do professor, recusa códigos vencidos e descarta o código dos metadados da conta', async () => {
    type Invitation = { code: string; expires_at: string }
    const [first] = await as(teacher, 'select public.gc_signup_code() as invite') as { invite: Invitation }[]
    const now = (await pg.query<{ time: Date }>('select clock_timestamp() as time')).rows[0].time
    const age = Date.parse(first.invite.expires_at) - new Date(now).getTime()
    expect(age).toBeGreaterThan(86_390_000)
    expect(age).toBeLessThanOrEqual(86_400_000)
    expect(await as(teacher, 'select public.gc_signup_code() as invite')).toEqual([first])
    await expect(as(student, 'select public.gc_signup_code()')).rejects.toMatchObject({ code: '42501' })
    await expect(as(student, 'select code from geocoleta_private.signup_codes')).rejects.toMatchObject({ code: '42501' })
    await expect(as(student, "select public.gc_require_signup_code('{}')")).rejects.toMatchObject({ code: '42501' })

    async function check(code?: string, provider = 'email') {
      return pg.transaction(async tx => {
        await tx.exec('set local role supabase_auth_admin')
        const event = { user: { email: 'aluno@example.test', app_metadata: { provider }, user_metadata: { geocoleta_signup_code: code } } }
        const result = await tx.query('select public.gc_require_signup_code($1) as response', [JSON.stringify(event)])
        return result.rows[0]
      })
    }
    const rejection = { response: { error: { http_code: 400, message: expect.stringMatching(/inválido ou expirado/) } } }
    expect(await check()).toEqual(rejection)
    expect(await check('aabbcc')).toEqual(rejection)
    const formatted = first.invite.code.toUpperCase().match(/.{6}/g)!.join('-')
    expect(await check(' ' + formatted + ' ')).toEqual({ response: {} })
    expect(await check(formatted, 'google')).toEqual(rejection)

    const id = uuid()
    await pg.query('insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3)', [id, 'aluno@example.test', JSON.stringify({ geocoleta_signup_code: formatted, name: 'Aluno' })])
    expect((await pg.query('select raw_user_meta_data,email_confirmed_at is not null as confirmed from auth.users where id=$1', [id])).rows)
      .toEqual([{ raw_user_meta_data: { name: 'Aluno' }, confirmed: true }])
    await pg.query('insert into auth.identities(id,identity_data) values ($1,$2)', [id, JSON.stringify({ geocoleta_signup_code: formatted, email: 'aluno@example.test' })])
    expect((await pg.query('select identity_data from auth.identities where id=$1', [id])).rows)
      .toEqual([{ identity_data: { email: 'aluno@example.test' } }])
    expect(await as(id, 'select role from public.tb_perfil_usuario where id=$1', [id])).toEqual([{ role: 'aluno' }])
    await pg.query("update geocoleta_private.signup_codes set expires_at=clock_timestamp()-interval '1 second' where teacher_id=$1", [teacher])
    expect(await check(formatted)).toEqual(rejection)
    await expect(pg.query('insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3)',
      [uuid(), 'vencido@example.test', JSON.stringify({ geocoleta_signup_code: formatted })])).rejects.toMatchObject({ code: '22023' })
    const [next] = await as(teacher, 'select public.gc_signup_code() as invite') as { invite: Invitation }[]
    expect(next.invite.code).not.toBe(first.invite.code)
    expect(await check(next.invite.code)).toEqual({ response: {} })
    await pg.query("update public.tb_perfil_usuario set role='aluno' where id=$1", [teacher])
    try { expect(await check(next.invite.code)).toEqual(rejection) }
    finally { await pg.query("update public.tb_perfil_usuario set role='professor' where id=$1", [teacher]) }
  })

  it('permite criar, editar e excluir campanhas próprias e restringe as demais contas', async () => {
    const [{ id }] = await as(teacher, "select public.gc_campaign_create('Mutirão',10,true) as id") as { id: string }[]
    const edit = 'select public.gc_campaign_update($1,$2,$3,$4)'
    const remove = 'select public.gc_campaign_delete($1)'
    for (const account of [student, outsider]) {
      await expect(as(account, edit, [id, 'Alteração indevida', 5, true])).rejects.toMatchObject({ code: '42501' })
      await expect(as(account, remove, [id])).rejects.toMatchObject({ code: '42501' })
      await expect(as(account, 'select public.gc_campaign_archive($1,true)', [id])).rejects.toMatchObject({ code: '42501' })
    }
    await as(teacher, edit, [id, '  Saída a campo  ', 15, false])
    expect(await as(teacher, 'select name,tolerance,training,real_authorized from public.tb_campanha where id=$1', [id]))
      .toEqual([{ name: 'Saída a campo', tolerance: 15, training: false, real_authorized: false }])
    await as(teacher, remove, [id])
    expect(await as(teacher, 'select id from public.tb_campanha where id=$1', [id])).toEqual([])
    expect(await as(student, 'select id,archived_at from public.tb_campanha where id=$1', [campaign]))
      .toEqual([{ id: campaign, archived_at: null }])
    const stored = await pg.query('select tolerance from geocoleta_private.campaign_tolerances where campaign_id=$1', [campaign])
    expect(stored.rows).toEqual([{ tolerance: 10 }])
  })

  it('arquiva campanhas em uso e preserva rascunhos e tolerâncias anteriores', async () => {
    const [{ id }] = await as(teacher, "select public.gc_campaign_create('Aula de campo',10,true) as id") as { id: string }[]
    await as(student, 'select public.gc_campaign_join($1)', [id])
    await expect(as(teacher, 'select public.gc_campaign_delete($1)', [id])).rejects.toMatchObject({ code: '23503' })
    await expect(as(teacher, "select public.gc_campaign_update($1,'Aula de campo',15,false)", [id])).rejects.toMatchObject({ code: '23514' })
    await as(teacher, "select public.gc_campaign_update($1,'Aula prática',15,true)", [id])
    await as(teacher, 'select public.gc_campaign_archive($1,true)', [id])
    await expect(as(other, 'select public.gc_campaign_join($1)', [id])).rejects.toMatchObject({ code: '42501' })
    const draft = { ...lot(), campaignId: id, createdAt: '2020-01-01T00:00:00Z' }
    await expect(stage(student, { ...draft, createdAt: '2090-01-01T00:00:00Z' })).rejects.toMatchObject({ code: '22023' })
    await expect(stage(student, { ...draft, tolerance: 20 })).rejects.toMatchObject({ code: '22023' })
    await stage(student, draft)
    await finish(student, draft)
    expect(await as(teacher, 'select tolerance from public.tb_metadado_coleta where id=$1', [draft.id])).toEqual([{ tolerance: 10 }])
    await as(teacher, 'select public.gc_campaign_archive($1,false)', [id])
    await as(other, 'select public.gc_campaign_join($1)', [id])
    expect(await as(student, 'select tolerance,archived_at from public.tb_campanha where id=$1', [id]))
      .toEqual([{ tolerance: 15, archived_at: null }])

    const [unused] = await as(teacher, "select public.gc_campaign_create('Sem alunos',10,true) as id") as { id: string }[]
    const teacherDraft = { ...lot(), campaignId: unused.id, owner: teacher }
    await stage(teacher, teacherDraft)
    await expect(as(teacher, 'select public.gc_campaign_delete($1)', [unused.id])).rejects.toMatchObject({ code: '23503' })
  })

  it('restringe alteração de perfis, criação de campanha e entrada em campanhas reais', async () => {
    await expect(as(student, "update public.tb_perfil_usuario set role='professor' where id=$1", [student])).rejects.toMatchObject({ code: '42501' })
    await expect(as(student, "select public.gc_campaign_create('Sem privilégio',10,true)")).rejects.toMatchObject({ code: '42501' })
    await expect(as(student, 'select public.gc_campaign_join($1)', [realCampaign])).rejects.toMatchObject({ code: '42501' })
    expect(await as(outsider, 'select id from public.tb_campanha')).toEqual([])
    expect(await as(student, "select id,code,label,color,fields from public.tb_infraestrutura_tipo order by id")).toEqual(categories)
  })
  it('persiste lote e vértices atomica e idempotentemente, com geometria válida, medidas e SRC de entrega', async () => {
    const r = lot()
    const first = await stage(student, r)
    expect(first).toEqual([{ result: { revision: 1, completed: false, obsolete: [] } }])
    expect(await stage(student, r)).toEqual(first)
    await finish(student, r)
    expect(await stage(student, r)).toEqual([{ result: { revision: 1, completed: true, obsolete: [] } }])
    await pg.query('update auth.users set raw_user_meta_data=$2 where id=$1',
      [student, JSON.stringify({ full_name: '  Ana  dos Santos ', email: 'privado@example.test' })])
    const listCollectors = 'select * from public.gc_campaign_collectors($1,$2::uuid[])'
    expect(await as(teacher, listCollectors, [campaign, [student, other]]))
      .toEqual([{ owner_id: student, full_name: 'Ana dos Santos' }])
    expect(await as(outsider, listCollectors, [campaign, [student]])).toEqual([])
    expect(await as(student, listCollectors, [campaign, [student]])).toEqual([])
    expect(await as(student, 'select sequence,longitude,latitude from public.tb_lote_vertice where lote_id=$1 order by sequence', [r.id])).toHaveLength(4)
    expect(await as(teacher, 'select srid,wkt from public.gc_geometry($1)', [r.id])).toEqual([{ srid: 4674, wkt: expect.stringMatching(/^POLYGON/) }])
    const measures = await as(student, 'select square_meters,perimeter from public.tb_lote where id=$1', [r.id]) as { square_meters: number; perimeter: number }[]
    expect(measures[0].square_meters).toBeGreaterThan(420)
    expect(measures[0].perimeter).toBeGreaterThan(80)
    expect(await as(other, 'select id from public.tb_lote where id=$1', [r.id])).toEqual([])
    expect(await as(outsider, 'select id from public.tb_coleta where id=$1', [r.id])).toEqual([])
    await expect(stage(other, r)).rejects.toMatchObject({ code: '42501' })
    await expect(stage(student, r, 0, uuid())).rejects.toMatchObject({ code: 'GC409' })
    await expect(as(teacher, 'delete from public.tb_coleta where id=$1', [r.id])).rejects.toMatchObject({ code: '42501' })
  })
  it('rejeita autointerseção, eixos inválidos e categoria inconsistente', async () => {
    const r = lot()
    await expect(stage(student, { ...r, vertices: [0, 2, 1, 3].map(fictitiousPosition) })).rejects.toMatchObject({ code: '22023' })
    await expect(stage(student, { ...r, vertices: [{ ...r.vertices[0], latitude: 91 }, ...r.vertices.slice(1)] })).rejects.toMatchObject({ code: '22023' })
    const infra = { ...initialCollection(student, 'infra', 10), reading: fictitiousPosition(0),
      square: { id: uuid(), name: 'Praça teste', municipality: 'Fortaleza', district: 'Teste' },
      values: { code: 'I1', collector: 'Aluno', date: '2026-12-01T08:30', conservation: 'Bom', category: categories[0].id } }
    await expect(stage(student, { ...infra, extra: { size: 'Inválido' } })).rejects.toMatchObject({ code: '22023' })
    expect(await as(student, 'select id from public.tb_coleta where id=$1', [r.id])).toEqual([])
    await stage(student, { ...infra, extra: { size: 'Médio' } })
    await finish(student, infra)
    expect(await as(student, 'select code,extra from public.tb_infraestrutura where id=$1', [infra.id])).toEqual([{ code: 'I1', extra: { size: 'Médio' } }])
  })
  it('exige autorização e consentimento e guarda as seis respostas temáticas sob o mesmo UUID', async () => {
    const r = { ...initialCollection(student, 'diagnostico', 10), campaignId: campaign, reading: fictitiousPosition(0),
      values: { interviewId: '01', date: '2026-12-01', respondent: 'Exemplo', collector: 'Aluno', consent: 'Sim', income: 100, people: 2, land: 'Não', debt: 'Sim' } }
    await expect(stage(student, { ...r, values: { ...r.values, consent: 'Não' } })).rejects.toMatchObject({ code: '42501' })
    await expect(stage(student, { ...r, fictitious: false })).rejects.toMatchObject({ code: '42501' })
    await stage(student, r)
    await finish(student, r)
    expect(await as(teacher, 'select id,answers from public.tb_diagnostico_psei where id=$1', [r.id])).toEqual([{ id: r.id, answers: { income: 100, people: 2 } }])
    expect(await as(teacher, 'select id,answers from public.tb_diagnostico_obgpt where id=$1', [r.id])).toEqual([{ id: r.id, answers: {} }])
    expect(await as(other, 'select id from public.tb_diagnostico_identificacao where id=$1', [r.id])).toEqual([])
    await expect(pg.transaction(async tx => {
      await tx.exec('set local role anon')
      await tx.exec('select * from public.tb_diagnostico_identificacao')
    })).rejects.toMatchObject({ code: '42501' })
  })
  it('exige os objetos privados, impede acesso de terceiros e recupera exclusão após falha parcial', async () => {
    const r = lot()
    const photoId = uuid()
    const path = [student, r.id, photoId + '.jpg'].join('/')
    r.photos = [{ id: photoId, path, caption: 'Foto teste', time: r.createdAt }]
    await stage(student, r)
    await expect(finish(student, r)).rejects.toMatchObject({ code: '22023' })
    await expect(as(other, "insert into storage.objects values ('geocoleta-fotos',$1)", [path])).rejects.toMatchObject({ code: '42501' })
    await as(student, "insert into storage.objects values ('geocoleta-fotos',$1)", [path])
    expect(await as(teacher, 'select name from storage.objects where name=$1', [path])).toEqual([])
    expect(await as(other, 'select name from storage.objects where name=$1', [path])).toEqual([])
    await finish(student, r)
    expect(await as(teacher, 'select name from storage.objects where name=$1', [path])).toEqual([{ name: path }])
    expect(await as(student, 'delete from storage.objects where name=$1 returning name', [path])).toEqual([])
    const deletion = uuid()
    expect(await as(student, "select public.gc_stage($1,$2,1,'{}',true,$3) as result", [r.id, deletion, student])).toEqual([{ result: { revision: 2, completed: false, obsolete: [path] } }])
    await expect(as(student, 'select public.gc_finish($1,$2)', [r.id, deletion])).rejects.toMatchObject({ code: '22023' })
    await as(student, 'delete from storage.objects where name=$1', [path])
    await as(student, 'select public.gc_finish($1,$2)', [r.id, deletion])
    expect(await as(student, 'select payload,deleted,completed from public.tb_coleta where id=$1', [r.id])).toEqual([{ payload: {}, deleted: true, completed: true }])
    expect(await as(teacher, 'select id from public.tb_coleta where id=$1', [r.id])).toEqual([])
  })
})
