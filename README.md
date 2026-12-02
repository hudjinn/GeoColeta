# GeoColeta

PWA em português brasileiro para as atividades práticas de Coleta de Coordenadas Geográficas em Campo e Validação Espacial. O frontend estático usa React, TypeScript, Vite e OpenLayers. Coletas e fotografias são gravadas no IndexedDB antes do envio ao Supabase.

## Início rápido

Requisitos locais de desenvolvimento — Node.js 22.12 ou superior e npm.

```bash
npm ci
npm run dev
```

Abra o endereço exibido pelo Vite. Para experimentar os formulários sem Supabase, escolha **Entrar → Entrar na demonstração**. Em **Configurações → Carregar exemplos fictícios**, são criados um lote, uma árvore de praça e uma entrevista. É possível navegar, filtrar e exportar os exemplos no dispositivo. Para testar a instalação e a abertura offline, use o build de produção.

```bash
npm run build
npm run preview
```

Copie [`.env.example`](.env.example) para `.env.local` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` com os dados do seu projeto. Reinicie o Vite ou recompile o site após alterar as variáveis. As instruções completas estão em [Configuração do Supabase](docs/supabase.md) e [Publicação no GitHub Pages](docs/github-pages.md).

## Atividades e recursos

| Área | Fluxo |
| --- | --- |
| Cadastro de lotes | Identificação, captura ou digitação de vértices, revisão da sequência, fechamento validado, área e perímetro geodésicos, tabela de coordenadas e fotos. |
| Inventário de praças | Cadastro e reutilização de praças, campanha, ponto por elemento, atributos por categoria, conservação, fotos, mapa com agrupamento, legenda e filtros. |
| Diagnóstico territorial | Sete etapas com salvamento automático, confirmação de consentimento, perguntas condicionais, respostas auxiliares e entrevista fictícia por padrão. |
| Captura | Leitura única e acompanhamento do dispositivo, horário, altitude e incerteza quando disponíveis, observações, histórico, círculo de incerteza, cinco leituras e dispersão experimental. |
| Minhas coletas | Consulta, edição e exclusão de registros próprios, filtros, mapa, qualidade e exportação CSV, XLSX ou GeoJSON. Polígonos e vértices têm saídas independentes. |
| Professor | Criação de campanhas de treinamento ou reais, tolerância por campanha, consulta às entregas recebidas, mapa, alertas de qualidade, envios incompletos e exportações. |

## Organização

- `src/components/` reúne os formulários, a captura, o mapa, as fotos e as telas de gerenciamento.
- `src/domain/` contém tipos, campos, regras de validação, operações espaciais e exportação.
- `src/data/` contém Supabase Auth, Dexie, referências, fila e sincronização.
- `public/` contém os ícones. O Vite gera o manifesto e o service worker em `dist/`.
- `supabase/migrations/` instala o modelo PostGIS, as políticas RLS, as funções de gravação e o catálogo inicial.
- `tests/` cobre domínio, IndexedDB, sincronização, SQL e fluxos de navegador.
- `.github/workflows/deploy.yml` verifica, compila e publica o site estático.

### Modelo de dados

| Entidade | Tabelas e vínculos |
| --- | --- |
| Contas e campanhas | `tb_perfil_usuario` deriva de `auth.users`. `tb_campanha` tem um professor responsável. `tb_campanha_membro` vincula participantes. |
| Coleta | `tb_coleta` guarda UUID, proprietário, campanha opcional, versão, mutação e estado da entrega. `tb_metadado_coleta` guarda tolerância, leitura, histórico, datas e SRC. |
| Lotes | `tb_lote` contém Polygon e dimensões. `tb_lote_vertice` contém Point, posição na sequência, UTM quando aplicável e metadados. |
| Infraestrutura | `tb_praca`, `tb_infraestrutura_tipo` e `tb_infraestrutura` relacionam praça, configuração da categoria e elemento. Campos comuns têm tipos SQL. Atributos de categoria usam JSONB validado. |
| Diagnóstico | `tb_diagnostico_identificacao` guarda consentimento, identificação e Point. `tb_diagnostico_psei`, `tb_diagnostico_et`, `tb_diagnostico_ape`, `tb_diagnostico_acp`, `tb_diagnostico_vas` e `tb_diagnostico_obgpt` compartilham o UUID da entrevista. |
| Fotografias | `tb_fotografia` vincula arquivo privado, legenda e horário à coleta. O caminho no Storage usa UUIDs de conta, coleta e foto. |

A entrega é preparada por uma RPC transacional. Os arquivos são enviados para caminhos determinísticos e o servidor só confirma a entrega quando verifica todos os objetos esperados no Storage. A fila mantém a mutação para retentativas e detecta versões concorrentes. A exclusão remove o conteúdo e conserva o identificador, a conta responsável, a revisão e os metadados mínimos do registro técnico para reconhecer retentativas. Texto, geometria e fotos são apagados da entrega. Uma coleta que já tenha sido exportada ou armazenada em outro dispositivo pode exigir tratamento adicional.

### Coordenadas e cálculos

A posição original usa **WGS 84, EPSG:4326**. A interface exibe latitude antes de longitude. OpenLayers, PostGIS e GeoJSON recebem longitude em X e latitude em Y. Em UTM, a ordem é Este, Norte.

O Proj4js converte a posição para **SIRGAS 2000, EPSG:4674**, adotando parâmetros de translação e rotação nulos, elipsoide GRS80 e a aproximação compatível com a operação EPSG:15894 para o contexto didático. A Geolocation API não informa realização e época WGS 84 suficientes para uma transformação geodésica de alta precisão. A projeção **UTM 24S, EPSG:31984** aplica a zona, a escala e os falsos Este/Norte definidos, com indicação de fora da zona quando a coordenada não se enquadra. [Operação EPSG:15894](https://epsg.org/transformation_15894/SIRGAS-2000-to-WGS-84-1.html) · [SRC EPSG:31984](https://epsg.org/crs_31984/SIRGAS-2000-UTM-zone-24S.html)

O cliente usa Turf para medidas geodésicas em modelo esférico. O PostGIS armazena as geometrias em 4326 e calcula área e perímetro em `geography` com o esferoide. Essa diferença de métodos pode produzir pequenas diferenças entre as medidas da interface e as do banco. A RPC `gc_geometry` devolve WKT para o SRC solicitado; as exportações preservam latitudes e longitudes em colunas separadas e incluem SIRGAS 2000. O GeoJSON usa WGS 84. [RFC 7946](https://www.rfc-editor.org/rfc/rfc7946.html)

### Testes

```bash
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

A suíte SQL aplica as migrations em PostgreSQL/PostGIS via PGlite. O ambiente de teste fornece o contrato mínimo dos schemas de autenticação e armazenamento do Supabase para exercitar RLS. Os testes de navegador compilam o mesmo aplicativo em `dist-e2e/`, incluindo o service worker, e simulam o Supabase para verificar login, fila, retomada e isolamento por conta. O roteiro para a homologação em Supabase hospedado, Android, iOS e GitHub Pages está em [Aceite e homologação](docs/aceite.md).

## Limitações e escopo da homologação

- Para abrir offline, carregue o build de produção e entre com sua conta ao menos uma vez enquanto conectado. O IndexedDB está sujeito a cotas, remoção pelo navegador e limpeza do dispositivo. A sincronização em segundo plano depende de o aplicativo estar aberto.
- Os mapas conservam as geometrias offline em uma grade local. O mapa-base remoto não é pré-baixado. Entrevistas reais usam a grade local para evitar requisições de mapa-base na área entrevistada. [Política de tiles do OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/)
- A captura depende de HTTPS ou localhost, permissões e capacidade do dispositivo. As estimativas horizontais e verticais vêm da API Web. As tolerâncias de 5, 10, 15 e 20 m pertencem à atividade didática. Altitude, incerteza vertical e posição podem estar ausentes. A média de cinco leituras é experimental. [Geolocation API](https://www.w3.org/TR/geolocation/)
- O diagnóstico foi conferido com a planilha Modelo 1. O XLSX preserva as sete abas temáticas, a ordem das colunas, a posição dos cabeçalhos e a nota sobre BPC. Os metadados do aplicativo seguem após as colunas originais. A aba de capa pertence ao material de referência.
- O painel do professor consulta somente os registros recebidos pelo servidor nas campanhas autorizadas. Rascunhos locais e polígonos rejeitados na validação de envio permanecem no dispositivo do aluno. Entregas com fotos pendentes aparecem como envios incompletos.
- A publicação externa e a homologação com serviços e dispositivos reais dependem de um repositório GitHub, um projeto Supabase e acesso aos dispositivos de teste.

[Manual do aluno](docs/manual-aluno.md)
