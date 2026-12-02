import { expect, test, type BrowserContext, type Page } from '@playwright/test'

const position = { latitude: -3.74, longitude: -38.52, accuracy: 6 }

async function allowLocation(context: BrowserContext) {
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation(position)
}

async function practice(page: Page) {
  await page.goto('./')
  await page.getByRole('link', { name: 'Entrar', exact: true }).click()
  await page.getByRole('button', { name: 'Praticar neste dispositivo' }).click()
  await expect(page.getByText('Prática local · coletas neste dispositivo')).toBeVisible()
}

async function identification(page: Page) {
  await page.getByLabel('Consentimento').selectOption('Sim')
  await page.getByLabel('Nome do entrevistado').fill('Pessoa de teste')
  await page.getByLabel('Entrevistador').fill('Aluno de teste')
  await expect(page.getByLabel('ID', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /coordenada fictícia/i })).toHaveCount(0)
  await page.getByRole('button', { name: 'Capturar posição', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Posição salva.' })).toBeVisible()
}

const pngFixture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAwAAAAICAIAAABChommAAAAFUlEQVR4nGM80JPAQAgwEVQx7BUBAPZfAbz8rkFcAAAAAElFTkSuQmCC', 'base64')

test('mapa usa imagens Sentinel-2 quando conectado e conserva a grade offline', async ({ page, context }) => {
  const tiles: string[] = []
  await context.route('https://tiles.maps.eox.at/**', route => {
    tiles.push(new URL(route.request().url()).pathname)
    return route.fulfill({ contentType: 'image/png', body: pngFixture, headers: { 'access-control-allow-origin': '*' } })
  })
  await practice(page)
  await page.getByRole('navigation').getByRole('link', { name: 'Mapa', exact: true }).click()
  const map = page.getByRole('region', { name: 'Mapa das coletas' })
  const credit = map.getByRole('link', { name: 'EOX::Maps' })
  await expect(credit).toBeVisible()
  await expect.poll(() => tiles.some(path => /s2cloudless-2025_3857\/default\/g\/\d+\/\d+\/\d+\.jpg$/.test(path))).toBe(true)
  await context.setOffline(true)
  await expect(credit).toBeHidden()
  await expect(map).toBeVisible()
})

test('lote com GPS, fotografia e reabertura offline sob o subdiretório configurado', async ({ page, context }) => {
  await allowLocation(context)
  await practice(page)
  await page.getByRole('button', { name: /Cadastro de lotes/ }).click()
  await expect(page.getByLabel('Identificador do lote')).toHaveCount(0)
  await page.getByLabel('Seu nome').fill('Estudante de teste')
  await page.getByLabel('Município').fill('Fortaleza')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.evaluate(() => navigator.serviceWorker.ready)
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await context.setOffline(true)
  await expect(page.getByText('Offline', { exact: true })).toBeVisible()
  const offsets = [[0, 0], [0, .0002], [.0002, .0002], [.0002, 0]]
  for (const [index, [lat, lon]] of offsets.entries()) {
    await context.setGeolocation({ ...position, latitude: position.latitude + lat, longitude: position.longitude + lon })
    await page.getByRole('button', { name: 'Marcar canto ' + (index + 1), exact: true }).click()
    await expect(page.getByText(index + 1 + (index === 0 ? ' canto marcado.' : ' cantos marcados.'))).toBeVisible()
  }
  await page.getByRole('button', { name: 'Fechar o lote' }).click()
  await expect(page.getByRole('heading', { name: 'Revisar o lote' })).toBeVisible()
  await page.getByLabel('Galeria').setInputFiles({ name: 'imagem-teste.png', mimeType: 'image/png', buffer: pngFixture })
  await expect(page.getByRole('img', { name: 'Fotografia da coleta' })).toBeVisible()
  await page.getByLabel('Legenda').fill('Legenda offline')
  await expect(page.getByLabel('Legenda')).toHaveValue('Legenda offline')
  await page.reload()
  await expect(page.getByLabel('Legenda')).toHaveValue('Legenda offline')
  await expect(page.getByRole('img', { name: 'Legenda offline' })).toBeVisible()
  await page.getByRole('button', { name: 'Concluir coleta' }).click()
  await expect(page.getByRole('heading', { name: 'Minhas coletas' })).toBeVisible()
  await page.getByText('Exportar coletas exibidas').click()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Baixar arquivo' }).click()
  expect((await downloading).suggestedFilename()).toMatch(/\.geojson$/)
})

test('coordenadas com permissão e estado de erro da geolocalização', async ({ page, context }) => {
  await allowLocation(context)
  await practice(page)
  await page.getByRole('button', { name: /Inventário de infraestrutura de praças/ }).click()
  await expect(page.getByLabel('Identificador do elemento')).toHaveCount(0)
  await page.getByRole('button', { name: 'Cadastrar praça' }).click()
  await page.getByLabel('Nome da praça').fill('Praça didática')
  await page.getByLabel('Município').fill('Fortaleza')
  await page.getByLabel('Bairro').fill('Centro')
  await page.getByRole('button', { name: 'Salvar praça' }).click()
  await page.getByLabel('Tipo de infraestrutura').selectOption({ label: 'Árvores' })
  await page.getByLabel('Seu nome').fill('Aluno de teste')
  await page.getByLabel('Estado de conservação').selectOption('Bom')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.getByRole('button', { name: 'Capturar posição', exact: true }).click()
  await expect(page.getByText(/Dentro da tolerância configurada/)).toBeVisible()
  await expect(page.getByText('-3.7400000°')).toBeHidden()
  await page.getByText('Opções e detalhes do GPS').click()
  await expect(page.getByText('-3.7400000°')).toBeVisible()
  await page.evaluate(() => {
    navigator.geolocation.getCurrentPosition = (_resolve, reject) => reject?.({ code: 1 } as GeolocationPositionError)
  })
  await page.getByRole('button', { name: 'Capturar posição novamente' }).click()
  await expect(page.getByText(/Permissão de localização negada/)).toBeVisible()
})

test('condicionais de infraestrutura e diagnóstico com consentimento', async ({ page, context }) => {
  await allowLocation(context)
  await practice(page)
  await page.getByRole('button', { name: /Inventário de infraestrutura de praças/ }).click()
  await page.getByLabel('Tipo de infraestrutura').selectOption({ label: 'Árvores' })
  await expect(page.getByLabel('Espécie, quando conhecida')).toBeHidden()
  await page.getByText('Detalhes de árvores').click()
  await expect(page.getByLabel('Espécie, quando conhecida')).toBeVisible()
  await page.getByLabel('Tipo de infraestrutura').selectOption({ label: 'Rampas de acesso' })
  await expect(page.getByLabel('Espécie, quando conhecida')).toHaveCount(0)
  await page.getByText('Detalhes de rampas de acesso').click()
  await expect(page.getByLabel('Piso tátil')).toBeVisible()
  await page.getByRole('link', { name: 'Início', exact: true }).click()
  await page.getByRole('button', { name: /Diagnóstico territorial/ }).click()
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page.getByRole('alert')).toContainText('Confirme o consentimento')
  await identification(page)
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page.getByRole('heading', { name: 'Família e serviços' })).toBeVisible()
  await expect(page.getByLabel('Recebe Bolsa Família?')).toBeHidden()
  await page.getByText('Perguntas complementares').click()
  await expect(page.getByLabel('Recebe Bolsa Família?')).toHaveValue('')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page.getByLabel('Motivo da evasão')).toHaveCount(0)
  await page.getByLabel('Algum jovem evadiu?').selectOption('Sim')
  await page.getByLabel('Motivo da evasão').fill('Resposta fictícia')
  await page.getByLabel('Algum jovem evadiu?').selectOption('Não')
  await expect(page.getByLabel('Motivo da evasão')).toHaveCount(0)
  await page.getByLabel('Algum jovem evadiu?').selectOption('Sim')
  await expect(page.getByLabel('Motivo da evasão')).toHaveValue('')
})

test('exporta XLSX em tela móvel pelo aplicativo estático', async ({ page, context }) => {
  await allowLocation(context)
  await page.setViewportSize({ width: 390, height: 844 })
  await practice(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: /Diagnóstico territorial/ }).click()
  await identification(page)
  for (let step = 2; step <= 7; step++) {
    await page.getByRole('button', { name: 'Continuar' }).click()
    await expect(page.getByText('Etapa ' + step + ' de 7', { exact: true })).toBeVisible()
  }
  await page.getByRole('button', { name: 'Concluir coleta' }).click()
  await expect(page.getByRole('heading', { name: 'Minhas coletas' })).toBeVisible()
  await page.getByLabel('Formulário').selectOption('diagnostico')
  await page.getByText('Exportar coletas exibidas').click()
  await page.getByLabel('Formato').selectOption('xlsx')
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Baixar arquivo' }).click()
  expect((await downloading).suggestedFilename()).toMatch(/\.xlsx$/)
})
