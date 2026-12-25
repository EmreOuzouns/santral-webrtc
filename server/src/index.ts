import http from 'node:http';
import { createApp } from './app.js';
import { env, hasAnthropicKey, hasNcvavCredentials } from './config/env.js';
import { localWsHub } from './services/localWsHub.js';

const app = createApp();
const server = http.createServer(app);

if (env.sixGMode === 'local') {
  localWsHub.attach(server, '/ws/6g/stream');
}

server.listen(env.port, () => {
  console.log(`[Santral WebRTC API] http://localhost:${env.port}`);
  console.log(`[SIP/WebRTC] WSS=${env.sipWssUrl} | Domain=${env.sipDomain}`);
  console.log(
    `[NCVAV API] URL=${env.ncvavApiUrl} | Token=${hasNcvavCredentials() ? 'Hazır' : 'Eksik (.env)'}`,
  );
  console.log(
    `[Claude API] Model=${env.anthropicModel} | Key=${hasAnthropicKey() ? 'Hazır' : 'Eksik (.env)'}`,
  );
  console.log(
    `[6G Modu] ${env.sixGMode} | POST=${env.sixGApiUrl}/api/6g/transmit | WS=${env.sixGWsUrl}`,
  );
});
