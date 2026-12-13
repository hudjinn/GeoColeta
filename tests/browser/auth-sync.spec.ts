import { expect, test } from '@playwright/test'

const student = '2d0ae43d-14fd-46ef-a451-fc1473a1401d'
const another = '5752be7a-923c-4ce9-a8cf-a1bd989af01b'
const teacher = '8e141bfa-b4c9-4010-bbf4-ab8f5095b15a'
const classCampaign = { id: '11111111-11aa-4111-8111-111111111111', name: 'Campanha da turma', owner_id: teacher,
  tolerance: 15, training: true, real_authorized: false, archived_at: null }
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAwAAAAICAIAAABChommAAAAFUlEQVR4nGM80JPAQAgwEVQx7BUBAPZfAbz8rkFcAAAAAElFTkSuQmCC', 'base64')

function session(id: string, email: string, fullName?: string) {
  const expires = Math.floor(Date.now() / 1000) + 3600
  const base64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const user = { id, email, role: 'authenticated', aud: 'authenticated', user_metadata: { full_name: fullName }, app_metadata: {}, created_at: new Date().toISOString() }
  return { user, access_token: base64({ alg: 'HS256', typ: 'JWT' }) + '.' + base64({ sub: id, exp: expires }) + '.cWE',
    expires_in: 3600, expires_at: expires, refresh_token: 'geocoleta-refresh-local', token_type: 'bearer' }
}

for (const mode of ['link', 'código']) test('recupera a senha por ' + mode + ' e confirma a alteração', async ({ page, context }) => {
  const email = 'aluno@example.test'
  const updated: string[] = []
  let callback = ''
  await context.route('https://geocoleta-qa.example/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const reply = (body: unknown, status = 200) => route.fulfill({
      status, contentType: 'application/json', ...(status === 204 ? {} : { body: JSON.stringify(body) }),
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
        'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*' },
    })
    if (request.method() === 'OPTIONS') return reply(null, 204)
    if (url.pathname.endsWith('/recover')) {
      expect(request.postDataJSON()).toMatchObject({ email, code_challenge: expect.any(String) })
      const redirect = new URL(url.searchParams.get('redirect_to')!)
      expect(redirect.pathname).toBe(new URL(page.url()).pathname)
      redirect.searchParams.set('code', 'codigo-de-teste')
      callback = redirect.href
      return reply({})
    }
    if (url.pathname.endsWith('/token')) {
      expect(url.searchParams.get('grant_type')).toBe('pkce')
      expect(request.postDataJSON()).toMatchObject({ auth_code: 'codigo-de-teste', code_verifier: expect.any(String) })
      return reply(session(student, email, 'Aluno Sobrenome'))
    }
    if (url.pathname.endsWith('/verify')) {
      expect(request.postDataJSON()).toMatchObject({ email, token: '831520', type: 'recovery' })
      return reply(session(student, email, 'Aluno Sobrenome'))
    }
    if (url.pathname.endsWith('/user') && request.method() === 'PUT') {
      updated.push(request.postDataJSON().password)
      return reply(session(student, email, 'Aluno Sobrenome').user)
    }
    return reply([])
  })
  await page.goto('./')
  await page.getByRole('link', { name: 'Entrar', exact: true }).click()
  await page.getByRole('button', { name: 'Esqueci a senha' }).click()
  await page.getByLabel('E-mail').fill(email)
  if (mode === 'link') {
    await page.getByRole('button', { name: 'Enviar link de recuperação' }).click()
    await expect(page.getByText(/Se o endereço estiver cadastrado/)).toBeVisible()
    await page.goto(callback)
  } else {
    await page.getByRole('button', { name: 'Tenho um código do professor' }).click()
    await page.getByLabel('Código de recuperação').fill('831520')
    await page.getByRole('button', { name: 'Validar código' }).click()
  }
  await expect(page.getByRole('heading', { name: 'Definir nova senha' })).toBeVisible()
  expect(new URL(page.url()).searchParams.has('code')).toBe(false)
  await page.reload()
  await page.getByLabel('Nova senha', { exact: true }).fill('Nova-senha-2026')
  await page.getByLabel('Confirme a nova senha').fill('senha-diferente')
  await page.getByRole('button', { name: 'Salvar nova senha' }).click()
  await expect(page.getByRole('alert')).toHaveText('As senhas precisam ser iguais.')
  expect(updated).toEqual([])
  await page.getByLabel('Confirme a nova senha').fill('Nova-senha-2026')
  await page.getByRole('button', { name: 'Salvar nova senha' }).click()
  await expect(page.getByText('Senha atualizada.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Módulos de coleta' })).toBeVisible()
  expect(updated).toEqual(['Nova-senha-2026'])
})

test('envia uma coleta feita antes do cadastro com a foto para a nova conta', async ({ page, context }) => {
  let stage: { p_actor: string; p_payload: { campaignId: string | null; photos: { path: string }[] } } | undefined
  let uploaded = ''
  await context.route('https://geocoleta-qa.example/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const reply = (body: unknown, status = 200) => route.fulfill({
      status, contentType: 'application/json', ...(status === 204 ? {} : { body: JSON.stringify(body) }),
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*' },
    })
    if (request.method() === 'OPTIONS') return reply(null, 204)
    if (path.endsWith('/gc_signup_code_enabled')) return reply(true)
    if (path === '/auth/v1/signup') return reply(session(student, 'aluno@example.test', 'Aluno Sobrenome'))
    if (path.endsWith('/gc_stage')) {
      stage = request.postDataJSON()
      return reply({ revision: 1, completed: false, obsolete: [] })
    }
    if (path.startsWith('/storage/v1/object/geocoleta-fotos/')) {
      uploaded = path.split('/geocoleta-fotos/')[1]
      return reply({ Key: path })
    }
    if (path.endsWith('/gc_finish')) return reply(null, 204)
    return reply([])
  })
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: -3.74, longitude: -38.52, accuracy: 8 })
  await page.goto('./')
  await page.getByRole('link', { name: 'Entrar', exact: true }).click()
  await page.getByRole('button', { name: 'Praticar neste dispositivo' }).click()
  await page.getByRole('button', { name: /Inventário de infraestrutura de praças/ }).click()
  await page.getByRole('button', { name: 'Cadastrar praça' }).click()
  await page.getByLabel('Nome da praça').fill('Praça local')
  await page.getByLabel('Município').fill('Fortaleza')
  await page.getByLabel('Bairro').fill('Centro')
  await page.getByRole('button', { name: 'Salvar praça' }).click()
  await page.getByLabel('Tipo de infraestrutura').selectOption({ label: 'Lixeira' })
  await page.getByLabel('Estado de conservação').selectOption('Bom')
  await page.getByRole('button', { name: 'Capturar posição', exact: true }).click()
  await expect(page.getByText(/Posição salva/)).toBeVisible()
  await page.getByLabel('Galeria').setInputFiles({ name: 'praca.png', mimeType: 'image/png', buffer: png })
  await expect(page.getByRole('img', { name: 'Fotografia da coleta' })).toBeVisible()
  await page.getByRole('button', { name: 'Salvar e encerrar' }).click()
  expect(stage).toBeUndefined()
  await page.getByRole('button', { name: 'Entrar para enviar coletas' }).click()
  await page.getByRole('button', { name: 'Criar conta', exact: true }).click()
  await page.getByLabel('Nome completo').fill('Aluno Sobrenome')
  await page.getByLabel('E-mail').fill('aluno@example.test')
  await page.getByLabel('Senha', { exact: true }).fill('somente-teste')
  await page.getByLabel('Código do professor').fill('codigo-teste')
  await page.getByRole('button', { name: 'Criar conta de aluno' }).click()
  await page.getByRole('button', { name: 'Enviar coletas locais' }).click()
  await expect(page.getByRole('heading', { name: 'Fila vazia' })).toBeVisible()
  await page.getByRole('link', { name: 'Minhas coletas', exact: true }).click()
  await expect(page.getByRole('button', { name: /Praça local.*Coleta individual.*Sincronizado/ })).toBeVisible()
  expect(stage).toMatchObject({ p_actor: student, p_payload: { campaignId: null, photos: [{ path: uploaded }] } })
  expect(uploaded).toContain(student)
  await expect(page.getByRole('button', { name: 'Enviar coletas locais' })).toHaveCount(0)
})

test('retoma o envio com foto, envia coletas individuais em lote e isola contas', async ({ page, context }) => {
  let staged = 0
  let uploads = 0
  let finished = false
  const versions = new Map<string, { owner: string; mutation: string; payload: { campaignId: string | null }; revision: number }>()
  await context.route('https://geocoleta-qa.example/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const reply = (body: unknown, status = 200) => route.fulfill({
      status, contentType: 'application/json', ...(status === 204 ? {} : { body: JSON.stringify(body) }),
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*' },
    })
    if (request.method() === 'OPTIONS') return reply(null, 204)
    if (path === '/auth/v1/token') {
      const { email } = request.postDataJSON()
      return reply(session(email.startsWith('aluno') ? student : email.startsWith('professor') ? teacher : another, email))
    }
    if (path === '/auth/v1/logout') return reply(null, 204)
    if (path === '/auth/v1/user' && request.method() === 'PUT') {
      return reply(session(student, 'aluno@example.test', request.postDataJSON().data.full_name).user)
    }
    const query = new URL(request.url()).searchParams
    if (path.endsWith('/tb_perfil_usuario')) return reply([{ role: query.get('id') === 'eq.' + teacher ? 'professor' : 'aluno' }])
    if (path.endsWith('/tb_campanha')) return reply([classCampaign, { ...classCampaign, id: another, name: 'Outra campanha de treinamento' }])
    if (path.endsWith('/gc_campaign_collectors')) return reply({ code: '57014', message: 'Consulta de nomes indisponível' }, 500)
    if (path.endsWith('/gc_stage')) {
      const { p_id, p_actor, p_mutation, p_payload, p_revision } = request.postDataJSON()
      staged++
      const existing = versions.get(p_id)
      if (existing && existing.mutation === p_mutation) return reply({ revision: existing.revision, completed: finished, obsolete: [] })
      if (existing && (!finished || existing.revision !== p_revision)) return reply({ code: 'GC409', message: 'Mutação inesperada' }, 409)
      const revision = p_revision + 1
      finished = false
      versions.set(p_id, { owner: p_actor, mutation: p_mutation, payload: p_payload, revision })
      return reply({ revision, completed: false, obsolete: [] })
    }
    if (path.endsWith('/gc_finish')) {
      finished = uploads > 1
      return finished ? reply(null, 204) : reply({ message: 'Fotografia pendente' }, 400)
    }
    if (path.startsWith('/storage/v1/object/geocoleta-fotos/')) {
      uploads++
      return uploads === 1 ? reply({ message: 'Falha de envio do objeto', statusCode: '503' }, 503) : reply({ Key: path })
    }
    if (path.endsWith('/tb_coleta')) {
      const owner = query.get('owner_id')?.slice(3)
      const campaignId = query.get('campaign_id')?.slice(3)
      return reply(finished ? [...versions].filter(([, v]) => owner ? v.owner === owner : v.payload.campaignId === campaignId).map(([id, v]) => ({
        id, owner_id: v.owner, payload: v.payload, revision: v.revision, completed: true, deleted: false,
      })) : [])
    }
    return reply([])
  })

  const signIn = async (email: string) => {
    await page.getByRole('link', { name: 'Entrar', exact: true }).click()
    await page.getByLabel('E-mail').fill(email)
    await page.getByLabel('Senha').fill('somente-teste')
    await page.getByRole('button', { name: 'Entrar', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Módulos de coleta' })).toBeVisible()
  }
  await page.goto('./')
  await signIn('aluno@example.test')
  await page.getByRole('navigation').getByRole('link', { name: 'Configurações' }).click()
  await expect(page.getByText('aluno@example.test')).toHaveCount(0)
  await page.getByLabel('Nome completo').fill('Aluno Sobrenome')
  await page.getByRole('button', { name: 'Salvar nome' }).click()
  await expect(page.getByText('Nome salvo.')).toBeVisible()
  await expect(page.getByLabel('Disponibilizar coordenadas fictícias')).toHaveCount(0)
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: -3.74, longitude: -38.52, accuracy: 9 })
  await page.getByRole('link', { name: 'Início', exact: true }).click()
  await page.getByRole('button', { name: /Diagnóstico territorial/ }).click()
  await expect(page.getByLabel('Campanha')).toHaveValue('')
  await page.getByRole('combobox', { name: 'Campanha' }).selectOption({ label: 'Outra campanha de treinamento' })
  await page.getByRole('combobox', { name: 'Campanha' }).selectOption(classCampaign.id)
  await page.getByLabel('Campanha').selectOption('individual')
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await context.setOffline(true)
  await page.getByLabel('Consentimento').selectOption('Sim')
  await page.getByLabel('Nome do entrevistado').fill('Pessoa fictícia')
  await expect(page.getByLabel('Entrevistador')).toHaveCount(0)
  await page.getByRole('button', { name: 'Capturar posição', exact: true }).click()
  await expect(page.getByText(/Posição salva/)).toBeVisible()
  for (let step = 2; step <= 7; step++) {
    await page.getByRole('button', { name: 'Continuar' }).click()
    await expect(page.getByText('Etapa ' + step + ' de 7', { exact: true })).toBeVisible()
  }
  await page.getByLabel('Galeria').setInputFiles({ name: 'contexto.png', mimeType: 'image/png', buffer: png })
  await expect(page.getByRole('img', { name: 'Fotografia da coleta' })).toBeVisible()
  await page.getByRole('button', { name: 'Concluir coleta' }).click()
  await expect(page.getByRole('button', { name: /Aguardando sincronização/ })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: /Aguardando sincronização/ })).toBeVisible()
  expect(staged).toBe(0)

  await context.setOffline(false)
  await expect(page.getByRole('button', { name: /Erro na sincronização/ })).toBeVisible()
  expect(finished).toBe(false)
  await page.getByRole('link', { name: 'Sincronização', exact: true }).click()
  await page.getByRole('button', { name: 'Sincronizar agora' }).click()
  await expect(page.getByRole('heading', { name: 'Fila vazia' })).toBeVisible()
  expect([staged, uploads, versions.size, finished]).toEqual([2, 2, 1, true])
  const [id, stored] = [...versions][0]
  expect(stored.owner).toBe(student)
  expect(stored.payload).toMatchObject({ values: { interviewId: id, collector: 'Aluno Sobrenome' }, reading: { method: 'gps', latitude: -3.74, longitude: -38.52 } })
  expect(JSON.stringify(stored.payload)).not.toContain('aluno@example.test')
  expect(stored.payload.campaignId).toBeNull()

  const second = '6d7d0359-da2d-494b-8842-dece845483e2'
  const outside = '70a9ca05-c017-4852-a3b3-fc10898b9dba'
  const day = new Date().toLocaleDateString('sv-SE')
  for (const [key, date] of [[second, day], [outside, '2020-01-01']]) {
    const payload = { ...stored.payload, id: key, photos: [], values: { interviewId: key, date, collector: 'Aluno Sobrenome' } }
    versions.set(key, { ...stored, mutation: key, payload })
  }
  await page.getByRole('button', { name: 'Sincronizar agora' }).click()
  await expect(page.getByRole('button', { name: 'Sincronizar agora' })).toBeEnabled()
  await page.getByRole('link', { name: 'Minhas coletas', exact: true }).click()
  await expect(page.getByRole('button', { name: /Coleta individual.*Sincronizado/ })).toHaveCount(3)
  await page.getByLabel('Data da coleta').fill(day)
  await page.getByText('Enviar coletas em lote', { exact: true }).click()
  await page.getByRole('combobox', { name: 'Campanha para envio em lote' }).selectOption(classCampaign.id)
  await page.getByRole('button', { name: 'Enviar 2 coletas' }).click()
  await expect(page.getByText(/2 coletas entraram na fila/)).toBeVisible()
  await expect(page.getByRole('button', { name: /Campanha da turma.*Sincronizado/ })).toHaveCount(2)
  expect(versions.size).toBe(3)
  expect(versions.get(id)).toMatchObject({ revision: 2, payload: { campaignId: classCampaign.id, tolerance: 15, photos: [{ path: expect.any(String) }] } })
  expect(versions.get(second)).toMatchObject({ revision: 2, payload: { campaignId: classCampaign.id } })
  expect(versions.get(outside)).toMatchObject({ revision: 1, payload: { campaignId: null } })

  await page.getByRole('navigation').getByRole('link', { name: 'Configurações' }).click()
  await page.getByRole('button', { name: 'Sair da conta' }).click()
  await signIn('segunda@example.test')
  await page.getByRole('link', { name: 'Minhas coletas', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Nenhuma coleta para exibir' })).toBeVisible()
  await page.getByRole('navigation').getByRole('link', { name: 'Configurações' }).click()
  await page.getByRole('button', { name: 'Sair da conta' }).click()
  await signIn('professor@example.test')
  await page.getByRole('link', { name: 'Área do professor' }).click()
  const delivery = page.getByRole('button', { name: /Aluno Sobrenome.*Recebido/ })
  await expect(delivery).toHaveCount(2)
  await delivery.first().click()
  await expect(page.getByText('Responsável pela coleta')).toBeVisible()
})


test('professor cria, edita, arquiva, reativa e exclui campanhas', async ({ page, context }) => {
  const ownId = '11111111-11aa-4111-8111-111111111111'
  const joinedId = '22222222-22aa-4222-8222-222222222222'
  const campaigns = new Map([
    [joinedId, { id: joinedId, name: 'Campanha de outro professor', owner_id: another, tolerance: 10, training: true, real_authorized: false, archived_at: null as string | null }],
  ])
  await context.addInitScript(() => {
    let copied = ''
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text: string) => { copied = text }, readText: async () => copied },
    })
  })
  await context.route('https://geocoleta-qa.example/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const reply = (body: unknown, status = 200) => route.fulfill({
      status, contentType: 'application/json', ...(status === 204 ? {} : { body: JSON.stringify(body) }),
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*' },
    })
    if (request.method() === 'OPTIONS') return reply(null, 204)
    if (path === '/auth/v1/token') return reply(session(student, 'professor@example.test'))
    if (path.endsWith('/tb_perfil_usuario')) return reply([{ role: 'professor' }])
    if (path.endsWith('/tb_campanha')) return reply([...campaigns.values()])
    if (path.endsWith('/gc_signup_code')) return reply({ code: 'a1b2c3d4e5f6a7b8c9d0e1f2', expires_at: new Date(Date.now() + 3600000).toISOString() })
    if (path.endsWith('/gc_project_students')) return reply([{ student_id: teacher, full_name: 'Aluna sem campanha' }])
    if (path.endsWith('/gc_project_recovery_allowed')) return reply(true)
    if (path.endsWith('/gc_campaign_recovery_students')) {
      expect(request.postDataJSON()).toEqual({ p_campaign_id: ownId })
      return reply([{ student_id: another, full_name: 'Aluna Sobrenome' }])
    }
    if (path.endsWith('/recuperar-aluno')) {
      if (!request.postDataJSON().campaignId) {
        expect(request.postDataJSON()).toEqual({ studentId: teacher })
        return reply({ code: '619307' })
      }
      expect(request.postDataJSON()).toEqual({ campaignId: ownId, studentId: another })
      return reply({ code: '831520' })
    }
    if (path.endsWith('/gc_campaign_create')) {
      const { p_name, p_tolerance, p_training } = request.postDataJSON()
      campaigns.set(ownId, { id: ownId, owner_id: student, name: p_name, tolerance: p_tolerance, training: p_training, real_authorized: false, archived_at: null })
      return reply(ownId)
    }
    if (path.endsWith('/gc_campaign_update')) {
      const { p_id, p_name, p_tolerance, p_training } = request.postDataJSON()
      Object.assign(campaigns.get(p_id)!, { name: p_name, tolerance: p_tolerance, training: p_training })
      return reply(null, 204)
    }
    if (path.endsWith('/gc_campaign_archive')) {
      const { p_id, p_archived } = request.postDataJSON()
      campaigns.get(p_id)!.archived_at = p_archived ? new Date().toISOString() : null
      return reply(null, 204)
    }
    if (path.endsWith('/gc_campaign_delete')) {
      campaigns.delete(request.postDataJSON().p_id)
      return reply(null, 204)
    }
    return reply([])
  })
  await page.goto('./')
  await page.getByRole('link', { name: 'Entrar', exact: true }).click()
  await page.getByLabel('E-mail').fill('professor@example.test')
  await page.getByLabel('Senha').fill('somente-teste')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await page.getByRole('link', { name: 'Área do professor' }).click()
  await page.getByRole('button', { name: 'Consultar alunos cadastrados' }).click()
  await expect(page.getByText(/Aluna sem campanha/)).toBeVisible()
  const projectReset = page.getByRole('button', { name: 'Resetar senha de Aluna sem campanha' })
  await projectReset.click()
  await page.getByRole('button', { name: 'Gerar código de recuperação' }).click()
  await expect(page.getByLabel('Código de recuperação')).toHaveValue('619307')
  await projectReset.click()

  await page.getByRole('button', { name: 'Gerar código de cadastro' }).click()
  await expect(page.getByLabel('Código de cadastro')).toHaveValue('a1b2c3-d4e5f6-a7b8c9-d0e1f2')
  await page.getByRole('button', { name: 'Copiar código' }).click()
  await expect(page.getByText('Código copiado.', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('a1b2c3-d4e5f6-a7b8c9-d0e1f2')

  await expect(page.getByText('Campanha de outro professor')).toHaveCount(0)
  await page.getByRole('button', { name: 'Nova campanha' }).click()
  await page.getByLabel('Nome', { exact: true }).fill('Visita ao bairro')
  await page.getByRole('button', { name: 'Criar campanha' }).click()
  await expect(page.getByRole('button', { name: /Visita ao bairro/ })).toBeVisible()
  await expect(page.getByLabel('Código para os alunos')).toHaveCount(0)
  await page.getByRole('button', { name: 'Carregar alunos da campanha' }).click()
  await page.getByRole('combobox', { name: 'Aluno', exact: true }).selectOption(another)
  await page.getByRole('button', { name: 'Gerar código de recuperação' }).click()
  await expect(page.getByLabel('Código de recuperação')).toHaveValue('831520')
  await page.getByRole('button', { name: 'Editar campanha' }).click()
  await page.getByLabel('Nome', { exact: true }).fill('Visita à praça')
  await page.getByLabel('Tolerância').selectOption('15')
  await page.getByRole('button', { name: 'Salvar alterações' }).click()
  await expect(page.getByRole('button', { name: /Visita à praça.*15 m/ })).toBeVisible()

  await page.getByRole('button', { name: 'Arquivar', exact: true }).click()
  await page.getByRole('button', { name: 'Confirmar arquivamento' }).click()
  await expect(page.getByRole('button', { name: /Visita à praça.*Arquivada/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Carregar alunos da campanha' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Reativar' }).click()
  await expect(page.getByRole('button', { name: 'Carregar alunos da campanha' })).toBeVisible()
  await page.getByRole('button', { name: 'Excluir campanha' }).click()
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.getByRole('button', { name: /Visita à praça/ })).toBeVisible()
  await page.getByRole('button', { name: 'Excluir campanha' }).click()
  await page.getByRole('button', { name: 'Confirmar exclusão' }).click()
  await expect(page.getByText('Você ainda não tem campanhas.')).toBeVisible()
})

test('cadastro exige o código e entra direto com a sessão retornada pelo Supabase', async ({ page, context }) => {
  const correct = 'a1b2c3-d4e5f6-a7b8c9-d0e1f2'
  const submitted: string[] = []
  let migrationApplied = false
  await context.route('https://geocoleta-qa.example/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const reply = (body: unknown, status = 200) => route.fulfill({
      status, contentType: 'application/json', ...(status === 204 ? {} : { body: JSON.stringify(body) }),
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*' },
    })
    if (request.method() === 'OPTIONS') return reply(null, 204)
    if (path.endsWith('/gc_signup_code_enabled')) {
      return migrationApplied ? reply(true) : reply({ code: 'PGRST202', message: 'Função ainda indisponível.' }, 404)
    }
    if (path === '/auth/v1/signup') {
      const { email, data } = request.postDataJSON()
      const code = data.geocoleta_signup_code
      submitted.push(code)
      expect(data.full_name).toBe('Aluno Sobrenome')
      return code === correct ? reply(session(student, email, data.full_name)) :
        reply({ msg: 'Código de cadastro inválido ou expirado.', code: 'hook_rejected' }, 400)
    }
    if (path.endsWith('/tb_perfil_usuario')) return reply([{ role: 'aluno' }])
    return reply([])
  })
  await page.goto('./')
  await page.getByRole('link', { name: 'Entrar', exact: true }).click()
  await page.getByRole('button', { name: 'Criar conta', exact: true }).click()
  await page.getByLabel('Nome completo').fill('Aluno Sobrenome')
  await page.getByLabel('E-mail').fill('aluno@example.test')
  await page.getByLabel('Senha').fill('somente-teste')
  const submit = page.getByRole('button', { name: 'Criar conta de aluno' })
  await expect(submit).toBeEnabled()
  await expect(page.getByLabel('Código do professor')).toHaveCount(0)

  await page.getByRole('button', { name: 'Já tenho conta' }).click()
  migrationApplied = true
  await page.getByRole('button', { name: 'Criar conta', exact: true }).click()
  await expect(page.getByLabel('Código do professor')).toBeVisible()
  await expect(submit).toBeDisabled()
  await page.getByLabel('Código do professor').fill('codigo-vencido')
  await submit.click()
  await expect(page.getByText('Código de cadastro inválido ou expirado.')).toBeVisible()
  await page.getByLabel('Código do professor').fill(correct)
  await submit.click()
  await expect(page.getByRole('heading', { name: 'Módulos de coleta' })).toBeVisible()
  expect(submitted).toEqual(['codigo-vencido', correct])
})
