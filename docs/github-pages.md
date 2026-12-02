# Publicar no GitHub Pages

O repositório precisa ter GitHub Pages disponível. Para usar o plano gratuito do GitHub com Pages, escolha um repositório público e mantenha somente código e documentação nele. As coletas e fotografias permanecem no Supabase com autenticação.

1. Envie os arquivos deste projeto, incluindo `package-lock.json` e `.github/workflows/deploy.yml`, para a branch `main` do repositório.
2. Abra **Settings → Secrets and variables → Actions → Variables** e crie `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` com os valores do projeto Supabase. O workflow também aceita esses nomes na aba **Secrets** quando a variável correspondente está vazia. O build inclui a URL e a chave publicável no frontend.
3. Em **Settings → Pages → Build and deployment**, selecione **GitHub Actions**.
4. Na aba **Actions**, execute **Publicar GeoColeta** ou envie um commit à branch `main`. O workflow instala dependências, roda lint e testes, compila o projeto e publica `dist/`.
5. Abra a URL exibida no resultado da implantação. Confirme que o endereço também está configurado no Supabase Auth. [Publicação com Vite e GitHub Pages](https://vite.dev/guide/static-deploy.html#github-pages)

O caminho de publicação vem de `actions/configure-pages`. Por exemplo, `https://ORGANIZACAO.github.io/geocoleta/` usa `PAGES_BASE=/geocoleta/`. As rotas usam o fragmento de URL, por exemplo `/geocoleta/#/coletas`. O escopo do manifesto e o cache offline ficam no mesmo subdiretório.

Para validar localmente um subdiretório em PowerShell:

```powershell
$env:PAGES_BASE = '/geocoleta/'
npm run build
npm run preview
```

Abra `http://localhost:4173/geocoleta/`. Os passos de homologação estão em [Aceite e homologação](aceite.md).
