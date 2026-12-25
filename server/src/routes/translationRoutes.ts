import { Router } from 'express';
import { env } from '../config/env.js';
import { claudeService } from '../services/claudeService.js';
import { localWsHub } from '../services/localWsHub.js';
import { sixGService } from '../services/sixGService.js';

export const translationRoutes = Router();

/**
 * Claude API üzerinden çeviri testi.
 */
translationRoutes.post('/translate', async (req, res, next) => {
  try {
    const { text, sourceLang = 'tr-TR', targetLang = 'en-US', mode = 'final' } = req.body || {};
    if (!text || !String(text).trim()) {
      res.status(400).json({ ok: false, error: 'text alanı zorunludur.' });
      return;
    }

    const result = await claudeService.translate({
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
 * Metni Claude API ile çevirir ve 6G katmanına (yerel simülatör veya uzak servis) iletir.
 */
translationRoutes.post('/translate-and-transmit', async (req, res, next) => {
  try {
    const {
      text,
      sourceLang = 'tr-TR',
      targetLang = 'en-US',
      rawMediaKb = 1200,
      targetPhone = '',
      skipSixG = false,
    } = req.body || {};

    if (!text || !String(text).trim()) {
      res.status(400).json({ ok: false, error: 'text alanı zorunludur.' });
      return;
    }

    const translation = await claudeService.translate({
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
          raw_media_kb: Number(rawMediaKb) || 1200,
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
      originalText: translation.originalText,
      translatedText: translation.translatedText,
      model: translation.model,
      translateLatencyMs: translation.latencyMs,
      sixG: sixGResult,
      sixGError,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Çeviri olmadan doğrudan 6G /api/6g/transmit uç noktası.
 */
translationRoutes.post('/6g/transmit', async (req, res, next) => {
  try {
    const { source = 'voice_translation', text, raw_media_kb = 1200, target_phone = '' } =
      req.body || {};
    if (!text || !String(text).trim()) {
      res.status(400).json({ ok: false, error: 'text alanı zorunludur.' });
      return;
    }

    const result = await sixGService.transmit({
      source: source === 'lip_reading' ? 'lip_reading' : 'voice_translation',
      text: String(text),
      raw_media_kb: Number(raw_media_kb) || 1200,
      target_phone: String(target_phone || ''),
    });

    res.status(result.ok ? 200 : 502).json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * Yerel 6G simülatörünün durumunu okur.
 */
translationRoutes.get('/6g/state', (_req, res) => {
  res.json({
    ok: true,
    mode: env.sixGMode,
    state: localWsHub.getState(),
  });
});

/**
 * Yerel 6G simülatöründe normal veya ağ çöküşü (outage) moduna geçer.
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
