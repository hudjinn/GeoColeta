type Column = readonly [key: string, label: string]

// O modelo deixa a coluna A livre, usa as linhas 1 e 3 para título e cabeçalhos,
// e relaciona as sete abas temáticas pela coluna ID.
export const interviewColumns: Column[][] = [
  [
    ['interviewId', 'ID'], ['date', 'Data'], ['respondent', 'Nome do entrevistado'],
    ['community', 'Comunidade/bairro'], ['municipality', 'Município'], ['territory', 'Território'],
    ['coordinates', 'Coordenada GPS'], ['collector', 'Entrevistador'], ['consent', 'Consentimento (sim/não)'],
  ],
  [
    ['interviewId', 'ID'], ['income', 'Renda mensal familiar (R$)'], ['people', 'Pessoas por família'],
    ['bolsa', 'Recebe Bolsa Família? (S/N)'], ['bpc', 'Recebe BPC*? (S/N)'],
    ['retirement', 'Recebe aposentadoria rural? (S/N)'], ['defeso', 'Recebe Seguro-Defeso? (S/N)'],
    ['water', 'Água encanada (S/N)'], ['sewage', 'Saneamento (S/N)'], ['garbage', 'Coleta de lixo (S/N)'],
    ['energy', 'Energia elétrica (S/N)'], ['lights', 'Iluminação pública (S/N)'], ['internet', 'Internet (S/N)'],
    ['mobile', 'Telefonia móvel (S/N)'], ['transport', 'Transporte público/comunitário (S/N)'],
    ['clinic', 'Posto de saúde (S/N)'], ['school', 'Escola (EF ou EM) (S/N)'],
  ],
  [
    ['interviewId', 'ID'], ['schoolYears', 'Escolaridade do adulto de referência (anos)'],
    ['youth', 'Jovens (14–24) na família'], ['dropout', 'Algum jovem evadiu? (S/N)'],
    ['dropReason', 'Motivo da evasão'], ['job1', 'Ocupação principal do adulto 1'],
    ['job2', 'Ocupação principal do adulto 2'], ['informal', 'Trabalho informal? (S/N)'],
    ['childLabor', 'Trabalho infantil? (S/N)'], ['triple', 'Mulher com jornada tripla de trabalho (S/N)'],
  ],
  [
    ['interviewId', 'ID'], ['land', 'Possui terra própria? (S/N)'], ['lease', 'Possui terra arrendada? (S/N)'],
    ['tools', 'Possui ferramentas/máquinas? (S/N)'], ['animals', 'Possui animais? (S/N)'],
    ['fishing', 'Possui equipamentos de pesca/extrativismo? (S/N)'], ['shop', 'Possui barraca/pequeno comércio? (S/N)'],
    ['credit', 'Acesso a crédito formal? (S/N)'], ['coop', 'Acesso a cooperativa de crédito? (S/N)'],
    ['loanShark', 'Recorre a agiota? (S/N)'], ['debt', 'Está endividado? (S/N)'],
    ['debtImpact', 'Impacto da dívida (alto/médio/baixo)'],
  ],
  [
    ['interviewId', 'ID'], ['culture', 'Quais ações culturais participa?'], ['frequency', 'Frequência (semanal/mensal/anual)'],
    ['participation', 'Quantas pessoas da família participam?'], ['leader', 'Existe grupo/liderança organizada? (S/N)'],
    ['valueCulture', 'Avalia a importância da cultura para a qualidade de vida? (S/N)'],
    ['youthCulture', 'Jovens da família participam? (S/N)'],
    ['traditionLost', 'Perda de alguma festa ou tradição nos últimos cinco anos? (S/N)'], ['lostName', 'Qual?'],
  ],
  [
    ['interviewId', 'ID'], ['food', 'Insegurança alimentar (não/leve/moderada/grave)'], ['malnutrition', 'Desnutrição na família? (S/N)'],
    ['sanitationDisease', 'Doença relacionada ao saneamento (S/N)'], ['domesticViolence', 'Violência doméstica (S/N)'],
    ['elderAbandonment', 'Abandono de idoso (S/N)'], ['substanceUse', 'Uso prejudicial de álcool/drogas (S/N)'],
    ['mentalAccess', 'Dificuldade de acesso à saúde mental (S/N)'], ['policyArrives', 'Qual política pública chega ao território?'],
    ['policyMissing', 'Qual não chega?'],
  ],
  [
    ['interviewId', 'ID'], ['problems', 'Principais problemas apontados'], ['strengths', 'Principais potencialidades'],
    ['suggestions', 'Sugestões da família/comunidade'], ['priorities', 'Ações prioritárias identificadas pelo entrevistador'],
  ],
]
export const bpcNote = '*Benefício de Prestação Continuada (BPC) é pago a idosos com 65 anos ou mais ou pessoas com deficiência de qualquer idade que comprovem baixa renda.'
