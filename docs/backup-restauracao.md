# Backup cadastral e restauração

No painel do dono, a aba **Backup** exporta `backup-cnh-completo-AAAA-MM-DD.cnh.gz`.
O arquivo inclui todos os cadastros (não apenas a página carregada), os campos de
perfil, hashes de senha e senhas legadas existentes, PDFs, imagens, cursos,
veículos/CRLVs, históricos, bloqueios e a matriz ativa de recorte.

Não é uma cópia da infraestrutura: não inclui contas administrativas, API keys,
segredos, configuração de domínio nem registros de auditoria. Esses acessos
continuam sendo os do ambiente de destino. Não publique o arquivo no GitHub:
gzip comprime, mas **não criptografa** dados pessoais e credenciais.

## Integridade e compatibilidade

- O servidor lê um cadastro por vez em um snapshot consistente do PostgreSQL.
- O arquivo gzip contém JSONL versão 5: cabeçalho, registros e rodapé.
- SHA-256 cobre os bytes exatos do cabeçalho e dos registros, incluindo as quebras
  de linha. O rodapé informa a contagem total e esse digest.
- O navegador valida gzip/CRC e presença de conclusão antes de oferecer o arquivo.
- Ao importar, o servidor confere gzip/CRC, contagem, SHA-256 e todos os cadastros
  em área temporária privada; só então restaura em transação única.
- Cadastros já existentes por CPF ou login não são sobrescritos; o resultado
  informa quantos foram importados e quantos foram mantidos.
- Uma falha de validação ou de inserção desfaz a operação inteira. Não existe
  restauração parcial de registros anteriores a uma falha.
- Registros legados incompletos são preservados no formato novo; documentos
  ausentes não são inventados. Referências a arquivos locais são incorporadas.
  Se uma referência não puder ser recuperada, a exportação falha explicitamente,
  em vez de oferecer um arquivo supostamente completo.
- O arquivo temporário existe somente durante a solicitação e é removido ao final.
  Não depende de memória/sessão compartilhada entre réplicas.

## Limites e mensagens

Até **256 MB compactados**, **2 GB descompactados**, **100 MB por registro**.
Backups antigos JSON versões 1–4 continuam aceitos no fluxo anterior até 35 MB.
Eles precisam conter PDFs válidos para reconstruir recortes que estiverem ausentes.

Não renomeie um JSON para `.gz`; selecione o arquivo original. Backups de limpeza
administrativa são outro formato e não são importados por este fluxo.

O painel mostra o volume recebido e a fase de conferência. A resposta da
restauração pode começar com espaços JSON para manter a conexão ativa durante
validações demoradas. O campo `success` final, e não apenas HTTP 200, confirma o
resultado. Em caso de perda de conexão após enviar o arquivo, o resultado pode
não chegar ao navegador; confira os cadastros antes de repetir. A política de
preservar existentes evita duplicação de CPFs/logins em uma nova tentativa.

## Publicação

As rotas `/api/backups/export` e `/api/backups/import` exigem sessão administrativa
completa (senha + PIN), não uma API key de integração. Os arquivos não ficam
disponíveis publicamente e as respostas usam `Cache-Control: no-store`.

Publique frontend e API juntos para disponibilizar a correção no domínio próprio.
O workspace/preview não atualiza a publicação automaticamente. APKs que precisem
da nova tela administrativa exigem nova compilação/sincronização e assinatura.
