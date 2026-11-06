# Backup cadastral e restauração

## Backup diário na mesma pasta

Abra o domínio diretamente no **Chrome ou Edge de computador**, entre no painel
do dono, abra **Backup** e clique em **ATUALIZAR BACKUP NA PASTA**. Autorize o
acesso a uma pasta privada. Nos próximos dias, selecione a mesma pasta.

- Na primeira execução, todos os cadastros são baixados.
- Nas seguintes, arquivos já confirmados, com a mesma versão, tamanho e data de
  modificação, são pulados sem baixar novamente seus documentos.
- Cadastros novos são acrescentados. Uma alteração gera outro arquivo de versão;
  o arquivo antigo não é apagado.
- Arquivos incompletos não são reutilizados. Se a operação parar, escolha a mesma
  pasta para retomar. Arquivos concluídos antes da interrupção são reconhecidos
  mesmo quando o manifesto final ainda não foi gravado.
- O navegador grava diretamente no disco, com controle de fluxo e conferência
  de gzip/CRC, contagem e SHA-256, sem juntar todos os documentos num Blob.
- O manifesto principal só é substituído depois da conclusão do catálogo inteiro.
  Uma falha preserva o último manifesto completo e os arquivos anteriores.

Estrutura que deve ser mantida inteira:

```text
pasta-escolhida/
  manifesto-cnh.json
  cadastros/
    <uuid>-<versao>.cnh.gz
  historico/
    manifesto-<data-hora>.json
```

O manifesto tem checksum SHA-256 e identifica a base de origem para evitar
misturar backups de bases diferentes. Os arquivos usam UUIDs, não nomes ou CPFs.
Não apague arquivos antigos: manifestos históricos podem referenciá-los.
Para recuperar uma execução anterior, faça uma cópia da pasta e substitua
`manifesto-cnh.json` pela cópia integral do manifesto histórico desejado,
mantendo todos os arquivos de `cadastros`.

Não há teto programado de **256 MB, 2 GB, 100 MB por cadastro ou quantidade de
cadastros** no novo fluxo compactado. O catálogo é paginado: cem itens por
solicitação é tamanho de página, não limite total. São necessários espaço
disponível, conexão, memória suficiente para processar um cadastro individual e
recursos do servidor. Nenhum sistema tem recursos físicos infinitos.

O catálogo não lê PDFs/imagens para descobrir alterações: usa uma versão opaca
da linha do PostgreSQL que muda mesmo em UPDATEs antigos sem `updated_at`.
Reorganizações físicas do banco podem provocar downloads redundantes seguros.
Cada arquivo representa o cadastro no momento em que foi lido; o conjunto de
requisições da pasta não é uma transação global congelada. Se houver alterações
durante o backup, execute novamente depois para capturar as alterações posteriores.

## O que está incluído

Todos os cadastros, não apenas a página da tela: perfil, hashes de senha e senhas
legadas existentes, PDFs, imagens, cursos, veículos/CRLVs, históricos, bloqueios,
estado ativo e matriz ativa de recorte. Referências a arquivos locais são
incorporadas. Referências irrecuperáveis causam falha explícita; não é oferecida
uma cópia supostamente completa. Cadastros legados incompletos são preservados
como estão, sem documentos inventados.

Não é uma cópia da infraestrutura: não inclui contas administrativas, API keys,
segredos, configuração de domínio ou registros de auditoria. Esses acessos
continuam sendo os do ambiente de destino. Não envie os arquivos ao GitHub:
gzip comprime, mas **não criptografa** dados pessoais e credenciais.

## Restaurar a pasta

Clique em **RESTAURAR PASTA DE BACKUP**, confirme a política de preservação de
cadastros existentes e selecione a pasta que contém `manifesto-cnh.json`.

1. O navegador confere manifesto, arquivos presentes, versões, tamanho, gzip/CRC,
   contagem e SHA-256 de **todos** os arquivos referenciados antes do primeiro envio.
2. Cada arquivo é enviado individualmente. O servidor valida novamente os dados,
   incluindo o conteúdo cadastral, em área temporária privada antes da transação.
3. Cadastros já existentes por CPF normalizado ou login são mantidos, não
   sobrescritos. Um índice de CPF normalizado evita buscas integrais repetidas.
4. A matriz de recorte é restaurada em transação própria ao final, se existir.

**A pasta não é restaurada em uma única transação global.** Cada cadastro é
atômico. Se houver interrupção de rede depois de alguns cadastros, os já
confirmados permanecem restaurados. O painel informa a interrupção e permite
retomar pela mesma pasta; os existentes serão pulados. Uma resposta perdida pode
significar que o último cadastro foi confirmado no servidor, e a retomada trata
isso sem duplicá-lo. Não é informado sucesso integral antes da confirmação final.

Para preservar cadastros legados originalmente sem documentos, a transação
autenticada de restauração pausa apenas o trigger de exigência de PDF, sob
bloqueio exclusivo da tabela, e restaura seu modo original antes de confirmar.
Um rollback também desfaz a pausa. Nenhum documento fictício é inserido, nenhum
outro trigger/constraint é desativado e novos cadastros normais continuam exigindo
PDF e quatro recortes. Durante essa transação legada, outras operações na tabela
podem aguardar o bloqueio. Não é uma alteração persistente do schema.

## Arquivo único e formatos anteriores

**Exportar tudo em um único arquivo** grava `.cnh.gz` por streaming com o seletor
de arquivo do Chrome/Edge. É um snapshot consistente do banco, mas não oferece
retomada incremental: uma falha exige exportar novamente. O arquivo só é
confirmado no disco depois das verificações.

Gzip contém JSONL versão 5: cabeçalho, registros e rodapé. SHA-256 cobre os bytes
exatos do cabeçalho e dos registros, incluindo quebras de linha. A importação de
um arquivo único valida todo o conteúdo antes de restaurar em transação única:
falha de inserção desfaz esse arquivo inteiro.

Backups JSON antigos continuam reconhecidos pelo fluxo legado. Esse fluxo usa
JSON em memória e está sujeito à capacidade do navegador e ao parser JSON da
API; não é a alternativa indicada para grandes bases. Não renomeie JSON para
`.gz`. Backups de limpeza administrativa são outro formato.

A resposta da importação pode começar com espaços para manter a conexão ativa.
O campo `success` final, não apenas HTTP 200, confirma a operação.

## Navegador, domínio e publicação

O acesso à pasta precisa da autorização explícita do navegador. Não é silencioso
nem agendado. A seleção de pasta de computador não está disponível no WebView do
APK, Safari ou Firefox; use Chrome/Edge de computador no domínio HTTPS aberto
diretamente. Não dependa de uma página incorporada em outro site.

As rotas `/api/backups/*` exigem sessão administrativa completa (senha + PIN),
não API key de integração. Respostas usam `Cache-Control: no-store`.

Publique frontend e API juntos para disponibilizar a correção no domínio próprio.
O preview não atualiza a publicação automaticamente. O índice não exclusivo de
CPF faz parte do schema de desenvolvimento e segue o fluxo de aplicação do
schema no Publish; não existe migração própria de produção para este backup.
