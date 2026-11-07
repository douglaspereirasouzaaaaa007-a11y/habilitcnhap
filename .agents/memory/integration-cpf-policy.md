---
name: Substituição de CPF na integração
description: Regra do usuário para solicitações do outro sistema com CPF já cadastrado.
---

Na integração com o outro sistema, CPF já cadastrado deve ser substituído automaticamente, nunca bloqueado por duplicidade nem exigir clicar em “revalidar”.

**Why:** O usuário pediu “sempre deve substituir e nunca bloquear” e relatou conflitos mesmo quando não encontrava o CPF no painel.

**How to apply:** Trate CPF com e sem pontuação como a mesma identidade e considere cadastros legados, expirados e desativados. Retorne as credenciais da gravação bem-sucedida. Preserve a identidade e o histórico em vez de apagar registros; duplicatas antigas não podem deixar outro login ativo para o mesmo CPF. Essa regra é da criação pela integração, não uma autorização para remover validação do PDF, autenticação ou controles de segurança.

A consulta de CPF é informativa: encontrar um login não deve reintroduzir um bloqueio de criação/substituição no sistema integrador.

**Why:** O usuário exige substituição automática mesmo quando o CPF já está cadastrado.

**How to apply:** Documente a consulta separadamente da criação; ela não é uma etapa obrigatória nem uma autorização para exigir “revalidar”.

A consulta autenticada por CPF deve retornar também a senha existente do login, conforme solicitado pelo usuário.

**Why:** O usuário corrigiu explicitamente a resposta que excluía a senha.

**How to apply:** Retorne a senha recuperável apenas para integração autenticada; nunca exponha o hash nem redefina o login como efeito da consulta. Se só houver hash, informe indisponibilidade, sem inventar credenciais.
