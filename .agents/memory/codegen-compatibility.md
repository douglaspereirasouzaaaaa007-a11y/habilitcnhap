---
name: Compatibilidade Orval e Zod
description: Armadilha de formatos OpenAPI que geram APIs Zod não disponíveis no runtime.
---

Ao adicionar formatos OpenAPI, confirme que o código gerado é compatível com a versão de Zod efetivamente resolvida.

**Why:** O gerador produziu `zod.uuid()` para `format: uuid`, mas o runtime Zod 3 não oferece essa função. A geração terminou com erro no typecheck.

**How to apply:** Para UUIDs, use um pattern explícito no contrato enquanto essa incompatibilidade existir, seguindo as validações UUID já usadas no projeto. Não edite arquivos gerados para corrigir a incompatibilidade.
