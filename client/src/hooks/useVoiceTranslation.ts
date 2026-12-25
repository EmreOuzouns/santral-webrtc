import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../core/api';
import {
  loadCustomQuickPhrases,
  localPhraseCache,
  QUICK_PHRASES,
  saveCustomQuickPhrases,
  type QuickPhrase,
} from '../core/LocalPhraseCache';
import {
  SixGStreamClient,
  type SixGTelemetry,
  type SixGWsState,
} from '../core/SixGStreamClient';
import { ServerSttRecorder } from '../core/ServerSttRecorder';
import { SpeechToTextEngine } from '../core/SpeechToTextEngine';
import { TextToSpeechEngine } from '../core/TextToSpeechEngine';

export type SubtitleEngine = 'cache' | 'claude' | 'mymemory' | 'offline' | 'p2p' | '6g';

export interface SubtitleItem {
  id: string;
  direction: 'outgoing' | 'incoming';
  source: string;
  engine?: SubtitleEngine;
  originalText?: string;
  text: string;
  time: string;
  translateLatencyMs?: number;
  rawPcmBytes?: number;
  sixGStatus?: string;
}

export function useVoiceTranslation(
  sixGWsUrl: string,
  claudeConfigured: boolean,
  serverSttAvailable = false,
  serverTtsAvailable = false,
  onOutgoingTranslated?: (payload: {
    originalText: string;
    translatedText: string;
    engine: string;
    latencyMs: number;
  }) => void,
) {
  const [sourceLang, setSourceLang] = useState('tr-TR');
  const [targetLang, setTargetLang] = useState('en-US');
  const [targetPhone, setTargetPhone] = useState('');
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [speakLocalOnQuick, setSpeakLocalOnQuick] = useState(false);
  const [ttsRate, setTtsRateState] = useState(1.0);
  const [customPhrases, setCustomPhrases] = useState<QuickPhrase[]>(() =>
    loadCustomQuickPhrases(),
  );

  const [isListening, setIsListening] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [draftTranslation, setDraftTranslation] = useState('');
  const [draftSource, setDraftSource] = useState<'cache' | 'claude' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [sixGWsState, setSixGWsState] = useState<SixGWsState>('disconnected');
  const [telemetry, setTelemetry] = useState<SixGTelemetry | null>(null);
  const [subtitles, setSubtitles] = useState<SubtitleItem[]>([]);
  const [cacheHits, setCacheHits] = useState(0);
  const [claudeHits, setClaudeHits] = useState(0);
  const [freeApiHits, setFreeApiHits] = useState(0);
  const [fallbackSignal, setFallbackSignal] = useState(0);
  const outgoingCbRef = useRef(onOutgoingTranslated);
  outgoingCbRef.current = onOutgoingTranslated;

  const sttRef = useRef<SpeechToTextEngine | null>(null);
  const serverSttRef = useRef<ServerSttRecorder | null>(null);
  const ttsRef = useRef<TextToSpeechEngine>(new TextToSpeechEngine());
  const wsRef = useRef<SixGStreamClient | null>(null);

  // PDF Bölüm 7.2.2 & 7.2.3: Akıllı Debounce + Eski İsteği İptal Etme (AbortController)
  const draftTimerRef = useRef<number | null>(null);
  const draftAbortRef = useRef<AbortController | null>(null);

  // Kendi gönderdiğimiz metnin 6G WebSocket broadcast yankısını engellemek için
  const recentSentRef = useRef<Map<string, number>>(new Map());
  const stateRef = useRef({
    sourceLang,
    targetLang,
    targetPhone,
    autoSpeak,
    claudeConfigured,
    serverSttAvailable,
    serverTtsAvailable,
  });

  useEffect(() => {
    stateRef.current = {
      sourceLang,
      targetLang,
      targetPhone,
      autoSpeak,
      claudeConfigured,
      serverSttAvailable,
      serverTtsAvailable,
    };
  }, [
    sourceLang,
    targetLang,
    targetPhone,
    autoSpeak,
    claudeConfigured,
    serverSttAvailable,
    serverTtsAvailable,
  ]);

  const cancelPendingDraft = useCallback(() => {
    if (draftTimerRef.current !== null) {
      window.clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
    if (draftAbortRef.current) {
      draftAbortRef.current.abort();
      draftAbortRef.current = null;
    }
  }, []);

  /**
   * Konuşma devam ederken (interimText) 250 ms akıllı tetikleme ile
   * Taslak (Speculative/Draft) çeviri üretir; yeni kelime gelirse eski isteği iptal eder.
   */
  const scheduleDraftTranslation = useCallback(
    (partial: string) => {
      cancelPendingDraft();
      const clean = partial.trim();
      if (!clean) {
        setDraftTranslation('');
        setDraftSource(null);
        return;
      }

      const { sourceLang: src, targetLang: tgt, claudeConfigured: hasClaude } = stateRef.current;

      // 1. Önce cihaz içi anlık sözlük (<5 ms)
      const cached = localPhraseCache.lookup(clean, src, tgt);
      if (cached) {
        setDraftTranslation(cached);
        setDraftSource('cache');
        return;
      }

      // 2. Claude yapılandırılmışsa 250 ms bekleme sonrası taslak isteği (iptal destekli)
      if (!hasClaude || clean.length < 3) return;

      draftTimerRef.current = window.setTimeout(async () => {
        const controller = new AbortController();
        draftAbortRef.current = controller;
        try {
          const res = await api.translateDraft(
            { text: clean, sourceLang: src, targetLang: tgt },
            controller.signal,
          );
          if (!controller.signal.aborted) {
            setDraftTranslation(res.translatedText);
            setDraftSource('claude');
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          // Taslak hatası ana akışı bloklamaz
        }
      }, 250);
    },
    [cancelPendingDraft],
  );

  /**
   * Kesinleşmiş (Committed) çeviri + 6G Simülasyon Katmanına İletim:
   * - Önce LocalPhraseCache (<5ms) kontrol edilir; eşleşirse Claude'a gitmeden doğrudan 6G'ye gönderilir.
   * - Eşleşmezse Claude API (final SOV->SVO) + POST /api/6g/transmit hattı çalışır.
   */
  const sendForTranslation = useCallback(
    async (rawText: string) => {
      const clean = rawText.trim();
      if (!clean) return;

      cancelPendingDraft();
      setDraftTranslation('');
      setDraftSource(null);

      const { sourceLang: src, targetLang: tgt, targetPhone: phone } = stateRef.current;
      setIsTranslating(true);
      setError(null);

      try {
        // 1. Katman: Yerel tarayıcı önbelleği (<5ms) -> eşleşirse Claude'a gitmeden doğrudan 6G'ye ilet
        const startedAt = performance.now();
        const cachedText = localPhraseCache.lookup(clean, src, tgt);
        if (cachedText) {
          const translateLatencyMs = Math.max(1, Math.round(performance.now() - startedAt));
          lastTranslatedRef.current = cachedText;
          recentSentRef.current.set(cachedText.trim().toLowerCase(), Date.now());
          setCacheHits((c) => c + 1);

          let sixGStatus = '6G iletimi beklemede';
          let rawPcmBytes: number | undefined;
          try {
            const sixGRes = await api.transmitToSixG({
              source: 'voice_translation',
              text: cachedText,
              target_phone: phone,
            });
            const payloadData = sixGRes.data as {
              sms_fallback?: boolean;
              fallback_status?: string | null;
              raw_pcm_bytes?: number;
            } | null;
            rawPcmBytes = payloadData?.raw_pcm_bytes;
            if (payloadData?.sms_fallback) {
              setFallbackSignal((n) => n + 1);
              sixGStatus =
                payloadData.fallback_status === 'delivered'
                  ? `Fallback Teslim (${sixGRes.latencyMs}ms)`
                  : `Fallback Kuyruk (${sixGRes.latencyMs}ms)`;
            } else {
              sixGStatus = sixGRes.ok
                ? `6G İletildi (${sixGRes.latencyMs}ms)`
                : `6G HTTP ${sixGRes.status}`;
            }
          } catch (err) {
            sixGStatus = err instanceof Error ? err.message : '6G iletim hatası';
          }

          outgoingCbRef.current?.({
            originalText: clean,
            translatedText: cachedText,
            engine: 'cache',
            latencyMs: translateLatencyMs,
          });

          setSubtitles((prev) =>
            [
              {
                id: `out-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                direction: 'outgoing' as const,
                source: 'voice_translation',
                engine: 'cache' as const,
                originalText: clean,
                text: cachedText,
                time: new Date().toLocaleTimeString('tr-TR'),
                translateLatencyMs,
                rawPcmBytes,
                sixGStatus,
              },
              ...prev,
            ].slice(0, 60),
          );
          return;
        }

        // 2. Katman: 3 Kademeli Sunucu Çevirisi (Önbellek -> Claude -> Ücretsiz MyMemory) + Fiziksel 6G
        const res = await api.translateAndTransmit({
          text: clean,
          sourceLang: src,
          targetLang: tgt,
          targetPhone: phone,
          context: lastTranslatedRef.current,
        });
        lastTranslatedRef.current = res.translatedText;

        const usedEngine: SubtitleEngine =
          res.engine === 'cache'
            ? 'cache'
            : res.engine === 'claude'
              ? 'claude'
              : res.engine === 'offline'
                ? 'offline'
                : 'mymemory';

        if (usedEngine === 'cache') {
          setCacheHits((c) => c + 1);
        } else if (usedEngine === 'claude') {
          setClaudeHits((c) => c + 1);
        } else {
          setFreeApiHits((c) => c + 1);
        }
        localPhraseCache.remember(res.originalText, res.translatedText, src, tgt);
        recentSentRef.current.set(res.translatedText.trim().toLowerCase(), Date.now());

        const sixGPayload = res.sixG?.data as {
          sms_fallback?: boolean;
          fallback_status?: string | null;
          raw_pcm_bytes?: number;
        } | null;
        if (sixGPayload?.sms_fallback) {
          setFallbackSignal((n) => n + 1);
        }

        const sixGStatus = sixGPayload?.sms_fallback
          ? sixGPayload.fallback_status === 'delivered'
            ? `Fallback Teslim (${res.sixG?.latencyMs ?? 0}ms)`
            : `Fallback Kuyruk (${res.sixG?.latencyMs ?? 0}ms)`
          : res.sixG?.ok
            ? `6G İletildi (${res.sixG.latencyMs}ms)`
            : res.sixGError || '6G iletimi beklemede';

        outgoingCbRef.current?.({
          originalText: res.originalText,
          translatedText: res.translatedText,
          engine: usedEngine,
          latencyMs: res.translateLatencyMs,
        });

        setSubtitles((prev) => {
          const normTranslated = res.translatedText.trim().toLowerCase();
          // Yerel WS yankısı HTTP yanıtından 1-2ms önce gelmişse tekilleştir
          const cleaned = prev.filter(
            (item, idx) =>
              !(
                idx < 3 &&
                item.direction === 'incoming' &&
                item.engine === '6g' &&
                item.text.trim().toLowerCase() === normTranslated
              ),
          );
          return [
            {
              id: `out-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              direction: 'outgoing' as const,
              source: 'voice_translation',
              engine: usedEngine,
              originalText: res.originalText,
              text: res.translatedText,
              time: new Date().toLocaleTimeString('tr-TR'),
              translateLatencyMs: res.translateLatencyMs,
              rawPcmBytes: sixGPayload?.raw_pcm_bytes,
              sixGStatus,
            },
            ...cleaned,
          ].slice(0, 60);
        });

        if (res.sixGError) {
          setError(res.sixGError);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Çeviri / 6G iletim hatası.');
      } finally {
        setIsTranslating(false);
      }
    },
    [cancelPendingDraft],
  );

  // SpeechNinja tarzı Hızlı İfade Panosu gönderimi (<5ms yerel sözlük + 6G + opsiyonel yerel TTS)
  const sendQuickPhrase = useCallback(
    (phrase: QuickPhrase) => {
      const srcPrefix = stateRef.current.sourceLang.split('-')[0].toLowerCase();
      const tgtPrefix = stateRef.current.targetLang.split('-')[0].toLowerCase();
      const sourceText = phrase.translations[srcPrefix] || phrase.labelTr;

      if (speakLocalOnQuick) {
        const speakText = phrase.translations[tgtPrefix] || sourceText;
        ttsRef.current.speak(speakText, stateRef.current.targetLang);
      }

      void sendForTranslation(sourceText);
    },
    [sendForTranslation, speakLocalOnQuick],
  );

  const addCustomPhrase = useCallback((labelTr: string) => {
    const clean = labelTr.trim();
    if (!clean) return;
    const nextItem: QuickPhrase = {
      id: `custom-${Date.now()}`,
      labelTr: clean,
      category: 'custom',
      translations: { tr: clean },
    };
    setCustomPhrases((prev) => {
      const updated = [...prev, nextItem];
      saveCustomQuickPhrases(updated);
      return updated;
    });
  }, []);

  const removeCustomPhrase = useCallback((id: string) => {
    setCustomPhrases((prev) => {
      const updated = prev.filter((p) => p.id !== id);
      saveCustomQuickPhrases(updated);
      return updated;
    });
  }, []);

  const setTtsRate = useCallback((rate: number) => {
    ttsRef.current.setRate(rate);
    setTtsRateState(ttsRef.current.getRate());
  }, []);

  const allQuickPhrases = [...QUICK_PHRASES, ...customPhrases];

  // Alt+1 .. Alt+6 klavye kısayolları (SpeechNinja hızlı erişim)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < 6 && allQuickPhrases[idx]) {
        e.preventDefault();
        sendQuickPhrase(allQuickPhrases[idx]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [allQuickPhrases, sendQuickPhrase]);

  // Kayan bağlam (Sliding Context): Önceki dilimi Claude'a vererek uzun cümlelerde akış bütünlüğünü koru
  const lastTranslatedRef = useRef<string>('');

  // Akustik Döngü Koruması: TTS konuşurken + 400ms bekleme süresince STT çıktısı yoksayılır
  const ttsMutedUntilRef = useRef<number>(0);

  const isAcousticGuardActive = () => Date.now() < ttsMutedUntilRef.current;

  const ttsHooks = useCallback(
    () => ({
      onStart: () => {
        ttsMutedUntilRef.current = Date.now() + 15000;
      },
      onEnd: () => {
        ttsMutedUntilRef.current = Date.now() + 450;
      },
    }),
    [],
  );

  // STT motorlarını hazırla (Sunucu Faster-Whisper + Tarayıcı Web Speech fallback)
  useEffect(() => {
    sttRef.current = new SpeechToTextEngine({
      onInterim: (txt) => {
        if (isAcousticGuardActive()) return;
        setInterimText(txt);
        scheduleDraftTranslation(txt);
      },
      onFinal: (text) => {
        if (isAcousticGuardActive()) return;
        setInterimText('');
        void sendForTranslation(text);
      },
      onError: setError,
      onStateChange: setIsListening,
    });

    serverSttRef.current = new ServerSttRecorder({
      onTranscript: (text) => {
        if (isAcousticGuardActive()) return;
        void sendForTranslation(text);
      },
      onError: setError,
      onStateChange: setIsListening,
    });

    return () => {
      cancelPendingDraft();
      sttRef.current?.stop();
      serverSttRef.current?.stop();
    };
  }, [cancelPendingDraft, scheduleDraftTranslation, sendForTranslation]);

  // 6G WebSocket akışına bağlan (varsayılan: ws://localhost:3001/ws/6g/stream)
  useEffect(() => {
    const client = new SixGStreamClient({
      onStateChange: setSixGWsState,
      onTelemetry: setTelemetry,
      onMessage: (msg) => {
        const now = Date.now();
        const key = msg.text.trim().toLowerCase();
        const sentAt = recentSentRef.current.get(key);
        const isOwnEcho = Boolean(sentAt && now - sentAt < 10000);

        if (isOwnEcho) {
          recentSentRef.current.delete(key);
          return;
        }

        setSubtitles((prev) =>
          [
            {
              id: msg.id,
              direction: 'incoming' as const,
              source: msg.source,
              engine: '6g' as const,
              text: msg.text,
              time: msg.receivedAt,
              sixGStatus: msg.layer ? `6G ${msg.layer}` : '6G Stream',
            },
            ...prev,
          ].slice(0, 60),
        );

        if (stateRef.current.autoSpeak) {
          void ttsRef.current.speak(
            msg.text,
            stateRef.current.targetLang,
            stateRef.current.serverTtsAvailable,
            ttsHooks(),
          );
        }
      },
    });

    wsRef.current = client;
    if (sixGWsUrl) {
      client.connect(sixGWsUrl);
    }

    return () => {
      client.disconnect();
    };
  }, [sixGWsUrl]);

  const toggleListening = () => {
    setError(null);
    if (isListening) {
      cancelPendingDraft();
      setDraftTranslation('');
      setDraftSource(null);
      sttRef.current?.stop();
      serverSttRef.current?.stop();
    } else if (stateRef.current.serverSttAvailable) {
      void serverSttRef.current?.start(sourceLang);
    } else {
      sttRef.current?.start(sourceLang);
    }
  };

  const handleSourceLangChange = (next: string) => {
    setSourceLang(next);
    sttRef.current?.setLanguage(next);
    serverSttRef.current?.setLanguage(next);
  };

  const speakNow = (text: string) => {
    void ttsRef.current.speak(
      text,
      targetLang,
      stateRef.current.serverTtsAvailable,
      ttsHooks(),
    );
  };

  const pushPeerSubtitle = useCallback(
    (payload: {
      from: string;
      originalText?: string;
      translatedText: string;
      engine?: string;
      latencyMs?: number;
    }) => {
      const key = payload.translatedText.trim().toLowerCase();
      recentSentRef.current.set(key, Date.now());

      setSubtitles((prev) =>
        [
          {
            id: `p2p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            direction: 'incoming' as const,
            source: `Dahili ${payload.from}`,
            engine: 'p2p' as const,
            originalText: payload.originalText,
            text: payload.translatedText,
            time: new Date().toLocaleTimeString('tr-TR'),
            translateLatencyMs: payload.latencyMs,
            sixGStatus: 'WebRTC DataChannel',
          },
          ...prev,
        ].slice(0, 60),
      );

      if (stateRef.current.autoSpeak) {
        void ttsRef.current.speak(
          payload.translatedText,
          stateRef.current.targetLang,
          stateRef.current.serverTtsAvailable,
          ttsHooks(),
        );
      }
    },
    [ttsHooks],
  );

  const reconnectSixG = () => {
    if (sixGWsUrl) {
      wsRef.current?.connect(sixGWsUrl);
    }
  };

  return {
    sourceLang,
    targetLang,
    targetPhone,
    autoSpeak,
    speakLocalOnQuick,
    ttsRate,
    quickPhrases: allQuickPhrases,
    isListening,
    isTranslating,
    interimText,
    draftTranslation,
    draftSource,
    error,
    sixGWsState,
    telemetry,
    subtitles,
    cacheHits,
    claudeHits,
    freeApiHits,
    fallbackSignal,
    sttSupported: SpeechToTextEngine.isSupported(),
    ttsSupported: TextToSpeechEngine.isSupported(),
    setSourceLang: handleSourceLangChange,
    setTargetLang,
    setTargetPhone,
    setAutoSpeak,
    setSpeakLocalOnQuick,
    setTtsRate,
    toggleListening,
    sendForTranslation,
    sendQuickPhrase,
    addCustomPhrase,
    removeCustomPhrase,
    speakNow,
    pushPeerSubtitle,
    reconnectSixG,
    clearSubtitles: () => setSubtitles([]),
  };
}
