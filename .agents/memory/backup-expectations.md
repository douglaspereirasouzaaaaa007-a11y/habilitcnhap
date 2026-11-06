---
name: Integridade de backups
description: Expectativa de exportação e restauração fiel, inclusive de cadastros legados incompletos.
---

O usuário exige exportar todos os dados cadastrais e depois importar o arquivo completo, sem perdas. Não trate apenas a ausência de erro no download como prova de restauração.

**Why:** O usuário relatou erro de JSON incompleto ao exportar e reforçou que o arquivo precisa poder ser importado integralmente. Cadastros legados podem ter campos/documentos ausentes; inventá-los ou omitir esses cadastros não é uma cópia fiel.

**How to apply:** Verifique ida e volta com dados sintéticos, credenciais preservadas, arquivos interrompidos e rollback. Preserve o estado original dos legados, diferencie backup cadastral de segredos/infraestrutura, e explicite qualquer exclusão.

O usuário faz backup manual diariamente na mesma pasta e exige pular os já baixados, acrescentar novos cadastros e suportar crescimento acima de dez mil logins, sem teto artificial de tamanho ou quantidade.

**Why:** O usuário corrigiu explicitamente a imposição de 256 MB após o backup atual falhar por esse limite.

**How to apply:** Preserve o fluxo incremental e retomável em pasta. Não substitua por um download monolítico acumulado em memória nem reintroduza limites totais arbitrários. Alterações também devem ser capturadas, não apenas novos logins. Explique recursos físicos e permissões do navegador sem prometer capacidade infinita ou confundir paginação com limite total.

Testes de restauração em tabelas temporárias precisam reproduzir também as regras de inserção do banco real, não só colunas e índices.

**Why:** `LIKE INCLUDING ALL` não clona triggers. Um teste isolado aprovou a restauração de legados, mas o banco real a recusou por exigir PDF em novos INSERTs.

**How to apply:** Na restauração fiel, confirme tanto os campos originalmente ausentes quanto a proteção contra criação normal incompleta depois do sucesso e do rollback. Não resolva inventando documentos nem relaxando permanentemente a regra.
