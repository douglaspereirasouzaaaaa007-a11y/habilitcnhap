---
name: Compatibilidade Orval e Zod
description: Armadilha de formatos OpenAPI que geram APIs Zod não disponíveis no runtime.
---

Ao adicionar formatos OpenAPI, confirme que o código gerado é compatível com a versão de Zod efetivamente resolvida e com os tipos disponíveis no servidor.

**Why:** O gerador pode produzir APIs de Zod 4 (`zod.uuid()` e `zod.int()`) enquanto o runtime usa Zod 3. Formatos binários de entrada também podem gerar `Blob` em pacotes de tipos do servidor que não incluem DOM.

**How to apply:** Enquanto essa incompatibilidade existir, use pattern para UUID e number com multipleOf: 1 para inteiros. Confira formatos binários nos pacotes gerados antes de adotá-los. Não corrija manualmente arquivos gerados.
