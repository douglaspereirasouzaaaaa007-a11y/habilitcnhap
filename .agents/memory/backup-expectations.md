---
name: Integridade de backups
description: Expectativa de exportação e restauração fiel, inclusive de cadastros legados incompletos.
---

O usuário exige exportar todos os dados cadastrais e depois importar o arquivo completo, sem perdas. Não trate apenas a ausência de erro no download como prova de restauração.

**Why:** O usuário relatou erro de JSON incompleto ao exportar e reforçou que o arquivo precisa poder ser importado integralmente. Cadastros legados podem ter campos/documentos ausentes; inventá-los ou omitir esses cadastros não é uma cópia fiel.

**How to apply:** Verifique ida e volta com dados sintéticos, credenciais preservadas, arquivos interrompidos e rollback. Preserve o estado original dos legados, diferencie backup cadastral de segredos/infraestrutura, e explicite qualquer exclusão.
