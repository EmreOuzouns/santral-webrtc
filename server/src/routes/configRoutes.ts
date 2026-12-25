import { Router } from 'express';
import {
  env,
  hasAnthropicKey,
  hasFallbackWebhook,
  hasNcvavCredentials,
} from '../config/env.js';
import { localWsHub } from '../services/localWsHub.js';
import { reportService } from '../services/reportService.js';

export const configRoutes = Router();

/**
 * Tarayıcıya yalnızca güvenli WebRTC + 6G WebSocket bağlantı bilgilerini verir.
 * NCVAV_TOKEN veya ANTHROPIC_API_KEY kesinlikle dönülmez.
 */
configRoutes.get('/config/webrtc', (_req, res) => {
  res.json({
    wssUrl: env.sipWssUrl,
    sipDomain: env.sipDomain,
    signalingWsUrl: env.signalingWsUrl,
    stunServers: env.stunServers,
    sixGWsUrl: env.sixGWsUrl,
    sixGApiUrl: env.sixGApiUrl,
    sixGMode: env.sixGMode,
    apiConfigured: hasNcvavCredentials(),
    claudeConfigured: hasAnthropicKey(),
    freeTranslationAvailable: true,
    fallbackWebhookConfigured: hasFallbackWebhook(),
    channelConfig: localWsHub.getChannelConfig(),
  });
});

/**
 * Sunucu sağlık kontrolü. ?checkNcvav=true verilirse /info/compinfo ile
 * santral token bağlantısını da doğrular.
 */
configRoutes.get('/health', async (req, res, next) => {
  try {
    const apiConfigured = hasNcvavCredentials();
    let ncvavInfo: unknown = null;

    if (req.query.checkNcvav === 'true' && apiConfigured) {
      ncvavInfo = await reportService.getCompanyInfo();
    }

    res.json({
      ok: true,
      timestamp: new Date().toISOString(),
      sipWssUrl: env.sipWssUrl,
      sipDomain: env.sipDomain,
      signalingWsUrl: env.signalingWsUrl,
      sixGApiUrl: env.sixGApiUrl,
      sixGWsUrl: env.sixGWsUrl,
      sixGMode: env.sixGMode,
      apiConfigured,
      claudeConfigured: hasAnthropicKey(),
      freeTranslationAvailable: true,
      fallbackWebhookConfigured: hasFallbackWebhook(),
      onlineLocalPeers: localWsHub.getOnlinePeers().length,
      ncvavInfo,
    });
  } catch (err) {
    next(err);
  }
});
