import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.cnhdobrasil.app',
  appName: 'CNH do Brasil',
  webDir: 'dist/public',
  // Servidor de desenvolvimento (apenas para debug via USB)
  // Para build de produção, comente o bloco `server` abaixo
  // server: {
  //   url: 'https://condutor-cnhdigital.com',
  //   cleartext: false,
  // },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 0,
    },
  },
};

export default config;
