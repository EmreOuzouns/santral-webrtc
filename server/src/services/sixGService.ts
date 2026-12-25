import { env } from '../config/env.js';
import { computeSemComMetrics } from './channelModel.js';
import { fallbackService } from './fallbackService.js';
import { localWsHub } from './localWsHub.js';

export interface SixGTransmitPayload {
  source: 'voice_translation' | 'lip_reading';
  text: string;
  raw_media_kb?: number;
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
   * 6G fiziksel kanal ve SemCom iletimi.
   * Yerel modda gerçek FSPL/SNR/Shannon hesabı ve kelime süresine göre
   * 16 kHz PCM ses boyutu vs UTF-8 metin boyutu hesabı yapar.
   * Ağ çöküşünde veya SNR < 0 dB durumunda gerçek Fallback kuyruğu/Webhook devreye girer.
   */
  async transmit(payload: SixGTransmitPayload): Promise<SixGTransmitResult> {
    const startedAt = Date.now();
    const targetPhone = payload.target_phone?.trim() || '';

    if (env.sixGMode === 'local') {
      const semcom = computeSemComMetrics(payload.text);
      const channel = localWsHub.recordTransmission(semcom.semComSavingPct);
      const usedFallback = channel.isFallback;

      let fallbackRecord = null;
      if (usedFallback) {
        fallbackRecord = await fallbackService.dispatch({
          text: payload.text,
          targetPhone,
          reason:
            channel.environment === 'outage'
              ? 'Afet çöküşü modu aktif'
              : `Düşük SNR (${channel.snrDb} dB)`,
          snrDb: channel.snrDb,
        });
      }

      const message = {
        source: payload.source,
        text: payload.text,
        band: channel.band,
        band_label: channel.bandLabel,
        frequency_ghz: channel.frequencyGhz,
        distance_m: channel.distanceM,
        environment: channel.environment,
        layer: usedFallback ? 'Fallback (Webhook / SMS)' : channel.layer,
        fspl_db: channel.fsplDb,
        total_path_loss_db: channel.totalPathLossDb,
        snr_db: channel.snrDb,
        capacity_mbps: channel.capacityMbps,
        latency_ms: channel.latencyMs,
        packet_loss_pct: channel.packetLossPct,
        semcom_saving_pct: semcom.semComSavingPct,
        vs_opus_saving_pct: semcom.vsOpusSavingPct,
        raw_pcm_bytes: semcom.rawPcmBytes,
        opus_24k_bytes: semcom.opus24kBytes,
        estimated_speech_sec: semcom.estimatedSpeechSec,
        payload_bytes: semcom.payloadBytes,
        scenario: channel.scenario,
        sms_fallback: usedFallback,
        fallback_status: fallbackRecord?.deliveryStatus || null,
        target_phone: targetPhone,
      };

      localWsHub.broadcastSixG({ type: 'message', data: message });

      return {
        endpoint: 'local://6g-physics/api/6g/transmit',
        ok: true,
        status: 200,
        latencyMs: Date.now() - startedAt,
        data: {
          mode: 'local',
          delivered: true,
          ...message,
          fallbackRecord,
        },
      };
    }

    const endpoint = `${env.sixGApiUrl}/api/6g/transmit`;
    const body: Record<string, unknown> = {
      source: payload.source,
      text: payload.text,
      raw_media_kb: payload.raw_media_kb ?? 1200,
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
