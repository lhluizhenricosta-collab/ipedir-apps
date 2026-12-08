#!/usr/bin/env node
/**
 * Ajusta o projeto iOS depois do "npx cap add ios":
 *  - Info.plist: textos de permissão (localização e notificação) e modos de segundo plano
 *  - AppDelegate.swift: liga o Firebase e repassa o token da Apple para o plugin de push
 *  - App.entitlements: push em produção
 * (Os arquivos GoogleService-Info.plist e pedido.wav entram no projeto pelo scripts/ios-add-files.rb)
 */
import { readFileSync, writeFileSync, existsSync, copyFileSync, readdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';

const app = JSON.parse(readFileSync('app.config.json', 'utf8'));
const dir = 'ios/App/App';
const plist = `${dir}/Info.plist`;

if (!existsSync(plist)) {
  console.error('Rode "npx cap add ios" antes.');
  process.exit(1);
}

// ---------- Info.plist (PlistBuddy, que vem no macOS) ----------
const pb = (cmd) => {
  try {
    execFileSync('/usr/libexec/PlistBuddy', ['-c', cmd, plist], { stdio: 'pipe' });
  } catch (e) { /* chave já existe */ }
};
const setString = (key, value) => {
  pb(`Delete :${key}`);
  pb(`Add :${key} string ${value}`);
};

setString('CFBundleDisplayName', app.name);
pb('Delete :ITSAppUsesNonExemptEncryption');
pb('Add :ITSAppUsesNonExemptEncryption bool false');

pb('Delete :UIBackgroundModes');
pb('Add :UIBackgroundModes array');
pb('Add :UIBackgroundModes:0 string remote-notification');

if (app.driverGps) {
  setString('NSLocationWhenInUseUsageDescription', 'Usamos a sua localização para mostrar a corrida no mapa do cliente e da loja enquanto você está online.');
  setString('NSLocationAlwaysAndWhenInUseUsageDescription', 'Com você online, a localização continua sendo enviada com a tela apagada para o cliente acompanhar a entrega.');
  setString('NSLocationAlwaysUsageDescription', 'Com você online, a localização continua sendo enviada com a tela apagada para o cliente acompanhar a entrega.');
  pb('Add :UIBackgroundModes:1 string location');
} else {
  // O site pode pedir a localização do cliente para preencher o endereço
  setString('NSLocationWhenInUseUsageDescription', 'Usamos a sua localização só para preencher o endereço de entrega.');
}

// ---------- AppDelegate.swift ----------
const delegatePath = `${dir}/AppDelegate.swift`;
let delegate = readFileSync(delegatePath, 'utf8');
if (!delegate.includes('import FirebaseCore')) {
  delegate = delegate.replace('import Capacitor', 'import Capacitor\nimport FirebaseCore');
}
if (!delegate.includes('FirebaseApp.configure()')) {
  delegate = delegate.replace(
    /(didFinishLaunchingWithOptions[^{]*\{)/,
    `$1\n        if FirebaseApp.app() == nil { FirebaseApp.configure() }`
  );
}
if (!delegate.includes('capacitorDidRegisterForRemoteNotifications')) {
  const lastBrace = delegate.lastIndexOf('}');
  delegate = delegate.slice(0, lastBrace) + `
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }
` + delegate.slice(lastBrace);
}
writeFileSync(delegatePath, delegate);

// ---------- entitlements ----------
writeFileSync(`${dir}/App.entitlements`, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>aps-environment</key>
    <string>production</string>
</dict>
</plist>
`);

// ---------- som ----------
copyFileSync('resources/sounds/pedido.wav', `${dir}/pedido.wav`);

// ---------- 07/12: tela fixa de abertura só na cor do app ----------
// A animação do "i" (site, app-native.js) começa do fundo liso. Troca as imagens Splash geradas
// pelo capacitor-assets (ícone no meio) por uma imagem lisa na cor de fundo do app.
function solidPng(hex, size = 64) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const x of buf) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const row = Buffer.alloc(1 + size * 3);
  for (let x = 0; x < size; x++) { row[1 + x * 3] = r; row[2 + x * 3] = g; row[3 + x * 3] = b; }
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}
const splashSet = `${dir}/Assets.xcassets/Splash.imageset`;
if (existsSync(splashSet)) {
  const pngs = readdirSync(splashSet).filter((f) => f.toLowerCase().endsWith('.png'));
  const img = solidPng(app.background || '#ffffff');
  for (const f of pngs) writeFileSync(`${splashSet}/${f}`, img);
  console.log(`✓ abertura lisa na cor ${app.background} (${pngs.length} imagens)`);
} else {
  console.log('! Splash.imageset não encontrado: abertura fica como o capacitor-assets gerou');
}

// ---------- 03/12: tela cheia garantida ----------
// O site (app-native.js) cuida do relógio e da barra de baixo. Se o iPhone também afastar o site
// dessas áreas, ficam barras dobradas. Esta tela confirma o contentInset "never" depois que o
// Capacitor e os plugins carregam (o arquivo entra no Xcode pelo scripts/ios-add-files.rb).
writeFileSync(`${dir}/IPedirViewController.swift`, `import UIKit
import Capacitor

class IPedirViewController: CAPBridgeViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        telaCheia()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        telaCheia()
    }

    private func telaCheia() {
        guard let scroll = webView?.scrollView else { return }
        if scroll.contentInsetAdjustmentBehavior != .never {
            scroll.contentInsetAdjustmentBehavior = .never
        }
    }
}
`);
const storyboard = `${dir}/Base.lproj/Main.storyboard`;
if (existsSync(storyboard)) {
  let sb = readFileSync(storyboard, 'utf8');
  if (!sb.includes('IPedirViewController')) {
    sb = sb.replace(
      /customClass="CAPBridgeViewController" customModule="Capacitor"/,
      'customClass="IPedirViewController" customModule="App" customModuleProvider="target"'
    );
    if (!sb.includes('IPedirViewController')) {
      console.error('✗ Main.storyboard: não achei o CAPBridgeViewController para trocar');
      process.exit(1);
    }
    writeFileSync(storyboard, sb);
  }
}

console.log(`✓ iOS ajustado (${app.appId})${app.driverGps ? ' · GPS em segundo plano' : ''}`);
