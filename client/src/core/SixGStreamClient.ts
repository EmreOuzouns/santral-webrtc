export type SixGWsState = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface SixGTelemetry {
  band?: string;
  bandLabel?: string;
  frequencyGhz?: number | null;
  bandwidthMhz?: number | null;
  distanceM?: number | null;
  environment?: string | null;
  layer: string;
  fsplDb?: number | null;
  totalPathLossDb?: number | null;
  snrDb: number | null;
  capacityMbps?: number | null;
  latencyMs: number | null;
  packetLossPct: number | null;
  semComSavingPct: number | null;
  scenario: string | null;
  updatedAt: string;
}

export interface SixGIncomingMessage {
  id: string;
  source: 'voice_translation' | 'lip_reading' | string;
  text: string;
  layer?: string;
  latencyMs?: number;
  semComSavingPct?: number;
  receivedAt: string;
}

export interface SixGStreamCallbacks {
  onStateChange: (state: SixGWsState) => void;
  onTelemetry: (telemetry: SixGTelemetry) => void;
  onMessage: (msg: SixGIncomingMessage) => void;
}

function pickNumber(obj: Record<string, unknown>, keys: string[]): number | null {
  for (const k of keys) {
    const val = obj[k];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) {
      return Number(val);
    }
  }
  return null;
}

function pickString(obj: Record<string, unknown>, keys: string[]): string | null {
  for (const k of keys) {
    const val = obj[k];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return null;
}

export interface ParsedSixGPayload {
  message: SixGIncomingMessage | null;
  telemetry: SixGTelemetry | null;
}

export function parseSixGPayload(raw: string): ParsedSixGPayload {
  let parsed: Record<string, unknown>;
  try {
    const json = JSON.parse(raw);
    if (!json || typeof json !== 'object') return { message: null, telemetry: null };
    parsed = json as Record<string, unknown>;
  } catch {
    return { message: null, telemetry: null };
  }

  const inner =
    parsed.data && typeof parsed.data === 'object'
      ? (parsed.data as Record<string, unknown>)
      : parsed.message && typeof parsed.message === 'object'
        ? (parsed.message as Record<string, unknown>)
        : parsed;

  let message: SixGIncomingMessage | null = null;
  const text = pickString(inner, ['text', 'translated_text', 'content']);
  const source = pickString(inner, ['source', 'module']);
  if (text && (source || parsed.type === 'message' || parsed.type === 'transmit')) {
    message = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      source: source || 'voice_translation',
      text,
      layer: pickString(inner, ['layer', 'active_layer', 'channel_layer']) || undefined,
      latencyMs: pickNumber(inner, ['latency_ms', 'latencyMs', 'latency', 'delay_ms']) ?? undefined,
      semComSavingPct:
        pickNumber(inner, ['semcom_saving_pct', 'semComSavingPct', 'data_saving_pct']) ?? undefined,
      receivedAt: new Date().toLocaleTimeString('tr-TR'),
    };
  }

  let telemetry: SixGTelemetry | null = null;
  const layer = pickString(inner, ['active_layer', 'layer', 'channel', 'current_layer']);
  const snrDb = pickNumber(inner, ['snr_db', 'snrDb', 'snr']);
  const latencyMs = pickNumber(inner, ['latency_ms', 'latencyMs', 'latency', 'delay_ms']);
  if (layer || snrDb !== null || latencyMs !== null) {
    telemetry = {
      band: pickString(inner, ['band']) || undefined,
      bandLabel: pickString(inner, ['band_label', 'bandLabel']) || undefined,
      frequencyGhz: pickNumber(inner, ['frequency_ghz', 'frequencyGhz']),
      bandwidthMhz: pickNumber(inner, ['bandwidth_mhz', 'bandwidthMhz']),
      distanceM: pickNumber(inner, ['distance_m', 'distanceM']),
      environment: pickString(inner, ['environment']),
      layer: layer || '6G',
      fsplDb: pickNumber(inner, ['fspl_db', 'fsplDb']),
      totalPathLossDb: pickNumber(inner, ['total_path_loss_db', 'totalPathLossDb']),
      snrDb,
      capacityMbps: pickNumber(inner, ['capacity_mbps', 'capacityMbps']),
      latencyMs,
      packetLossPct: pickNumber(inner, ['packet_loss', 'packet_loss_pct', 'packetLossPct', 'loss']),
      semComSavingPct: pickNumber(inner, [
        'semcom_saving_pct',
        'semComSavingPct',
        'data_saving_pct',
        'saving_percent',
        'semcom_savings',
      ]),
      scenario: pickString(inner, ['scenario', 'mode']),
      updatedAt: new Date().toLocaleTimeString('tr-TR'),
    };
  }

  return { message, telemetry };
}

/**
 * 6G WebSocket akış istemcisi.
 * Varsayılan adres: ws://localhost:3001/ws/6g/stream
 */
export class SixGStreamClient {
  private ws: WebSocket | null = null;
  private url = '';
  private shouldReconnect = false;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private callbacks: SixGStreamCallbacks;

  constructor(callbacks: SixGStreamCallbacks) {
    this.callbacks = callbacks;
  }

  public connect(url: string): void {
    if (!url.trim()) return;
    this.disconnect();

    this.url = url.trim();
    this.shouldReconnect = true;
    this.reconnectAttempt = 0;
    this.openSocket();
  }

  public disconnect(): void {
    this.shouldReconnect = false;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      } catch {
        // Zaten kapalı olabilir
      }
      this.ws = null;
    }
    this.callbacks.onStateChange('disconnected');
  }

  private openSocket(): void {
    this.callbacks.onStateChange('connecting');
    try {
      const ws = new WebSocket(this.url);
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectAttempt = 0;
        this.callbacks.onStateChange('connected');
      };

      ws.onmessage = (event) => {
        this.handleRawPayload(String(event.data || ''));
      };

      ws.onerror = () => {
        this.callbacks.onStateChange('error');
      };

      ws.onclose = () => {
        this.callbacks.onStateChange('disconnected');
        if (this.shouldReconnect) {
          const delay = Math.min(1000 * Math.pow(1.6, this.reconnectAttempt), 12000);
          this.reconnectAttempt += 1;
          this.reconnectTimer = window.setTimeout(() => this.openSocket(), delay);
        }
      };
    } catch {
      this.callbacks.onStateChange('error');
    }
  }

  private handleRawPayload(raw: string): void {
    const { message, telemetry } = parseSixGPayload(raw);
    if (message) this.callbacks.onMessage(message);
    if (telemetry) this.callbacks.onTelemetry(telemetry);
  }
}
