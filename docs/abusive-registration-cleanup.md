# Limpeza dos cadastros abusivos

O usuário autorizou excluir os registros “LULA É 22” sem PDF, preservando as CNHs válidas. A ausência de PDF por si só **não** é critério de exclusão.

## Critério restrito

- Nome inteiro “LULA É 22” ou “LULA E 22”, opcionalmente seguido apenas de um número, ignorando maiúsculas/minúsculas.
- Sem PDF, nenhum dos quatro recortes, foto ou URL de QR Code. Qualquer valor não vazio nesses campos protege o cadastro, inclusive formatos/URLs legados.
- Sem veículos, histórico de emissões, bloqueios, PID ou habilitação estrangeira.
- Sem qualquer arquivo no diretório local do CPF ou diretório de demonstração.
- Apenas registros criados até o início da execução. A rotina não aceita critérios, nomes ou IDs arbitrários do cliente.

Nenhum arquivo de documento é removido. Cadastros de outros nomes sem PDF também são preservados. Não são enviados webhooks em massa.

## Execução e recuperação

A limpeza começa somente pela ação explícita e confirmada de um administrador no painel. Publicar ou reiniciar o servidor não inicia exclusões. Essa separação evita que uma atualização de telas ou senha execute uma limpeza de dados. Um bloqueio compartilhado do PostgreSQL impede duas instâncias de executar a limpeza simultaneamente.

Cada transação seleciona no máximo 500 candidatos, trava as linhas, confere arquivos locais, salva a linha completa em um arquivo JSON gzip **privado** no App Storage e lê o objeto salvo para conferir seu SHA-256. Só então a exclusão é permitida, com nova verificação do critério SQL e dos arquivos locais. Sem backup conferido, há rollback; nenhuma exclusão do lote.

Os objetos ficam na pasta privada `cnh-abuse-cleanup`. Os IDs dos backups e quantidades excluídas/preservadas são registrados em `CNH_ABUSE_CLEANUP_BATCH` e na auditoria persistente do painel. Há logs de conclusão ou interrupção. Os backups não têm expiração automática nem rota pública.

O painel informa quantos registros ainda correspondem ao critério e se existe uma execução ativa, com atualização a cada 10 segundos. A ação administrativa pode retomar uma execução interrompida, após confirmação explícita. Cadastros preservados por arquivos locais podem continuar na contagem SQL e permanecer na lista.

As ações `abuse_cleanup_status`, `abuse_cleanup_start` e `abuse_cleanup_download_backup` exigem sessão administrativa. O download de backup é binário, com `Cache-Control: no-store`; não usar o cliente JSON de `functions.invoke` para esse download. O arquivo registra todos os campos da linha para recuperação/investigação autorizada; recriar logins sem PDF continua bloqueado pela proteção de novas inserções.

Uma interrupção entre o backup e o commit pode deixar uma cópia adicional, mas não perder dados. Reiniciar retoma a análise dos registros remanescentes. Registros bloqueados por outra transação podem ser ignorados nessa execução e analisados na próxima.

## Testes

`pnpm --filter @workspace/scripts exec tsx --test ../artifacts/api-server/src/lib/abuse-cleanup.test.ts ../artifacts/api-server/src/lib/cleanup-backups.test.ts`

O teste de SQL usa apenas tabelas temporárias de uma conexão dedicada, sem tocar cadastros reais. O teste de armazenamento salva, verifica e remove somente um arquivo sintético.
