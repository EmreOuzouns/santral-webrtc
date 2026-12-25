import { Router } from 'express';
import { env } from '../config/env.js';
import { fallbackService } from '../services/fallbackService.js';
import { localWsHub } from '../services/localWsHub.js';
import { sixGService } from '../services/sixGService.js';
import { translationService } from '../services/translationService.js';

export const translationRoutes = Router();

/**
 * 3 kademeli düşük gecikmeli çeviri (Önbellek -> Claude -> Ücretsiz MyMemory).
 */
translationRoutes.post('/translate', async (req, res, next) => {
  try {
    const { text, sourceLang = 'tr-TR', targetLang = 'en-US', mode = 'final' } = req.body || {};
    if (!text || !String(text).trim()) {
      res.status(400).json({ ok: false, error: 'text alanı zorunludur.' });
      return;
    }

    const result = await translationService.translate({
      text: String(text),
      sourceLang: String(sourceLang),
      targetLang: String(targetLang),
      mode: mode === 'draft' ? 'draft' : 'final',
    });

    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

/**
 * Metni 3 kademeli motorla çevirir ve fiziksel 6G kanalından iletir.
 */
translationRoutes.post('/translate-and-transmit', async (req, res, next) => {
  try {
    const {
      text,
      sourceLang = 'tr-TR',
      targetLang = 'en-US',
      rawMediaKb,
      targetPhone = '',
      skipSixG = false,
    } = req.body || {};

    if (!text || !String(text).trim()) {
      res.status(400).json({ ok: false, error: 'text alanı zorunludur.' });
      return;
    }

    const translation = await translationService.translate({
      text: String(text),
      sourceLang: String(sourceLang),
      targetLang: String(targetLang),
    });

    let sixGResult = null;
    let sixGError: string | null = null;

    if (!skipSixG) {
      try {
        sixGResult = await sixGService.transmit({
          source: 'voice_translation',
          text: translation.translatedText,
          raw_media_kb: rawMediaKb ? Number(rawMediaKb) : undefined,
          target_phone: String(targetPhone || '').trim(),
        });
        if (!sixGResult.ok) {
          sixGError = `6G servisi HTTP ${sixGResult.status} döndürdü.`;
        }
      } catch (err) {
        sixGError =
          err instanceof Error
            ? `6G servisine ulaşılamadı: ${err.message}`
            : '6G servisine ulaşılamadı.';
      }
    }

    res.json({
      ok: true,
      engine: translation.engine,
      originalText: translation.originalText,
      translatedText: translation.translatedText,
      model: translation.model,
      translateLatencyMs: translation.latencyMs,
      fallbackNotice: translation.fallbackNotice || null,
      sixG: sixGResult,
      sixGError,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Doğrudan 6G /api/6g/transmit uç noktası.
 */
translationRoutes.post('/6g/transmit', async (req, res, next) => {
  try {
    const { source = 'voice_translation', text, raw_media_kb, target_phone = '' } =
      req.body || {};
    if (!text || !String(text).trim()) {
      res.status(400).json({ ok: false, error: 'text alanı zorunludur.' });
      return;
    }

    const result = await sixGService.transmit({
      source: source === 'lip_reading' ? 'lip_reading' : 'voice_translation',
      text: String(text),
      raw_media_kb: raw_media_kb ? Number(raw_media_kb) : undefined,
      target_phone: String(target_phone || ''),
    });

    res.status(result.ok ? 200 : 502).json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * Fiziksel 6G kanal durumunu ve ayarlarını döner.
 */
translationRoutes.get('/6g/state', (_req, res) => {
  res.json({
    ok: true,
    mode: env.sixGMode,
    config: localWsHub.getChannelConfig(),
    state: localWsHub.getChannelMetrics(),
  });
});

/**
 * Fiziksel 6G kanal parametrelerini (band, distanceM, environment) anlık günceller.
 */
translationRoutes.post('/6g/channel', (req, res) => {
  if (env.sixGMode !== 'local') {
    res.status(400).json({
      ok: false,
      error: 'Fiziksel kanal ayarı yalnızca yerel modda (SIXG_MODE=local) çalışır.',
    });
    return;
  }

  const { band, distanceM, environment } = req.body || {};
  const state = localWsHub.updateChannel({
    band,
    distanceM: distanceM !== undefined ? Number(distanceM) : undefined,
    environment,
  });
  res.json({ ok: true, config: localWsHub.getChannelConfig(), state });
});

/**
 * Eski /api/6g/scenario uç noktası geriye dönük uyumluluk için korunur.
 */
translationRoutes.post('/6g/scenario', (req, res) => {
  if (env.sixGMode !== 'local') {
    res.status(400).json({
      ok: false,
      error: 'Senaryo değiştirme yalnızca yerel modda (SIXG_MODE=local) çalışır.',
    });
    return;
  }

  const scenario = req.body?.scenario === 'outage' ? 'outage' : 'normal';
  const state = localWsHub.setScenario(scenario);
  res.json({ ok: true, state });
});

/**
 * Gerçek Fallback kuyruğu (Webhook teslim geçmişi ve yerel acil mesaj listesi).
 */
translationRoutes.get('/6g/fallback-log', (_req, res) => {
  res.json({
    ok: true,
    webhookConfigured: Boolean(env.fallbackWebhookUrl),
    items: fallbackService.list(),
  });
});

translationRoutes.post('/6g/fallback-log/:id/retry', async (req, res) => {
  const updated = await fallbackService.retry(req.params.id);
  if (!updated) {
    res.status(404).json({ ok: false, error: 'Kayıt bulunamadı.' });
    return;
  }
  res.json({ ok: true, item: updated });
});

translationRoutes.delete('/6g/fallback-log', (_req, res) => {
  fallbackService.clear();
  res.json({ ok: true });
});

/**
 * Yerel P2P WebRTC odasındaki çevrimiçi dahilileri listeler.
 */
translationRoutes.get('/webrtc/peers', (_req, res) => {
  res.json({
    ok: true,
    peers: localWsHub.getOnlinePeers(),
  });
});
