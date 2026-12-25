export interface ChannelConfig {
  band: 'sub6' | 'mmwave' | 'thz' | 'ntn';
  distanceM: number;
  environment: 'los' | 'nlos' | 'rain' | 'outage';
}

export interface WebRtcConfig {
  wssUrl: string;
  sipDomain: string;
  signalingWsUrl: string;
  stunServers: string[];
  sixGWsUrl: string;
  sixGApiUrl: string;
  sixGMode?: 'local' | 'remote';
  apiConfigured: boolean;
  claudeConfigured: boolean;
  freeTranslationAvailable?: boolean;
  fallbackWebhookConfigured?: boolean;
  channelConfig?: ChannelConfig;
  serverSttAvailable?: boolean;
  serverTtsAvailable?: boolean;
  voiceCloningAvailable?: boolean;
  activeClonedVoiceId?: string | null;
}

export interface FallbackLogItem {
  id: string;
  time: string;
  targetPhone: string;
  text: string;
  reason: string;
  snrDb: number;
  deliveryStatus: 'delivered' | 'queued' | 'failed';
  httpStatus?: number;
  latencyMs?: number;
  error?: string;
}

export interface RegisterStatusItem {
  company?: string;
  extension: string;
  registeraddr?: string;
  expiration?: string;
  device?: string;
}

export interface TalkStatusItem {
  company?: string;
  date?: string;
  extension: string;
  talknumber?: string;
  direction?: string;
  uniqueid?: string;
}

export interface ExtensionStatusResponse {
  ok: boolean;
  registerstatus: RegisterStatusItem[];
  extensionstalk: TalkStatusItem[];
}

export interface CreateExtensionPayload {
  displayname: string;
  extension: string;
  password: string;
  codecs?: string;
  pickupgroup?: string;
  recordings?: 'yes' | 'no';
  webrtc?: 'yes' | 'no';
}

export interface TranslateAndTransmitPayload {
  text: string;
  sourceLang: string;
  targetLang: string;
  rawMediaKb?: number;
  targetPhone?: string;
  skipSixG?: boolean;
  context?: string;
}

export interface TranslateAndTransmitResponse {
  ok: boolean;
  engine?: 'cache' | 'claude' | 'mymemory' | 'offline';
  originalText: string;
  translatedText: string;
  model: string;
  translateLatencyMs: number;
  fallbackNotice?: string | null;
  sixG: {
    endpoint: string;
    ok: boolean;
    status: number;
    latencyMs: number;
    data: unknown;
  } | null;
  sixGError: string | null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status} hatası`);
  }
  return data as T;
}

export const api = {
  getWebRtcConfig(): Promise<WebRtcConfig> {
    return request<WebRtcConfig>('/api/config/webrtc');
  },

  checkHealth(checkNcvav = false) {
    return request<{
      ok: boolean;
      apiConfigured: boolean;
      claudeConfigured: boolean;
      freeTranslationAvailable?: boolean;
      fallbackWebhookConfigured?: boolean;
      onlineLocalPeers?: number;
      ncvavInfo?: unknown;
    }>(`/api/health${checkNcvav ? '?checkNcvav=true' : ''}`);
  },

  getExtensionsStatus(extension = ''): Promise<ExtensionStatusResponse> {
    const q = extension ? `?extension=${encodeURIComponent(extension)}` : '';
    return request<ExtensionStatusResponse>(`/api/extensions/status${q}`);
  },

  listExtensions(extension = '') {
    const q = extension ? `?extension=${encodeURIComponent(extension)}` : '';
    return request<{ ok: boolean; data: unknown }>(`/api/extensions${q}`);
  },

  createExtension(payload: CreateExtensionPayload) {
    return request<{ ok: boolean; data: unknown }>('/api/extensions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  hangupByUniqueId(uniqueid: string) {
    return request<{ ok: boolean; data: unknown }>('/api/calls/hangup', {
      method: 'POST',
      body: JSON.stringify({ uniqueid }),
    });
  },

  redirectCall(uniqueid: string, redirectexten: string, application = '') {
    return request<{ ok: boolean; data: unknown }>('/api/calls/redirect', {
      method: 'POST',
      body: JSON.stringify({ uniqueid, redirectexten, application }),
    });
  },

  translateAndTransmit(
    payload: TranslateAndTransmitPayload,
  ): Promise<TranslateAndTransmitResponse> {
    return request<TranslateAndTransmitResponse>('/api/translate-and-transmit', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  translateDraft(
    payload: { text: string; sourceLang: string; targetLang: string },
    signal?: AbortSignal,
  ): Promise<{
    ok: boolean;
    engine?: string;
    originalText: string;
    translatedText: string;
    latencyMs: number;
  }> {
    return request('/api/translate', {
      method: 'POST',
      body: JSON.stringify({ ...payload, mode: 'draft' }),
      signal,
    });
  },

  transmitToSixG(payload: {
    source?: 'voice_translation' | 'lip_reading';
    text: string;
    raw_media_kb?: number;
    target_phone?: string;
  }): Promise<{
    ok: boolean;
    endpoint: string;
    status: number;
    latencyMs: number;
    data: unknown;
  }> {
    return request('/api/6g/transmit', {
      method: 'POST',
      body: JSON.stringify({
        source: payload.source || 'voice_translation',
        text: payload.text,
        raw_media_kb: payload.raw_media_kb,
        target_phone: payload.target_phone || '',
      }),
    });
  },

  updateSixGChannel(partial: Partial<ChannelConfig>) {
    return request<{ ok: boolean; config: ChannelConfig; state: unknown }>('/api/6g/channel', {
      method: 'POST',
      body: JSON.stringify(partial),
    });
  },

  setSixGScenario(scenario: 'normal' | 'outage') {
    return request<{ ok: boolean; state: unknown }>('/api/6g/scenario', {
      method: 'POST',
      body: JSON.stringify({ scenario }),
    });
  },

  getFallbackLog() {
    return request<{ ok: boolean; webhookConfigured: boolean; items: FallbackLogItem[] }>(
      '/api/6g/fallback-log',
    );
  },

  retryFallbackItem(id: string) {
    return request<{ ok: boolean; item: FallbackLogItem }>(
      `/api/6g/fallback-log/${encodeURIComponent(id)}/retry`,
      { method: 'POST' },
    );
  },

  clearFallbackLog() {
    return request<{ ok: boolean }>('/api/6g/fallback-log', { method: 'DELETE' });
  },

  listServerPhrases() {
    return request<{ ok: boolean; phrases: unknown[]; cacheHits: number; claudeHits: number }>(
      '/api/phrases',
    );
  },

  addServerPhrase(labelTr: string) {
    return request<{ ok: boolean; phrase: unknown }>('/api/phrases', {
      method: 'POST',
      body: JSON.stringify({ labelTr }),
    });
  },

  deleteServerPhrase(id: string) {
    return request<{ ok: boolean }>(`/api/phrases/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  async serverStt(audioBlob: Blob, language = 'tr-TR'): Promise<{ text: string; latencyMs: number }> {
    const form = new FormData();
    form.append('audio', audioBlob, 'chunk.webm');
    form.append('language', language);
    const res = await fetch('/api/speech/stt', { method: 'POST', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.detail || data?.error || `Sunucu STT hatası (${res.status})`);
    }
    return data as { text: string; latencyMs: number };
  },

  async serverTts(text: string, lang = 'en-US', rate = 1.0, voiceId = ''): Promise<Blob> {
    const res = await fetch('/api/speech/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, lang, rate, voiceId }),
    });
    if (!res.ok) {
      throw new Error(`Sunucu TTS hatası (${res.status})`);
    }
    return res.blob();
  },

  async cloneVoice(
    clipBlob: Blob,
    name = 'User-Voice',
    language = 'tr-TR',
  ): Promise<{ ok: boolean; voiceId: string; latencyMs: number }> {
    const form = new FormData();
    form.append('clip', clipBlob, 'sample.webm');
    form.append('name', name);
    form.append('language', language);
    const res = await fetch('/api/speech/clone', { method: 'POST', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.detail || data?.error || `Ses klonlama hatası (${res.status})`);
    }
    return data as { ok: boolean; voiceId: string; latencyMs: number };
  },
};
