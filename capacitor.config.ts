/// <reference types="@capacitor-firebase/messaging" />
/// <reference types="@capacitor/keyboard" />
import type { CapacitorConfig } from '@capacitor/cli';
import { readFileSync } from 'node:fs';

/**
 * A configuração de cada app vem de app.config.json, gerado por:
 *   node scripts/prepare.mjs --app ipedir-delivery --platform android
 * (o Codemagic roda isso sozinho; o arquivo de cada app fica em apps/<nome>.json)
 */
const app = JSON.parse(readFileSync('./app.config.json', 'utf8'));

const config: CapacitorConfig = {
  appId: app.appId,
  appName: app.name,
  webDir: 'www',

  // O site identifica o app por aqui (resources/js/app-bridge.js no Laravel)
  // 03/12: "iPedirFull/1" avisa o site que a casca ocupa a tela toda no iPhone (app-native.js
  // só coloca as faixas do relógio e da barra de baixo com ela; sem isso sobravam barras dobradas)
  appendUserAgent: `iPedirApp/${app.appKey} iPedirFull/1`,

  server: {
    url: app.url,              // o app abre o site do iPedir / da agência / da loja
    allowNavigation: app.hosts, // fora destes endereços abre no navegador do celular
    errorPath: 'offline.html', // sem internet: tela "Sem conexão"
    androidScheme: 'https',
    cleartext: false,
  },

  android: {
    backgroundColor: app.background,
    // Mantém o GPS do entregador funcionando depois de 5 min em segundo plano
    useLegacyBridge: true,
  },

  ios: {
    backgroundColor: app.background,
    // 26/11: o site ocupa a tela toda e cuida das áreas do relógio e da barra de baixo
    // (resources/js/app-native.js no Laravel coloca a faixa jateada). Antes, com "automatic",
    // o conteúdo passava por baixo do relógio sem fundo ao rolar.
    contentInset: 'never',
  },

  plugins: {
    FirebaseMessaging: {
      presentationOptions: ['alert', 'badge', 'sound'],
    },
    // 07/12: no iPhone a tela fixa fica até o site começar a animação do "i" (o site esconde
    // com SplashScreen.hide). 4 s é só o limite, se o site não carregar. O Android usa os
    // valores do scripts/android-visual.mjs (não mudou).
    SplashScreen: {
      launchShowDuration: 4000,
      launchAutoHide: true,
      backgroundColor: app.background,
      showSpinner: false,
    },
    // 26/11: teclado. A tela encolhe quando o teclado abre (o campo não fica escondido),
    // inclusive no Android 15+ (tela inteira). O site leva o campo para o meio da tela.
    Keyboard: {
      resize: 'native',
      resizeOnFullScreen: true,
    },
    CapacitorHttp: {
      enabled: false, // não troca o fetch do site; o GPS usa o HTTP nativo direto
    },
  },
};

export default config;
