# Aceite e homologação

## Verificações automatizadas

| Comando | Cobertura |
| --- | --- |
| `npm run lint` | TypeScript, JavaScript e regras de Hooks. |
| `npm test` | Eixos e formatos, UTM, validação e medidas, formulários, exportações, recuperação do IndexedDB, isolamento por conta, fila, falhas de foto, idempotência, RLS, PostGIS e políticas de objetos. |
| `npm run build` | Tipagem e compilação de produção, manifesto e service worker. |
| `npm run test:e2e` | Chrome/Chromium com captura, fotografia da galeria, abertura offline, exportação, perguntas condicionais e retomada de falha de envio após autenticação. O teste de integração simula as respostas do Supabase. |

## Homologação com Supabase hospedado

- Crie dois alunos e dois professores. Verifique que cada aluno vê apenas seus registros. Verifique que o segundo professor não acessa as entregas da campanha do primeiro.
- Conclua uma coleta de cada módulo e verifique geometria, metadados e fotos privados no Supabase. Abra a mesma conta em outro navegador e confira a leitura das entregas. Confirme que uma sessão anônima não lê os registros nem as imagens.
- Desconecte o aplicativo após autenticar e carregar a campanha. Conclua uma coleta com foto, feche e reabra. Reconecte, acompanhe a fila e repita a sincronização. Confira que o UUID aparece uma única vez.
- Interrompa o envio depois da gravação da coleta e antes da última fotografia. Confirme o estado incompleto, retome o envio e verifique os objetos e o registro final.
- Com a mesma conta em dois navegadores, altere a mesma entrega partindo da mesma versão. Envie as duas alterações e confirme que a segunda fica em conflito.
- Revogue a associação de um aluno a uma campanha real e confirme que novos envios são rejeitados. Use somente dados fictícios neste teste.
- No Chrome Android e no Safari iOS, instale a PWA, conceda e negue permissão de localização, capture uma foto com a câmera traseira e teste o retorno do modo avião. Confira os controles em tela pequena e o funcionamento na tela inicial.
- Em GitHub Pages, abra uma rota com fragmento, confira os ícones e o manifesto, confirme o cadastro via e-mail, desligue a rede e recarregue uma coleta já aberta.
