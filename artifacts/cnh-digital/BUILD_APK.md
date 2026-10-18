# Preparar o APK atualizado no Windows

Este pacote inclui seleção/edição de cursos no painel e API, atualização de cursos no app, datas DD/MM/AAAA, selo e janela, Serviços para CNH, aviso de PPD, visualização ampliada sem cortar os documentos e troca de senha no Perfil. Versão Android: **1.2.2 / código 5**. O identificador `com.cnhdobrasil.app` foi mantido. A documentação de integração está em docs/api-cnh-cursos.md; o prompt está em docs/prompt-outro-sistema-cursos.txt.

**Antes de distribuir esta versão, publique também a atualização do servidor para habilitar a troca de senha.** Ao contrário da atualização anterior, esta versão adiciona uma rota de API. Não há migração de documentos ou novos requisitos para os APKs antigos. A troca de senha exige a senha atual e altera somente as credenciais da própria conta; depois de uma troca voluntária, a senha antiga deixa de funcionar nos novos acessos.

O ZIP é um workspace reduzido para compilar o Android: não inclui banco, servidor, documentos de usuários, variáveis secretas, `node_modules`, keystores ou configuração local do SDK. A API continua sendo a publicada em `https://condutor-cnhdigital.com`; não é preciso iniciar servidor no Windows.

## 1. Encontrar o projeto antigo sem apagar nada

Não consigo saber a pasta do seu PC. Para procurar o arquivo de configuração no CMD:

```bat
where /r "%USERPROFILE%\Downloads" capacitor.config.ts
where /r "%USERPROFILE%\Desktop" capacitor.config.ts
```

Se não aparecer, procure `capacitor.config.ts` no Explorador de Arquivos, inclusive em OneDrive ou na pasta onde costuma extrair ZIPs. Guarde o projeto antigo e, principalmente, seu arquivo de assinatura `.jks`/`.keystore`. **Não apague nem substitua sua chave de assinatura.**

## 2. Baixar e extrair

Baixe o ZIP atualizado entregue nesta conversa. Extraia **todo** seu conteúdo em:

```text
C:\CNH-APK
```

Se essa pasta já tiver um projeto antigo, preserve-o antes ou use uma pasta nova. Neste guia, todos os comandos assumem `C:\CNH-APK`.

O resultado correto é:

```text
C:\CNH-APK\PREPARAR-APK.cmd
C:\CNH-APK\package.json
C:\CNH-APK\pnpm-workspace.yaml
C:\CNH-APK\artifacts\cnh-digital\android
```

Se `PREPARAR-APK.cmd` estiver dentro de outra subpasta, use essa subpasta nos comandos. Não execute diretamente dentro do ZIP.

## 3. Instalar ferramentas — uma vez

- Node.js **24 LTS**: https://nodejs.org/
- Android Studio: https://developer.android.com/studio
- Java **JDK 21**: https://adoptium.net/temurin/releases/?version=21 (ou o JDK 21 incluído no Android Studio).

**O guia anterior indicava Java 17; não use Java 17 neste projeto. Capacitor 8 compila com Java 21.**

Depois de instalar Node, feche e abra o CMD. Execute:

```bat
node --version
npm install -g pnpm@10.26.1
pnpm --version
```

`npm` é usado somente para instalar o pnpm globalmente. Não rode `npm install` dentro do projeto e não precisa usar Git/GitHub.

No Android Studio:

1. SDK Manager → SDK Platforms → instale **Android 16 / API 36**.
2. SDK Tools → tenha Android SDK Platform-Tools, Build-Tools e Command-line Tools instalados.
3. File → Settings → Build, Execution, Deployment → Build Tools → Gradle → **Gradle JDK: 21**.

## 4. Preparação automática — recomendado

No CMD:

```bat
cd /d "C:\CNH-APK"
dir PREPARAR-APK.cmd
PREPARAR-APK.cmd
```

Ou dê dois cliques em `PREPARAR-APK.cmd`. Ele localiza a pasta sozinho, instala dependências, compila as telas, sincroniza o Android e abre o Android Studio. Para uma próxima atualização, extraia o pacote novo e execute o mesmo preparador.

Se o Android Studio não abrir automaticamente, escolha **Open** e abra:

```text
C:\CNH-APK\artifacts\cnh-digital\android
```

**Não abra apenas `C:\CNH-APK` como projeto Android.**

## 5. Os comandos manuais completos

Use estes somente se preferir não usar o preparador:

```bat
cd /d "C:\CNH-APK"
pnpm install --no-frozen-lockfile
pnpm --filter @workspace/cnh-digital run build:apk
pnpm --filter @workspace/cnh-digital exec cap open android
```

`build:apk` já faz `cap sync android`; não repita o sync e **não** rode `cap add android`, pois o projeto Android já existe.

## 6. Gerar o APK no Android Studio

Espere a sincronização do Gradle terminar. Se pedir instalação de SDK ou aceitar licenças, conclua antes de gerar.

### APK de teste

Build → **Build Bundle(s) / APK(s) → Build APK(s)**. Dependendo da versão do Android Studio, o menu pode aparecer como **Generate App Bundles or APKs → Generate APKs**. Use a ação de APK, não apenas Run.

Arquivo esperado:

```text
C:\CNH-APK\artifacts\cnh-digital\android\app\build\outputs\apk\debug\app-debug.apk
```

Alternativa pelo CMD, depois que o Android Studio configurou o SDK:

```bat
cd /d "C:\CNH-APK\artifacts\cnh-digital\android"
set "JAVA_HOME=C:\Program Files\Android\Android Studio\jbr"
gradlew.bat --version
gradlew.bat assembleDebug
```

Use esse `JAVA_HOME` **somente se o JBR desse Android Studio for Java 21**; senão substitua pelo diretório do seu JDK 21. Não copie um caminho inexistente.

### APK assinado para atualizar os usuários

1. Build → **Generate Signed Bundle / APK**.
2. Selecione **APK**.
3. Escolha o **mesmo keystore `.jks`/`.keystore` e o mesmo alias usados no APK anterior**. Não crie outra chave.
4. Informe suas senhas localmente no Android Studio — não as envie na conversa.
5. Escolha `release` e conclua.
6. Use **Locate** ao terminar. A pasta pode variar conforme o destino escolhido no assistente; normalmente é `android\app\release\app-release.apk`.

Para instalar por cima do app atual, é preciso manter o identificador, a chave de assinatura e um código de versão superior ao instalado. O pacote usa código 5; se você alterou manualmente o código do APK anterior para 5 ou mais, aumente `versionCode` em `android\app\build.gradle` antes de gerar.

## Alternativa: baixar o ZIP e extrair pelo CMD

1. Baixe o arquivo **cnh-apk-1.2.2.zip** pelo cartão de download na conversa. Isto é o projeto, não um APK pronto para instalar.
2. Deixe o ZIP em Downloads com esse nome. Não é preciso localizar o projeto antigo; preserve a chave de assinatura antiga em lugar seguro.
3. Pressione **Windows + R**, digite **cmd** e pressione Enter.
4. Execute os comandos abaixo, um por vez. O destino é uma pasta nova no seu perfil:

```bat
dir "%USERPROFILE%\Downloads\cnh-apk-1.2.2.zip"
powershell -NoProfile -Command "Expand-Archive -LiteralPath (Join-Path $env:USERPROFILE 'Downloads\cnh-apk-1.2.2.zip') -DestinationPath 'C:\CNH-APK-122'"
cd /d "C:\CNH-APK-122"
dir PREPARAR-APK.cmd
node --version
pnpm --version
PREPARAR-APK.cmd
```

Se a pasta de destino já existir, escolha outro nome de pasta vazia em ambos os comandos; não misture versões nem use `-Force` sobre seu projeto antigo. Se o navegador salvou o ZIP em outro local, mova-o para Downloads ou ajuste o caminho.

Se o Studio não abrir, use Open e selecione `C:\CNH-APK-122\artifacts\cnh-digital\android`. No Windows, use um caminho sem acentos; o plugin Android pode recusar projetos dentro de perfis com nomes acentuados.

## Alternativa: salvar num GitHub novo e clonar

É opcional. Use repositório **privado** e confira os arquivos antes de enviar. Nunca envie `.env`, chaves `.jks`/`.keystore`, senhas, exportações de clientes ou backups. O `.gitignore` não apaga segredos que já tenham sido commitados.

Crie o repositório novo vazio, sem gerar README, licença ou .gitignore no GitHub; isso evita conflito com o histórico já existente. Este roteiro de instalação é para Windows x64, com Node.js 24 LTS x64.

No Replit, abra a ferramenta Git, confira as alterações, faça o commit e conecte o repositório GitHub novo antes de fazer Push. A documentação é https://docs.replit.com/features/workspace-tools/git-interface. Confirme no GitHub que o commit mais recente inclui PREPARAR-APK.cmd e a versão 1.2.2 no projeto Android. Não use force-push nem sobrescreva o repositório anterior.

Instale Git for Windows, feche e abra novamente o CMD. Troque a URL de exemplo pela URL do seu novo repositório:

```bat
git --version
node --version
pnpm --version
cd /d "%USERPROFILE%"
git clone "https://github.com/SEU-USUARIO/SEU-REPOSITORIO.git" CNH-APK-GITHUB
cd /d "%USERPROFILE%\CNH-APK-GITHUB"
dir PREPARAR-APK.cmd
PREPARAR-APK.cmd
```

Para repositório privado, autentique-se pelo Git Credential Manager/navegador; não coloque token na URL nem nos comandos. Se a pasta CNH-APK-GITHUB já existir, clone para outro nome de pasta nova.

O mesmo preparador funciona no ZIP e no repositório completo. No repositório completo a instalação pode demorar mais por incluir ferramentas do servidor. Não rode o servidor local nem copie variáveis de banco para gerar o APK: o aplicativo continua usando o servidor já configurado.

### O que o GitHub/ZIP não faz

- Copiar código não transfere banco, PDFs, logins ou arquivos persistentes.
- Não crie outro backend nem troque o endereço da API para esta atualização.
- Mantenha o servidor/banco/armazenamento existentes. Publique a atualização nesse projeto existente para habilitar a nova rota de senha.
- Gerar e assinar o APK não publica o servidor automaticamente.
- O guia não substitui a chave anterior: sem ela, não é possível garantir atualização por cima da instalação assinada.

## Conferência desta revisão — 18/10/2026

Na revisão de cursos 1.2.2, os 34 testes automatizados e a verificação TypeScript de todo o workspace passaram, incluindo preservação de dados ao editar cursos, listas vazias, datas inválidas e autenticação da atualização de cursos. O build web e a sincronização Capacitor Android passaram. Isso não substitui a compilação/assinatura Gradle no Windows e a instalação física do APK.

- Verificação TypeScript de todo o workspace aprovada.
- 27 testes automatizados aprovados, incluindo compatibilidade de rotas legadas, senha, preservação de documentos, datas, cursos, PPD, validação de PDF e recorte nativo de documento sintético.
- Instalação limpa das dependências do workspace e instalação/build/sync do ZIP em pasta temporária aprovados em Linux. O suporte de plataforma das dependências obrigatórias foi conferido; isso não equivale a executar CMD no Windows.
- Navegador móvel com toque: deslize de slides, cópia de QR como PNG com pixels idênticos, PPD e fechamento por botão/Escape/toque fora aprovados. Visualizador conferido em 360 px.
- Na verificação anterior, a troca de senha, novo login, rejeição da senha anterior e preservação das cinco colunas de documentos foram confirmadas com cadastros sintéticos. Nenhuma CNH real foi usada para esses testes.
- As telas seguem a estrutura das referências; não há certificação de igualdade pixel a pixel em todos os aparelhos.
- Não foram executados aqui Windows/CMD, Android Studio, compilação Gradle do APK nem instalação em Android físico. A compilação web e a sincronização Capacitor foram verificadas, mas a assinatura e a instalação final dependem do seu ambiente e da chave original.
- Existem avisos não bloqueantes de tamanho do JavaScript e dependências legadas. Não foram tratados como erros nem ocultados.

Um APK debug não substitui um APK release assinado com outra chave. **Não desinstale o app antigo como solução para incompatibilidade de assinatura**, pois isso apaga os dados locais/sessão do aparelho. Guarde a chave original.

## Problemas comuns

- **“O sistema não pode encontrar o caminho”**: confirme a pasta onde extraiu e se existe `PREPARAR-APK.cmd`; use `cd /d` com aspas.
- **pnpm/node não reconhecido**: instale as ferramentas, feche e reabra o CMD.
- **SDK location not found**: abra a pasta `android` no Android Studio e configure o Android SDK. O Studio cria `local.properties` nesse PC; não reutilize o arquivo de outro computador.
- **invalid source release: 21**: selecione JDK 21 nas configurações do Gradle.
- **Erro de downloads/Gradle**: confira internet, aceite as licenças do SDK e conclua os componentes pendentes.
- **Telas antigas no APK**: não pule `build:apk`; ele substitui os arquivos web dentro do projeto Android.
