# Configurar o Supabase

1. Crie um projeto Supabase. Use um projeto dedicado a esta atividade e anote o **Project URL** e a **Publishable key**.
2. Em um projeto novo, mantenha PostGIS no esquema `extensions`, conforme a primeira migration. Se PostGIS já estiver em outro esquema, revise a instalação do projeto antes de aplicar as migrations.
3. Aplique os arquivos de `supabase/migrations/` em ordem, uma vez, com a CLI. Para preparação local da CLI, use `supabase init` caso ainda não exista `supabase/config.toml`.

```bash
supabase login
supabase link --project-ref SEU_PROJECT_REF
supabase db push
```

Como alternativa em um projeto novo, execute uma vez o conteúdo de cada arquivo, na ordem abaixo, pelo SQL Editor do Supabase. Escolha um único método para manter o histórico de migrations consistente. [CLI e migrations](https://supabase.com/docs/guides/local-development/cli-workflows)

| Migration | Conteúdo |
| --- | --- |
| [202612010001_modelo.sql](../supabase/migrations/202612010001_modelo.sql) | Extensão, relações, constraints, índices GiST, RLS, perfis e campanhas. |
| [202612010002_transacoes.sql](../supabase/migrations/202612010002_transacoes.sql) | RPCs de coleta, projeções PostGIS, verificação dos objetos e Storage privado. |
| [202612010003_categorias.sql](../supabase/migrations/202612010003_categorias.sql) | Cinco categorias iniciais e respectivos campos. |
| [202612010004_campanhas.sql](../supabase/migrations/202612010004_campanhas.sql) | Edição, arquivamento, reativação e exclusão de campanhas pelo professor responsável. |
| [202612010005_codigo_cadastro.sql](../supabase/migrations/202612010005_codigo_cadastro.sql) | Códigos de cadastro de 24 horas e validação de novas contas no Supabase Auth. |
| [202612050006_nome_dos_coletores.sql](../supabase/migrations/202612050006_nome_dos_coletores.sql) | Consulta autorizada dos nomes atuais de quem entregou coletas na campanha. |
| [202612050007_tolerancias_de_campo.sql](../supabase/migrations/202612050007_tolerancias_de_campo.sql) | Tolerâncias de 50 m e 100 m em campanhas e coletas. |
| [202612050008_categoria_lixeira.sql](../supabase/migrations/202612050008_categoria_lixeira.sql) | Opção Lixeira na coleta de infraestrutura de praças. |
| [202612120009_recuperacao_pelo_professor.sql](../supabase/migrations/202612120009_recuperacao_pelo_professor.sql) | Lista autorizada de alunos para recuperação de acesso. |
| [202612120010_campanhas_e_alunos.sql](../supabase/migrations/202612120010_campanhas_e_alunos.sql) | Campanhas de treinamento disponíveis para seleção e lista de alunos do projeto. |
| [202612120011_recuperacao_alunos_projeto.sql](../supabase/migrations/202612120011_recuperacao_alunos_projeto.sql) | Recuperação de acesso na lista geral para professores designados. |

## Auth e Storage

Em **Authentication**, habilite o provedor **Email** e permita novos cadastros. Em **URL Configuration**, use o endereço final do site, incluindo o subdiretório. Adicione também a URL de desenvolvimento quando necessário. [URLs de redirecionamento](https://supabase.com/docs/guides/auth/redirect-urls)

Para **Esqueci a senha**, mantenha a URL base do GeoColeta em **Site URL** ou **Redirect URLs** e preserve o link `{{ .ConfirmationURL }}` no modelo **Reset Password**. Configure SMTP personalizado para enviar links aos alunos. O SMTP padrão só entrega aos membros da equipe do projeto. [Configuração de SMTP](https://supabase.com/docs/guides/auth/auth-smtp)

### Recuperação pelo professor

Depois de aplicar a migração 009, publique a Edge Function a partir de um checkout vinculado ao projeto Supabase:

```bash
supabase functions deploy recuperar-aluno --no-verify-jwt
```

A função valida a sessão do professor no Supabase Auth e consulta a autorização no banco antes de gerar o código. As chaves de servidor ficam no ambiente da Edge Function. O Supabase Auth valida, expira e consome o código de uso único. Esse fluxo dispensa o envio de e-mail. [Autenticação de Edge Functions](https://supabase.com/docs/guides/functions/auth-headers)

Para recuperar contas de alunos sem campanha pela lista geral, aplique a migração 011, publique novamente a função `recuperar-aluno` e conceda a permissão específica à conta responsável. Confirme o UUID da conta de professor em **Authentication → Users** e execute no SQL Editor:

```sql
insert into geocoleta_private.project_recovery_admins (user_id)
select id from public.tb_perfil_usuario
where id = 'UUID_DA_CONTA_DO_PROFESSOR'::uuid and role = 'professor'
on conflict do nothing;
```

### Cadastro por código do professor

1. Aplique a migration de códigos de cadastro. Para um projeto já atualizado até a quarta migration, execute apenas `202612010005_codigo_cadastro.sql`.
2. Confirme que existe uma conta de professor ativa. Se for a primeira instalação, crie essa conta em **Authentication → Users** e promova-a como descrito abaixo.
3. Em **Authentication → Auth Hooks**, adicione o hook **Before User Created**, escolha **Postgres** e selecione `public.gc_require_signup_code`.
4. Em **Authentication → Sign In / Providers → Email**, mantenha **Confirm email** ativado. O banco libera a nova conta quando o código é válido, antes de o Auth iniciar o envio. Essa configuração preserva a proteção dos cadastros antigos que ainda aguardam confirmação. Teste um endereço novo com um código incorreto e, em seguida, com o código vigente. O segundo teste deve entrar direto no aplicativo. [Hooks do Supabase Auth](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook) · [Fluxo de cadastro do Supabase Auth](https://github.com/supabase/auth/blob/master/internal/api/signup.go)

Em **Área do professor → Cadastro dos alunos**, gere ou consulte o código vigente, copie e compartilhe com a turma. O código pode ser reutilizado por vários alunos até completar 24 horas. Depois do vencimento, o mesmo botão gera outro. Na tela **Criar conta**, o aluno informa e-mail, senha e o código. A liberação por código autoriza o cadastro e dispensa a verificação de titularidade do endereço informado.

A segunda migration cria o bucket privado `geocoleta-fotos`, limitado a JPEG de até 5 MiB por objeto. Confirme que o bucket permanece privado. O aplicativo baixa as imagens pelo acesso autenticado e usa URLs locais temporárias para exibição. As políticas permitem a leitura de fotos concluídas ao proprietário e ao professor responsável pela campanha.

O site precisa somente da chave publicável (`sb_publishable_…`). Use `.env.local` no desenvolvimento e variáveis do repositório no GitHub Actions. Chaves secretas e `service_role` são credenciais administrativas. [Chaves de API](https://supabase.com/docs/guides/getting-started/api-keys)

## Professor, alunos e campanhas

O cadastro cria um perfil de aluno. Um administrador do projeto pode promover uma conta existente pelo SQL Editor. Substitua o UUID pelo ID exibido em Authentication → Users.

```sql
update public.tb_perfil_usuario
set role = 'professor'
where id = 'UUID_DA_CONTA'::uuid;
```

O professor cria a campanha em **Área do professor**. As campanhas de treinamento ativas aparecem para os alunos no formulário de coleta e ao enviar coletas já salvas. A primeira entrega registra a participação do aluno. A tolerância da campanha é vinculada à entrega e validada pelo servidor. Cada aluno consulta suas próprias coletas. A consulta às entregas da turma fica com o professor responsável.

Em **Área do professor → Alunos cadastrados no projeto**, consulte os alunos cadastrados no Supabase pelo nome e identificador. A lista inclui alunos sem campanha. Professores designados podem usar **Resetar senha** nessa lista para gerar o código de recuperação. A recuperação pela campanha fica disponível ao professor responsável.

O GeoColeta vincula a entrega ao UUID da conta e usa o nome completo informado no cadastro ou em **Configurações**. O e-mail é tratado pelo Supabase Auth e fica fora da identificação das entregas. A sexta migration permite ao professor ver o nome atual do aluno também nas entregas anteriores.

Em um projeto que já executou as três primeiras migrations, execute apenas a quarta para ativar a edição de campanhas. Selecione a campanha na Área do professor para editar, arquivar, reativar ou excluir. Mudanças de tolerância valem para novas coletas. Coletas e rascunhos anteriores conservam a tolerância autorizada quando foram preparados. O arquivamento fecha novos convites e coletas, preserva os envios anteriores e mantém as entregas disponíveis. A finalidade e a exclusão definitiva ficam disponíveis para campanhas sem participantes ou coletas.

Para uma campanha real, a participação e a liberação exigem administração do banco e aprovação institucional documentada. Use essa opção somente após a instituição definir consentimento, controles de acesso, retenção, descarte e procedimentos de proteção adequados à LGPD. Pelo SQL Editor e com os UUIDs conferidos, o administrador pode vincular participantes e liberar a campanha.

```sql
begin;
update public.tb_campanha
set real_authorized = true
where id = 'UUID_DA_CAMPANHA_REAL'::uuid and not training;

insert into public.tb_campanha_membro (campaign_id, user_id)
select id, 'UUID_DO_PARTICIPANTE'::uuid
from public.tb_campanha
where id = 'UUID_DA_CAMPANHA_REAL'::uuid and not training and real_authorized
on conflict do nothing;
commit;
```

O diagnóstico verifica consentimento antes de exibir os demais campos. A RPC repete a verificação e exige campanha real autorizada para dados reais. Cada usuário vê seus próprios dados offline através da aplicação. IndexedDB e o armazenamento da sessão não bastam para garantir confidencialidade em aparelhos compartilhados, contas de sistema comuns ou navegador comprometido.

## Acrescentar tipos de infraestrutura

Acrescente uma linha em `tb_infraestrutura_tipo` por migration. Use um código estável, nome, cor hexadecimal e uma lista JSON de campos. A interface usa essa configuração e o servidor valida os valores fornecidos.

```sql
insert into public.tb_infraestrutura_tipo (code,label,color,fields) values
('bebedouro','Bebedouros','#94a3b8',
 '[{"key":"material","label":"Material","type":"text"},
   {"key":"operation","label":"Funcionamento","type":"select","options":["Funcionando","Inoperante","Não verificado"]}]');
```
