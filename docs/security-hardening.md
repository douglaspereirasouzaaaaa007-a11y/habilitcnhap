# Segurança da CNH Digital

## Escopo e compatibilidade

- A exigência de PDF e quatro recortes aplica-se a **novos cadastros**, inclusive importações. Nenhum cadastro existente é excluído ou invalidado por não ter PDF.
- O banco continua sendo a fonte dos documentos existentes. Esta atualização não migra nem substitui o armazenamento.
- A leitura de imagens/documentos e o login do APK conservam as rotas e os formatos anteriores.
- O APK instalado pode chamar `update_images`, `save_rendered_images`, `reprocess_images` ou `reprocess_from_pdf` sem sessão administrativa. Esses aliases devolvem as imagens já existentes ou reconstroem os quatro recortes exclusivamente do PDF já armazenado, apenas para registros ativos. PDFs e imagens enviados pelo cliente são ignorados nesse fluxo: ele nunca substitui o PDF nem cria cadastros. Renderizações são limitadas; leitura dos quatro recortes existentes não consome a cota de renderização. Não comprova a identidade de quem faz o pedido; essa exceção existe para compatibilidade com APKs antigos. Substituir PDFs, listar pendências, enviar ou excluir arquivos exige sessão administrativa.
- Sessões administrativas antigas precisam entrar novamente. A chave externa não funciona mais como sessão administrativa.

## Cadastro

`POST /api/fn/auto-process-cnh`, header `x-api-token`, mantém os aliases de PDF existentes e o formato da resposta. Para criar, omitir `action` ou enviar `action: "create"`.

Obrigatório: CPF com 11 dígitos, nome não vazio, PDF base64 de até 20 MB. O servidor verifica a estrutura inicial/final e exige que a renderização e os quatro recortes terminem antes de inserir o login. Falhas retornam `422` sem cadastro. Isso **não verifica autenticidade governamental, assinatura digital, nem correspondência entre CPF e conteúdo do PDF**.

O painel usa `admin-api`, ação `create`, com `pdf_base64`, sob a mesma regra. Uma proteção de inserção no banco bloqueia novos registros sem PDF/recortes; não é aplicada a atualizações de registros antigos.

Criações do mesmo CPF usam uma trava transacional para impedir duplicatas ativas por concorrência. A exceção de múltiplas demonstrações é mantida.

## Administração

Senha válida gera uma autorização de PIN de 5 minutos, não acesso ao painel. PIN válido ou configuração inicial do PIN gera sessão assinada de 8 horas. A identidade é obtida da sessão, não do nome enviado pelo cliente. Trocar senha/PIN revoga sessões anteriores; o painel recebe uma nova sessão.

As assinaturas usam `SESSION_SECRET`, não `CNH_API_TOKEN`. O segredo de sessão precisa de pelo menos 32 caracteres; falta de configuração impede a inicialização segura do servidor.

`get_api_token` continua disponível somente ao administrador autenticado para configurar a integração. Tokens não são registrados na auditoria.

## Limites compartilhados

Os contadores são atômicos no PostgreSQL, compartilhados entre instâncias e persistentes entre reinícios. São janelas fixas, não proteção de perímetro contra DDoS.

| Operação | Limite |
| --- | --- |
| Tentativas de login administrativo | 20 / 15 min por IP informado e por conta |
| Login/verificação de usuário | 120 / 15 min por IP informado e por conta |
| Logins globais | 1.200 / min |
| Integração autenticada | 120 / min por chave |
| Tentativas de criação, painel e integração somados | 30 / min e 500 / janela de 24 h |
| Reprocessamento interno | 10 / min por cadastro e 30 / min global |
| Chamadas administrativas | 300 / min por administrador |
| Upload administrativo | 120 / min por administrador, até 25 MB por arquivo |
| Reprocessamento externo em lote | Até 20 PDFs por solicitação |

Excesso responde `429` com `Retry-After`; indisponibilidade dos contadores responde `503`, sem liberar a operação. O limite diário também conta tentativas inválidas, para conter abuso.

## Auditoria

A auditoria registra requisições que chegam à API ao concluir a resposta ou detectar uma conexão interrompida, inclusive falhas e preflights CORS. Não captura tráfego bloqueado antes do servidor, nem garante gravação durante uma queda abrupta do processo. Os registros vão para o log estruturado do servidor e para o PostgreSQL:

- Data, ID da requisição, método, rota, ação, resultado e duração.
- IP da conexão, IP informado e cadeia `X-Forwarded-For`.
- Origem, referência sem query e agente do cliente.
- Administrador/usuário autenticado, quando disponível.
- Fingerprint da chave ou sessão enviada, nunca o token.

Senhas, corpos e documentos não entram na auditoria. O histórico é consultado na aba **Auditoria** do painel, em páginas de 100 registros, com retenção de 90 dias e limpeza horária em lotes. Falha de persistência gera `AUDIT_PERSISTENCE_FAILED`; nesse caso o registro permanece apenas no log do servidor e a retenção dele depende da infraestrutura.

IP de proxy, origem, referência e agente podem ser forjados. Não são prova de identidade nem de endereço físico. O fingerprint de uma chave rejeitada identifica apenas o valor apresentado; só o ator autenticado indica aceitação.

Não há recuperação retroativa de metadados que não foram registrados antes da atualização.

## Publicação e resposta ao incidente

A atualização só protege o site publicado depois de uma nova publicação confirmada pelo responsável. A ausência de PDF, isoladamente, não autoriza exclusão de registros existentes. Após autorização explícita do usuário, a limpeza restrita de “LULA É 22” sem nenhum documento foi implementada, com backup privado conferido antes de cada lote. Ela exige uma ação confirmada no painel: publicar/reiniciar o servidor não inicia exclusões. Ver `docs/abusive-registration-cleanup.md` para o critério completo e as proteções.

Recomenda-se trocar a chave externa de forma coordenada com o sistema emissor: ela anteriormente também era usada no painel e não é possível comprovar, com os logs antigos, se foi exposta. Não trocar unilateralmente, pois isso interromperia a integração.

Há limites residuais: leitura de documentos conserva a compatibilidade pública anterior; reprocessamento legado não autentica o titular; validação de PDF não comprova autenticidade; auditoria depende da disponibilidade do banco/logs. Uma futura migração para sessões do APK e URLs protegidas exige coordenar a atualização dos clientes.

## Verificação local

`pnpm --filter @workspace/scripts exec tsx --test ../artifacts/api-server/src/lib/security.test.ts`

Compatibilidade dos aliases usados por APKs já instalados, preservação de imagens existentes, renderização nativa de PDF sintético e contrato HTTP/auditoria sem alteração de cadastros reais:

`pnpm --filter @workspace/scripts exec tsx --test ../artifacts/api-server/src/lib/legacy-cnh.test.ts ../artifacts/api-server/src/lib/legacy-cnh.http.test.ts`

Os testes unitários usam apenas dados sintéticos e banco simulado. Verificar também login administrativo com PIN, rejeição de PDF ausente/inválido e criação de um cadastro com PDF sintético processável em desenvolvimento.
