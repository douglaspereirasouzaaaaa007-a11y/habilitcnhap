# Integração CNH — cursos e gerenciamento de acesso

## Endereço e segurança

`POST https://condutor-cnhdigital.com/api/fn/auto-process-cnh`

Headers:

```http
Content-Type: application/json
x-api-key: SUA_API_KEY_GERADA_NO_PAINEL
```

A chave deve ficar somente no servidor integrador, em segredo de ambiente. Nunca incluir em APK, JavaScript do navegador, URL, prompt ou GitHub. Na aba API do painel do dono, informe o nome da integração e clique em **Gerar API key**. Copie a chave naquele momento: ela é exibida uma única vez, e o banco armazena somente seu hash. É possível listar os prefixos, consultar o último uso e revogar cada chave individualmente. Chaves revogadas deixam de funcionar imediatamente. O antigo header `x-api-token` e a configuração `CNH_API_TOKEN` não autenticam mais a integração. Confira sempre HTTP e `success`; algumas ações legadas retornam erro funcional com HTTP 200.

## Catálogo de cursos

### Publicação da troca de autenticação

Esta alteração foi aplicada e verificada na prévia, não no site publicado. Antes de trocar as credenciais do sistema integrador:

1. Publique a nova versão pelo Replit. Para o PostgreSQL gerenciado do Replit, o fluxo de publicação compara o esquema de desenvolvimento com produção e aplica a nova tabela `integration_api_keys` antes da versão publicada entrar em operação. A tabela já está no esquema Drizzle e foi aplicada ao banco de desenvolvimento. Não use a opção de substituir dados de produção pelos dados da prévia.
2. Após a publicação, entre no painel do dono do ambiente publicado, gere uma chave e configure-a no backend integrador com `x-api-key`. Chaves da prévia não são copiadas para produção. Coordene essa troca: chamadas com o header antigo deixarão de autenticar quando a nova versão entrar no ar.
3. Verifique uma consulta de status e depois a revogação usando somente dados e chaves de teste.

Não há migração de produção no startup nem no comando de build: o responsável pelo esquema do banco gerenciado é o fluxo de publicação. Caso a implantação use um banco externo ao Replit, interrompa a publicação e confirme o banco de destino e seu procedimento de migração com o dono antes de fazer qualquer alteração.

| Código enviado | Curso |
|---|---|
| CETPP | Transporte de Produtos Perigosos — aceita MOPP como alias |
| CETCP | Transporte Coletivo de Passageiros |
| CETVE | Transporte de Veículos de Emergência |
| CETCI | Transporte de Carga Indivisível |
| CETE | Transporte Escolar |

Use seleção múltipla; cada curso selecionado tem validade opcional própria.
EAR não comprova curso. Não preencher validades com a validade da CNH ou com datas de exemplos. Não existe consulta automática a bases oficiais para comprovar estes registros: o responsável deve conferir a documentação antes de cadastrar.

`validade` aceita `AAAA-MM-DD` ou `DD/MM/AAAA`; a API salva `AAAA-MM-DD` e o app exibe `DD/MM/AAAA`. Pode ser omitida ou `null` para “Validade não informada”. Cursos vencidos continuam listados com a data informada; o sistema não os renova automaticamente.

## Criar o login com cursos

Sem `action`, envie os campos normais da criação e acrescente a lista:

```json
{
  "cpf": "000.000.000-00",
  "nome": "NOME DE EXEMPLO",
  "pdf_base64": "BASE64_DO_PDF_REAL",
  "duration_days": 60,
  "cursos_especializados": [
    { "codigo": "CETPP", "validade": "2029-07-29" },
    { "codigo": "CETE", "validade": null }
  ]
}
```

Exemplo ilustrativo: CPF, nome e datas não são dados para copiar para um cliente.
PDF válido e processável é obrigatório. Campos opcionais de CNH já usados pela integração continuam aceitos. A lista é salva no mesmo INSERT do login; se a validação dos cursos ou do PDF falhar, nenhum cadastro é criado por esse fluxo. A resposta de criação mantém `success`, `user_id`, `login`, `password`, `expires_at` e demais campos legados.

## Consultar cursos de uma CNH já criada

```json
{ "action": "get_courses", "cpf": "000.000.000-00" }
```

Resposta:

```json
{
  "success": true,
  "cpf": "000.000.000-00",
  "cursos_especializados": [
    { "codigo": "CETPP", "validade": "2029-07-29" }
  ],
  "quadro_observacoes_cnh": "OBSERVAÇÕES ORIGINAIS"
}
```

`cursos_especializados: null` significa cadastro legado: o app reconhece cursos explícitos nas observações. Não significa que o array pode ser enviado como `null` na edição.

## Adicionar, alterar ou remover cursos sem recriar o login

```json
{
  "action": "update_courses",
  "cpf": "000.000.000-00",
  "cursos_especializados": [
    { "codigo": "CETPP", "validade": "2030-07-29" },
    { "codigo": "CETCP", "validade": null }
  ]
}
```

A lista enviada **substitui todos os cursos**. Para acrescentar um, mantenha na lista os anteriores que deseja preservar. Para retirar um, remova-o da lista e envie os restantes.

Para remover todos:

```json
{ "action": "update_courses", "cpf": "000.000.000-00", "cursos_especializados": [] }
```

O array vazio tem prioridade sobre as observações: os cursos antigos não reaparecem. As observações originais não são apagadas.
Omitir a lista em `update_courses` é erro; omitir em criação ou `update_user` mantém o comportamento anterior. `null` no lugar da lista é inválido.

Essa ação altera apenas a lista de cursos e `updated_at`, preservando CPF, login, senha, PDF, imagens, veículos e expiração de acesso. Não precisa reenviar PDF.

Também é aceito:

```json
{
  "action": "update_user",
  "cpf": "000.000.000-00",
  "updates": { "cursos_especializados": [{ "codigo": "CETE", "validade": null }] }
}
```

Para cursos, prefira a ação dedicada, que não mistura alterações de outros campos.
HTTP 400 indica lista malformada, mais de cinco entradas, código desconhecido, repetido (incluindo MOPP/CETPP) ou data impossível. HTTP 404 indica CPF não encontrado em `get_courses`/`update_courses`. Um erro de validação não altera a lista anterior.

**Demos:** as ações por CPF selecionam o cadastro mais recente. Como demos podem compartilhar CPF, não use este fluxo para selecionar uma demo específica; utilize o painel do dono, que edita pelo ID.

## Desativar, reativar, renovar e outras ações existentes

Todos usam o mesmo endpoint e headers:

| Operação | Corpo JSON | Efeito |
|---|---|---|
| Consultar acesso | `{"action":"status","cpf":"000.000.000-00"}` | Consulta situação e expiração |
| Desativar | `{"action":"deactivate","cpf":"000.000.000-00"}` | Bloqueia o acesso sem apagar a CNH |
| Reativar | `{"action":"activate","cpf":"000.000.000-00"}` | Reativa; não estende a expiração |
| Renovar acesso | `{"action":"renew","cpf":"000.000.000-00","days":60}` | Define expiração em agora + dias e reativa |
| Alterar senha | `{"action":"update_password","cpf":"000.000.000-00","new_password":"NOVA_SENHA"}` | Altera a credencial do login |
| Editar dados | `{"action":"update_user","cpf":"000.000.000-00","updates":{"categoria":"AB"}}` | Atualiza os campos enviados |
| Reprocessar documento | `{"action":"reprocess_by_cpf","cpf":"000.000.000-00","pdf_base64":"BASE64_DO_PDF"}` | Substitui PDF/recortes após processamento |
| Excluir permanentemente | `{"action":"delete","cpf":"000.000.000-00"}` | Apaga o cadastro; não usar para editar/renovar |

Na renovação legada, `days` omitido ou não positivo usa 60. O integrador deve validar um inteiro positivo antes de enviar. Renovar conta a partir de **agora**, não soma ao vencimento anterior.

**Não confundir três datas:** expiração do acesso (`expires_at`), validade do documento (`data_validade`) e validade de cada curso (`validade`). Renovar o acesso não altera nem comprova a validade legal da habilitação ou de cursos.

Antes de ações de gerenciamento, consulte `status`. Algumas ações legadas podem retornar sucesso sem correspondência no banco; confira o status após a ação. Não use exclusão automática em conflitos ou falhas. Excluir deve exigir confirmação destacada e separada.

## Painel do dono

- Criar CNH: selecionar cursos e suas validades antes de enviar o PDF.
- CNHs cadastradas → Editar: adicionar/remover cursos e alterar suas validades; Salvar alterações.
- Aba API: catálogo, exemplos de consulta/edição e ações de gerenciamento.
- Backup completo do painel inclui `cursos_especializados`; a restauração mantém a lista.

## Atualização no aplicativo

A versão nova busca os cursos ao entrar em Serviços para CNH → Cursos Especializados, ao receber foco e a cada minuto enquanto essa tela permanece montada. Falhas de conexão são mostradas e os últimos dados salvos são preservados.

O login entrega `courses_token`, assinado, válido por sete dias e limitado à leitura dos cursos daquele usuário. Não é token administrativo. A consulta é `POST /api/fn/user-courses`, corpo `{"token":"TOKEN_RECEBIDO_NO_LOGIN"}`. Sem token ou com token vencido, faça login novamente. Cadastro desativado/expirado não recebe atualização.

Sessões anteriores continuam existindo; precisam de novo login para receber o token. APKs antigos não são bloqueados por esta atualização, mas continuam com a lógica/telas da versão antiga e podem exigir novo login para receber dados novos.

## Publicação e assinatura

Publique este mesmo servidor antes de distribuir o APK novo. A migração adiciona uma coluna JSONB nullable, sem apagar ou preencher em massa os cadastros antigos. Não criar outro banco nem rodar limpeza.

Gere o novo APK com o mesmo appId, mesma chave e alias, e versionCode superior ao instalado. Instalar por cima, sem desinstalar. O GitHub do backup anterior não é atualizado automaticamente quando o Replit muda.
