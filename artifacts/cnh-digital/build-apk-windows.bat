@echo off
setlocal
title CNH Digital - Preparar APK atualizado
echo ============================================
echo  CNH Digital - Preparar APK para Windows
echo ============================================
echo.
rem Always work from this script's workspace, not the CMD's initial directory.
pushd "%~dp0..\.." || goto path_error
if not exist "artifacts\cnh-digital\package.json" goto path_error_pop

where node >nul 2>&1
if errorlevel 1 (
  echo ERRO: instale Node.js 24 LTS e abra novamente o CMD.
  goto failed
)
node -e "const p=process.versions.node.split('.').map(Number);if(p[0]<22||(p[0]===22&&p[1]<13)){console.error('ERRO: use Node.js 24 LTS ou Node.js 22.13 ou superior.');process.exit(1)}"
if errorlevel 1 goto failed
where pnpm >nul 2>&1
if errorlevel 1 (
  echo ERRO: execute npm install -g pnpm@10.26.1 e tente novamente.
  goto failed
)

echo [1/3] Instalando dependencias com pnpm...
rem The portable ZIP omits unrelated workspace packages; refresh its lockfile.
call pnpm install --no-frozen-lockfile
if errorlevel 1 goto failed

echo.
echo [2/3] Compilando as telas e sincronizando o projeto Android...
call pnpm --filter @workspace/cnh-digital run build:apk
if errorlevel 1 goto failed

echo.
echo [3/3] Abrindo Android Studio...
call pnpm --filter @workspace/cnh-digital exec cap open android
if errorlevel 1 (
  echo.
  echo O projeto foi preparado, mas o Android Studio nao abriu automaticamente.
  echo Abra Android Studio, clique Open e selecione:
  echo %CD%\artifacts\cnh-digital\android
  popd
  pause
  exit /b 2
)
echo.
echo PRONTO: as telas atualizadas foram copiadas para o projeto Android.
echo No Android Studio, selecione Gradle JDK 21 e Android SDK API 36.
echo Para atualizar um APK assinado, use o MESMO keystore e alias de antes.
echo Nao desinstale o aplicativo antigo para instalar a atualizacao.
popd
pause
exit /b 0

:failed
echo.
echo PREPARACAO INTERROMPIDA. Corrija o erro acima antes de gerar o APK.
popd
pause
exit /b 1

:path_error_pop
popd
:path_error
echo ERRO: extraia o ZIP inteiro antes de executar este arquivo.
pause
exit /b 1
