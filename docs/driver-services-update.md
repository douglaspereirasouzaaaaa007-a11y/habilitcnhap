# Atualização dos serviços do condutor

## Dados preservados

As novas telas utilizam a sessão e os campos existentes. A atualização de cursos adiciona somente uma coluna JSONB nullable, sem alteração automática de PDFs, recortes, observações, categoria, datas ou permissões. Ampliar uma imagem altera apenas sua apresentação. “Remover” exige confirmação e remove a sessão local, não a CNH do servidor.

A API anterior de login e os aliases utilizados pelos APKs instalados permanecem intactos. Gerar o APK não publica o servidor.

A limpeza de cadastros abusivos não é iniciada na subida do servidor. Ela continua disponível, com backup e confirmação, somente pela ação administrativa explícita; publicar esta atualização não dispara exclusões.

## Cursos e PPD

- `permissionario` explícito identifica PPD; idade do motorista ou intervalo entre datas não são prova de habilitação provisória.
- `quadro_observacoes_cnh` / observações com MOPP ou CETPP, CETCP, CETVE, CETCI e CETE alimentam a lista.
- EAR e restrições A/B não são registros de cursos. Não são criadas qualificações por inferência.
- Datas de curso só são mostradas quando informadas para aquele curso. Nunca reutilizar validade da CNH ou data de conclusão como validade do curso.
- Para dados legados em texto, usar por exemplo `MOPP válido até 29/07/2029; CETE validade 03/08/2029`. Sem validade fornecida, a tela informa “Validade não informada”.
- Os códigos e datas dos exemplos não são gravados em registros reais.
- Cursos selecionados no painel ou na API têm prioridade sobre as observações, inclusive uma lista explicitamente vazia. A documentação completa e os exemplos estão em `docs/api-cnh-cursos.md`.
- “Alteração de categoria” abre orientação para procurar o Detran da UF; não simula uma solicitação governamental.

## Senha

`POST /api/fn/user-change-password` recebe user_id, current_password e new_password. O marcador local de login não autoriza a alteração: é obrigatório comprovar a senha atual da conta identificada.

A atualização condicional é atômica. Apenas plain_password, password_hash e updated_at são alterados; manter ambos os formatos de credenciais é necessário porque os clientes legados usam a rota de login existente. Não invalidar os demais cadastros ou trocar globalmente suas senhas.

Nova senha: 8–64 caracteres e até 72 bytes UTF-8 (limite do bcrypt). Rejeita senha idêntica, vazia e entradas inválidas. Há limites persistentes por IP, conta e global. As tentativas entram na auditoria sem registrar senhas. Cadastro desativado/expirado não pode usar essa rota.

Depois de uma troca voluntária, novos acessos usam a nova senha, inclusive no APK antigo. A sessão corrente e os documentos não são apagados. Isso não transforma o marcador legado em sessão autenticada nem implementa revogação global de sessões antigas.

## Publicação / APK

Publicar o mesmo servidor antes de distribuir o APK 1.2.2 (código 5), para disponibilizar os cursos e a rota de troca de senha. Preservar o identificador e a assinatura anterior. O guia BUILD_APK.md acompanha o pacote, com caminhos por ZIP e GitHub.

No navegador, “Copiar QR Code” tenta gravar a imagem PNG no clipboard. No Android, se essa função não for suportada ou autorizada, oferece o compartilhamento do arquivo pelo seletor nativo, sem fingir que a cópia aconteceu.

## Verificação

Os testes de senha usam tabelas temporárias isoladas, incluindo autenticação pela rota legada, concorrência, hash/plain_password consistentes, limitação de tentativas, auditoria sem credenciais e comparação dos documentos antes/depois.

```sh
pnpm --filter @workspace/scripts exec tsx --test src/driver-details.test.ts src/format-driver-date.test.ts ../artifacts/api-server/src/lib/driver-password.http.test.ts ../artifacts/api-server/src/lib/legacy-cnh.http.test.ts
```
