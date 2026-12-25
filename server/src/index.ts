import http from 'node:http';
import { createApp } from './app.js';
import { env, hasAnthropicKey, hasFallbackWebhook, hasNcvavCredentials } from './config/env.js';
import { localWsHub } from './services/localWsHub.js';

const app = createApp();
const server = http.createServer(app);

// Hem /ws/6g/stream hem de /ws/webrtc yerel P2P sinyalleşme sunucusunu bağla
localWsHub.attach(server);

server.listen(env.port, () => {
  console.log(`[Santral WebRTC API] http://localhost:${env.port}`);
  console.log(`[Yerel WebRTC] WS=${env.signalingWsUrl}`);
  console.log(`[Harici SIP] WSS=${env.sipWssUrl} | Domain=${env.sipDomain}`);
  console.log(
    `[NCVAV API] URL=${env.ncvavApiUrl} | Token=${hasNcvavCredentials() ? 'Hazır' : 'Opsiyonel'}`,
  );
  console.log(
    `[Çeviri] Claude=${hasAnthropicKey() ? env.anthropicModel : 'Pasif'} | Ücretsiz Yedek=MyMemory`,
  );
  console.log(
    `[6G Modu] ${env.sixGMode} | WS=${env.sixGWsUrl} | Webhook=${hasFallbackWebhook() ? 'Hazır' : 'Yerel Kuyruk'}`,
  );
});
