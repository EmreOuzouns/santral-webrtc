import { env } from '../config/env.js';

export interface FallbackRecord {
  id: string;
  time: string;
  targetPhone: string;
  text: string;
  reason: string;
  snrDb: number;
  deliveryStatus: 'delivered' | 'queued' | 'failed';
  httpStatus?: number;
  latencyMs?: number;
  endpoint?: string;
  error?: string;
}

const fallbackHistory: FallbackRecord[] = [];

export const fallbackService = {
  list(): FallbackRecord[] {
    return [...fallbackHistory];
  },

  clear(): void {
    fallbackHistory.length = 0;
  },

  async dispatch(input: {
    text: string;
    targetPhone: string;
    reason: string;
    snrDb: number;
  }): Promise<FallbackRecord> {
    const record: FallbackRecord = {
      id: `fb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: new Date().toLocaleTimeString('tr-TR'),
      targetPhone: input.targetPhone.trim() || 'Belirtilmedi',
      text: input.text,
      reason: input.reason,
      snrDb: input.snrDb,
      deliveryStatus: 'queued',
    };

    if (env.fallbackWebhookUrl) {
      await this.sendWebhook(record);
    }

    fallbackHistory.unshift(record);
    if (fallbackHistory.length > 50) {
      fallbackHistory.pop();
    }
    return record;
  },

  async retry(id: string): Promise<FallbackRecord | null> {
    const found = fallbackHistory.find((r) => r.id === id);
    if (!found) return null;
    if (!env.fallbackWebhookUrl) {
      found.deliveryStatus = 'queued';
      found.error = 'FALLBACK_WEBHOOK_URL tanımlı değil; yerel kuyrukta bekliyor.';
      return found;
    }
    await this.sendWebhook(found);
    return found;
  },

  async sendWebhook(record: FallbackRecord): Promise<void> {
    const url = env.fallbackWebhookUrl;
    record.endpoint = url;
    const startedAt = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'santral_6g_fallback',
          text: record.text,
          content: `[Acil Fallback -> ${record.targetPhone}] ${record.text} (SNR: ${record.snrDb} dB)`,
          target_phone: record.targetPhone,
          snr_db: record.snrDb,
          reason: record.reason,
          timestamp: new Date().toISOString(),
        }),
        signal: controller.signal,
      });

      record.latencyMs = Date.now() - startedAt;
      record.httpStatus = res.status;
      record.deliveryStatus = res.ok ? 'delivered' : 'failed';
      record.error = res.ok ? undefined : `Webhook HTTP ${res.status} döndürdü.`;
    } catch (err) {
      record.latencyMs = Date.now() - startedAt;
      record.deliveryStatus = 'failed';
      record.error = err instanceof Error ? err.message : 'Webhook erişim hatası';
    } finally {
      clearTimeout(timeout);
    }
  },
};
