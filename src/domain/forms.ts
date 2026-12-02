import type { Category, Collection, Field } from './types'
import { polygon, validXY, xy } from './spatial'

export const yes = 'Sim'
export const no = 'Não'
export const binary = [yes, no, 'Não informado', 'Prefere não responder', 'Não se aplica']
export const conservation = ['Bom', 'Regular', 'Ruim', 'Inoperante', 'Não avaliado']
const field = (key: string, label: string, type: Field['type'] = 'text', required = false): Field => ({ key, label, type, required })
const select = (key: string, label: string, options: string[], required = false): Field => ({ key, label, type: 'select', options, required })
const bools = (pairs: [string, string][]) => pairs.map(([key, label]) => select(key, label, binary))
const text = (pairs: [string, string][], type?: Field['type']) => pairs.map(([key, label]) => field(key, label, type))
const when = (entry: Field, key: string): Field => ({ ...entry, when: key })
const condition = select('conservation', 'Estado de conservação', conservation, true)
const material = select('material', 'Material', ['Madeira', 'Concreto', 'Metal', 'Plástico', 'Outro'])

export const lotFields = [
  field('code', 'Identificador do lote', 'text', true), field('collector', 'Responsável pela coleta', 'text', true),
  field('municipality', 'Município', 'text', true), ...text([['district', 'Bairro ou comunidade'], ['street', 'Logradouro'], ['number', 'Número']]),
  field('date', 'Data do levantamento', 'date', true),
  select('use', 'Uso predominante', ['Residencial', 'Comercial', 'Institucional', 'Industrial', 'Misto', 'Terreno vazio', 'Outro']),
  select('occupation', 'Situação de ocupação', ['Ocupado', 'Desocupado', 'Em construção', 'Não avaliado', 'Outro']),
  field('notes', 'Observações', 'textarea'),
]
export const infraFields = [
  field('code', 'Identificador do elemento', 'text', true), field('collector', 'Responsável pela coleta', 'text', true),
  field('date', 'Data e horário', 'datetime-local', true), condition, field('notes', 'Observações', 'textarea'),
]
export const squareFields = [
  field('name', 'Nome da praça', 'text', true), field('municipality', 'Município', 'text', true), field('district', 'Bairro', 'text', true),
]
type CategorySeed = Omit<Category, 'id'>
export const categorySeeds: CategorySeed[] = [
  { code: 'arvore', label: 'Árvores', color: '#4ade80', fields: [
    field('species', 'Espécie, quando conhecida'),
    select('size', 'Porte', ['Pequeno', 'Médio', 'Grande']),
    select('health', 'Condição aparente', ['Saudável', 'Comprometida', 'Morta', 'Não avaliada']),
    ...bools([['damage', 'Danos visíveis'], ['conflict', 'Conflito aparente com infraestrutura'], ['maintenance', 'Necessidade aparente de manutenção']]),
  ] },
  { code: 'banco', label: 'Bancos e cadeiras', color: '#60a5fa', fields: [
    material, select('seat', 'Tipo', ['Individual', 'Coletivo']),
    ...bools([['back', 'Encosto'], ['arms', 'Apoio para braços'], ['maintenance', 'Necessidade de manutenção']]),
  ] },
  { code: 'rampa', label: 'Rampas de acesso', color: '#c084fc', fields: [
    field('material', 'Material'), ...bools([['rail', 'Corrimão'], ['tactile', 'Piso tátil'], ['obstacles', 'Obstáculos']]),
    field('access', 'Condição aparente de acessibilidade'), field('rampNotes', 'Observações da rampa', 'textarea'),
  ] },
  { code: 'iluminacao', label: 'Iluminação pública', color: '#facc15', fields: [
    select('fixture', 'Tipo', ['Poste', 'Luminária baixa', 'Refletor', 'Outro']),
    select('technology', 'Tecnologia', ['LED', 'Convencional', 'Não identificada']),
    select('operation', 'Situação', ['Funcionando', 'Não funcionando', 'Não verificada']),
    ...bools([['maintenance', 'Necessidade de manutenção']]),
  ] },
  { code: 'outro', label: 'Outros', color: '#94a3b8', fields: [field('description', 'Descrição')] },
]
export const categories: Category[] = categorySeeds.map((item, i) => ({
  ...item, id: '00000000-0000-4000-8000-00000000000' + (i + 1),
}))
export const interview = [
  { code: 'ID', title: 'Identificação', fields: [
    field('interviewId', 'ID', 'text', true), field('date', 'Data', 'date', true),
    field('respondent', 'Nome do entrevistado', 'text', true),
    ...text([['community', 'Comunidade/bairro'], ['municipality', 'Município'], ['territory', 'Território']]),
    field('collector', 'Entrevistador', 'text', true), select('consent', 'Consentimento', binary, true),
  ] },
  { code: 'PSEI', title: 'Perfil socioeconômico e infraestrutura', fields: [
    { ...field('income', 'Renda mensal familiar em reais', 'number'), step: '0.01' }, field('people', 'Número de pessoas por família', 'number'),
    ...bools([['bolsa', 'Recebe Bolsa Família?'], ['bpc', 'Recebe BPC?'], ['retirement', 'Recebe aposentadoria rural?'], ['defeso', 'Recebe Seguro-Defeso?'],
      ['water', 'Água encanada'], ['sewage', 'Saneamento'], ['garbage', 'Coleta de lixo'], ['energy', 'Energia elétrica'],
      ['lights', 'Iluminação pública'], ['internet', 'Internet'], ['mobile', 'Telefonia móvel'], ['transport', 'Transporte público/comunitário'],
      ['clinic', 'Posto de saúde'], ['school', 'Escola de ensino fundamental ou médio']]),
  ] },
  { code: 'E&T', title: 'Escolaridade e trabalho', fields: [
    ...text([['schoolYears', 'Escolaridade do adulto de referência, em anos'], ['youth', 'Quantidade de jovens de 14 a 24 anos na família']], 'number'),
    ...bools([['dropout', 'Algum jovem evadiu?']]), when(field('dropReason', 'Motivo da evasão'), 'dropout'),
    ...text([['job1', 'Ocupação principal do adulto 1'], ['job2', 'Ocupação principal do adulto 2']]),
    ...bools([['informal', 'Trabalho informal?'], ['childLabor', 'Trabalho infantil?'], ['triple', 'Mulher com jornada tripla de trabalho?']]),
  ] },
  { code: 'AP&E', title: 'Ações produtivas e endividamento', fields: [
    ...bools([['land', 'Possui terra própria?'], ['lease', 'Possui terra arrendada?'], ['tools', 'Possui ferramentas ou máquinas?'],
      ['animals', 'Possui animais?'], ['fishing', 'Possui equipamentos de pesca ou extrativismo?'], ['shop', 'Possui barraca ou pequeno comércio?'],
      ['credit', 'Acesso a crédito formal?'], ['coop', 'Acesso a cooperativa de crédito?'], ['loanShark', 'Recorre a agiota?'], ['debt', 'Está endividado?']]),
    when(select('debtImpact', 'Impacto da dívida', ['Alto', 'Médio', 'Baixo']), 'debt'),
  ] },
  { code: 'AC&P', title: 'Ações culturais e participação', fields: [
    field('culture', 'Quais ações culturais participa?', 'textarea'), select('frequency', 'Frequência', ['Semanal', 'Mensal', 'Anual']),
    field('participation', 'Quantas pessoas da família participam?', 'number'),
    ...bools([['leader', 'Existe grupo ou liderança organizada?'], ['valueCulture', 'Avalia a importância da cultura para a qualidade de vida?'],
      ['youthCulture', 'Jovens da família participam?'], ['traditionLost', 'Perda de alguma festa ou tradição nos últimos cinco anos?']]),
    when(field('lostName', 'Qual festa ou tradição foi perdida?'), 'traditionLost'),
  ] },
  { code: 'V&AS', title: 'Vulnerabilidades e acesso a serviços', fields: [
    select('food', 'Insegurança alimentar', ['Não', 'Leve', 'Moderada', 'Grave']),
    ...bools([['malnutrition', 'Desnutrição na família?'], ['sanitationDisease', 'Doença relacionada ao saneamento?'],
      ['domesticViolence', 'Violência doméstica?'], ['elderAbandonment', 'Abandono de idoso?'],
      ['substanceUse', 'Uso prejudicial de álcool ou drogas?'], ['mentalAccess', 'Dificuldade de acesso à saúde mental?']]),
    ...text([['policyArrives', 'Qual política pública chega ao território?'], ['policyMissing', 'Qual política pública não chega?']], 'textarea'),
  ] },
  { code: 'OBG&PT', title: 'Observações gerais e plano de trabalho', fields: text([
    ['problems', 'Principais problemas apontados'], ['strengths', 'Principais potencialidades'],
    ['suggestions', 'Sugestões da família/comunidade'], ['priorities', 'Ações prioritárias identificadas pelo entrevistador'],
  ], 'textarea') },
]
export function validateCollection(c: Collection) {
  const fields = c.kind === 'lote' ? lotFields : c.kind === 'infra' ? infraFields : interview[0].fields
  const missing = fields.filter(f => f.required && !String(c.values[f.key] ?? '').trim())
  if (missing.length) throw new Error('Preencha os campos obrigatórios: ' + missing.map(f => f.label).join(', ') + '.')
  if (c.kind === 'lote') {
    polygon(c.vertices)
    if (c.geometry?.type !== 'Polygon') throw new Error('Finalize o polígono antes de concluir a coleta.')
  } else {
    if (c.kind === 'infra' && (!c.square || !c.values.category)) throw new Error('Selecione uma praça e um tipo de infraestrutura.')
    if (c.kind === 'diagnostico' && c.values.consent !== yes) throw new Error('A conclusão exige consentimento afirmativo.')
    if (!c.reading || !validXY(xy(c.reading))) throw new Error('Capture uma coordenada válida.')
  }
}

export function quality(c: Collection) {
  const readings = c.kind === 'lote' ? c.vertices : c.reading ? [c.reading] : []
  const known = readings.flatMap(r => r.accuracy === null ? [] : [r.accuracy])
  return {
    above: known.filter(n => n > c.tolerance).length,
    unknown: readings.length - known.length,
    average: known.length ? known.reduce((a, b) => a + b, 0) / known.length : null,
    maximum: known.length ? Math.max(...known) : null,
  }
}
