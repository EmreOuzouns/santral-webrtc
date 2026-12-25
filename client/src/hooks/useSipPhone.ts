import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type WebRtcConfig } from '../core/api';
import {
  LocalWebRtcEngine,
  type LocalPeerInfo,
  type PeerSubtitlePayload,
} from '../core/LocalWebRtcEngine';
import { SipPhoneEngine, type SipPhoneSnapshot } from '../core/SipPhoneEngine';

export type PhoneMode = 'local' | 'sip';

function buildSameOriginWsUrl(path: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${path}`;
}

function isLocalUrl(url: string): boolean {
  return /^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(url.trim());
}

export function useSipPhone(onPeerSubtitle?: (payload: PeerSubtitlePayload) => void) {
  const sipRef = useRef<SipPhoneEngine | null>(null);
  const localRef = useRef<LocalWebRtcEngine | null>(null);

  if (!sipRef.current) sipRef.current = new SipPhoneEngine();
  if (!localRef.current) localRef.current = new LocalWebRtcEngine();

  const [phoneMode, setPhoneModeState] = useState<PhoneMode>('local');
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const subtitleCbRef = useRef(onPeerSubtitle);
  subtitleCbRef.current = onPeerSubtitle;

  const [localSnapshot, setLocalSnapshot] = useState<SipPhoneSnapshot>(() =>
    localRef.current!.getSnapshot(),
  );
  const [sipSnapshot, setSipSnapshot] = useState<SipPhoneSnapshot>(() =>
    sipRef.current!.getSnapshot(),
  );
  const [localPeers, setLocalPeers] = useState<LocalPeerInfo[]>([]);
  const [audioLevel, setAudioLevel] = useState(0);

  const [config, setConfig] = useState<WebRtcConfig>({
    wssUrl: 'wss://cls.ncvav.com:4443/ws',
    sipDomain: 'cls.ncvav.com',
    signalingWsUrl: buildSameOriginWsUrl('/ws/webrtc'),
    stunServers: ['stun:stun.l.google.com:19302'],
    sixGWsUrl: buildSameOriginWsUrl('/ws/6g/stream'),
    sixGApiUrl: 'http://localhost:3001',
    sixGMode: 'local',
    apiConfigured: false,
    claudeConfigured: false,
    freeTranslationAvailable: true,
    fallbackWebhookConfigured: false,
    channelConfig: {
      band: 'thz',
      distanceM: 120,
      environment: 'los',
    },
  });
  const [configError, setConfigError] = useState<string | null>(null);
  const [callDurationSec, setCallDurationSec] = useState(0);

  useEffect(() => {
    const sip = sipRef.current!;
    const local = localRef.current!;
    sip.attachAudioElement(audioRef.current);
    local.attachAudioElement(audioRef.current);

    const unsubSip = sip.subscribe(setSipSnapshot);
    const unsubLocal = local.subscribe(setLocalSnapshot);
    const unsubPeers = local.subscribePeers(setLocalPeers);
    const unsubLevel = local.subscribeAudioLevel(setAudioLevel);
    const unsubSub = local.subscribeSubtitles((p) => {
      subtitleCbRef.current?.(p);
    });

    api
      .getWebRtcConfig()
      .then((cfg) => {
        const signalingWsUrl = isLocalUrl(cfg.signalingWsUrl)
          ? buildSameOriginWsUrl('/ws/webrtc')
          : cfg.signalingWsUrl;
        const sixGWsUrl =
          cfg.sixGMode === 'local' || isLocalUrl(cfg.sixGWsUrl)
            ? buildSameOriginWsUrl('/ws/6g/stream')
            : cfg.sixGWsUrl;
        setConfig({
          ...cfg,
          signalingWsUrl,
          sixGWsUrl,
        });
        setConfigError(null);
      })
      .catch((err) => {
        setConfigError(err instanceof Error ? err.message : 'Sunucu ayarları alınamadı.');
      });

    return () => {
      unsubSip();
      unsubLocal();
      unsubPeers();
      unsubLevel();
      unsubSub();
      sip.disconnect();
      local.disconnect();
    };
  }, []);

  const snapshot = phoneMode === 'local' ? localSnapshot : sipSnapshot;

  useEffect(() => {
    if (snapshot.callState !== 'in_call') {
      setCallDurationSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setCallDurationSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [snapshot.callState]);

  const setPhoneMode = useCallback((mode: PhoneMode) => {
    if (mode === 'local') {
      sipRef.current?.disconnect();
    } else {
      localRef.current?.disconnect();
    }
    setPhoneModeState(mode);
  }, []);

  const connect = useCallback(
    (extension: string, password: string, displayName?: string) => {
      if (phoneMode === 'local') {
        localRef.current?.connect(
          config.signalingWsUrl,
          extension,
          displayName || '',
          config.stunServers,
        );
      } else {
        sipRef.current?.connect({
          wssUrl: config.wssUrl,
          sipDomain: config.sipDomain,
          stunServers: config.stunServers,
          extension,
          password,
          displayName,
        });
      }
    },
    [phoneMode, config],
  );

  const disconnect = useCallback(() => {
    if (phoneMode === 'local') {
      localRef.current?.disconnect();
    } else {
      sipRef.current?.disconnect();
    }
  }, [phoneMode]);

  const call = useCallback(
    (target: string) => {
      if (phoneMode === 'local') {
        void localRef.current?.call(target);
      } else {
        sipRef.current?.call(target);
      }
    },
    [phoneMode],
  );

  const answer = useCallback(() => {
    if (phoneMode === 'local') {
      void localRef.current?.answer();
    } else {
      sipRef.current?.answer();
    }
  }, [phoneMode]);

  const hangup = useCallback(() => {
    if (phoneMode === 'local') {
      localRef.current?.hangup();
    } else {
      sipRef.current?.hangup();
    }
  }, [phoneMode]);

  const toggleMute = useCallback(() => {
    if (phoneMode === 'local') {
      localRef.current?.toggleMute();
    } else {
      sipRef.current?.toggleMute();
    }
  }, [phoneMode]);

  const toggleHold = useCallback(() => {
    if (phoneMode === 'local') {
      localRef.current?.toggleHold();
    } else {
      sipRef.current?.toggleHold();
    }
  }, [phoneMode]);

  const sendDtmf = useCallback(
    (tone: string) => {
      if (phoneMode === 'sip') {
        sipRef.current?.sendDtmf(tone);
      }
    },
    [phoneMode],
  );

  const sendSubtitleToPeer = useCallback(
    (payload: {
      originalText: string;
      translatedText: string;
      engine: string;
      latencyMs: number;
    }) => {
      if (phoneMode === 'local') {
        return localRef.current?.sendSubtitleToPeer(payload) ?? false;
      }
      return false;
    },
    [phoneMode],
  );

  return {
    phoneMode,
    setPhoneMode,
    snapshot,
    localPeers,
    audioLevel,
    config,
    configError,
    callDurationSec,
    audioRef,
    connect,
    disconnect,
    call,
    answer,
    hangup,
    toggleMute,
    toggleHold,
    sendDtmf,
    sendSubtitleToPeer,
  };
}
