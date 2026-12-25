import { env } from '../config/env.js';
import { localWsHub } from './localWsHub.js';

export interface SixGTransmitPayload {
  source: 'voice_translation' | 'lip_reading';
  text: string;
  raw_media_kb: number;
  target_phone?: string;
}

export interface SixGTransmitResult {
  endpoint: string;
  ok: boolean;
  status: number;
  latencyMs: number;
  data: unknown;
}

export const sixGService = {
  /**
   * 6G iletim çağrısı.
   * SIXG_MODE=local iken harici sunucuya ihtiyaç duymadan yerel simülatörde
   * SemCom tasarrufunu hesaplar ve bağlı WebSocket istemcilerine yayınlar.
   */
  async transmit(payload: SixGTransmitPayload): Promise<SixGTransmitResult> {
    const startedAt = Date.now();
    const rawMediaKb = Number(payload.raw_media_kb) > 0 ? Number(payload.raw_media_kb) : 1200;
    const targetPhone = payload.target_phone?.trim() || '';

    if (env.sixGMode === 'local') {
      const textBytes = Buffer.byteLength(payload.text, 'utf8');
      const rawBytes = rawMediaKb * 1024;
      const savingPct = Math.max(0, Math.min(99.9, (1 - textBytes / rawBytes) * 100));
      const telemetry = localWsHub.recordTransmission(savingPct);
      const isOutage = telemetry.scenario === 'outage';
      const usedFallback = isOutage && Boolean(targetPhone);

      const message = {
        source: payload.source,
        text: payload.text,
        layer: usedFallback ? 'SMS Fallback' : telemetry.layer,
        latency_ms: telemetry.latencyMs,
        snr_db: telemetry.snrDb,
        packet_loss_pct: telemetry.packetLossPct,
        semcom_saving_pct: Number(savingPct.toFixed(2)),
        scenario: telemetry.scenario,
        raw_media_kb: rawMediaKb,
        payload_bytes: textBytes,
        sms_fallback: usedFallback,
        target_phone: usedFallback ? targetPhone : '',
      };

      localWsHub.broadcast({ type: 'message', data: message });

      return {
        endpoint: 'local://6g-simulator/api/6g/transmit',
        ok: true,
        status: 200,
        latencyMs: Date.now() - startedAt,
        data: {
          mode: 'local',
          delivered: true,
          ...message,
        },
      };
    }

    const endpoint = `${env.sixGApiUrl}/api/6g/transmit`;
    const body: Record<string, unknown> = {
      source: payload.source,
      text: payload.text,
      raw_media_kb: rawMediaKb,
      target_phone: targetPhone,
    };

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    const rawText = await response.text();
    let parsed: unknown = rawText;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = rawText;
    }

    return {
      endpoint,
      ok: response.ok,
      status: response.status,
      latencyMs: Date.now() - startedAt,
      data: parsed,
    };
  },
};
