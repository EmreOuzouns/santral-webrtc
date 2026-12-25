import type {
  CallDirection,
  CallState,
  RegistrationState,
  SipLogEntry,
  SipPhoneSnapshot,
} from './SipPhoneEngine';

export interface LocalPeerInfo {
  extension: string;
  displayName: string;
  connectedAt: string;
  inCallWith: string | null;
}

export interface PeerSubtitlePayload {
  from: string;
  originalText?: string;
  translatedText: string;
  engine?: string;
  latencyMs?: number;
}

type SnapshotListener = (snapshot: SipPhoneSnapshot) => void;
type PeersListener = (peers: LocalPeerInfo[]) => void;
type AudioLevelListener = (level: number) => void;
type SubtitleListener = (payload: PeerSubtitlePayload) => void;

/**
 * Harici SIP sunucusu gerektirmeyen yerel P2P WebRTC sesli arama motoru.
 * Node.js /ws/webrtc sinyalleşme sunucusu üzerinden iki tarayıcı sekmesi arasında
 * gerçek RTCPeerConnection ses akışı ve RTCDataChannel çeviri kanalı kurar.
 */
export class LocalWebRtcEngine {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private dataChannel: RTCDataChannel | null = null;
  private localStream: MediaStream | null = null;
  private audioElement: HTMLAudioElement | null = null;
  private pendingOffer: { from: string; fromName?: string; sdp: RTCSessionDescriptionInit } | null =
    null;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private stunServers: string[] = ['stun:stun.l.google.com:19302'];
  private activePeer: string | null = null;

  // Canlı ses seviyesi ölçümü (Web Audio API)
  private audioCtx: AudioContext | null = null;
  private meterTimer: number | null = null;

  private listeners = new Set<SnapshotListener>();
  private peersListeners = new Set<PeersListener>();
  private levelListeners = new Set<AudioLevelListener>();
  private subtitleListeners = new Set<SubtitleListener>();

  private onlinePeers: LocalPeerInfo[] = [];
  private currentDisplayName = '';

  private state: SipPhoneSnapshot = {
    registrationState: 'disconnected',
    callState: 'idle',
    callDirection: null,
    extension: '',
    remoteParty: '',
    isMuted: false,
    isOnHold: false,
    callStartedAt: null,
    lastError: null,
    logs: [],
  };

  public attachAudioElement(el: HTMLAudioElement | null): void {
    this.audioElement = el;
  }

  public subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  public subscribePeers(listener: PeersListener): () => void {
    this.peersListeners.add(listener);
    listener(this.onlinePeers);
    return () => this.peersListeners.delete(listener);
  }

  public subscribeAudioLevel(listener: AudioLevelListener): () => void {
    this.levelListeners.add(listener);
    return () => this.levelListeners.delete(listener);
  }

  public subscribeSubtitles(listener: SubtitleListener): () => void {
    this.subtitleListeners.add(listener);
    return () => this.subtitleListeners.delete(listener);
  }

  public getSnapshot(): SipPhoneSnapshot {
    return this.state;
  }

  public connect(signalingWsUrl: string, extension: string, displayName = '', stunServers?: string[]): void {
    this.disconnect();
    if (stunServers && stunServers.length > 0) {
      this.stunServers = stunServers;
    }

    const cleanExt = extension.trim();
    const cleanName = displayName.trim() || `Dahili ${cleanExt}`;
    this.currentDisplayName = cleanName;
    this.updateState({
      registrationState: 'connecting',
      extension: cleanExt,
      lastError: null,
    });
    this.pushLog('info', `Yerel WebRTC sunucusuna bağlanılıyor: ${signalingWsUrl}`);

    try {
      const ws = new WebSocket(signalingWsUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.updateState({ registrationState: 'connected' });
        this.sendSignal({
          type: 'register',
          extension: cleanExt,
          displayName: this.currentDisplayName,
        });
      };

      ws.onmessage = (ev) => {
        void this.handleSignal(String(ev.data || ''));
      };

      ws.onerror = () => {
        this.updateState({
          registrationState: 'registration_failed',
          lastError: 'Yerel WebRTC sinyalleşme sunucusuna bağlanılamadı.',
        });
        this.pushLog('error', 'Yerel WebRTC WebSocket bağlantı hatası.');
      };

      ws.onclose = () => {
        this.cleanupCall();
        this.updateState({ registrationState: 'disconnected' });
        this.pushLog('info', 'Yerel WebRTC bağlantısı kapandı.');
      };
    } catch (err) {
      this.updateState({
        registrationState: 'registration_failed',
        lastError: err instanceof Error ? err.message : 'WebSocket başlatılamadı.',
      });
    }
  }

  public disconnect(): void {
    this.cleanupCall();
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close();
      } catch {
        // Zaten kapalı
      }
      this.ws = null;
    }
    this.onlinePeers = [];
    this.emitPeers();
    this.updateState({
      registrationState: 'disconnected',
      callState: 'idle',
      callDirection: null,
      remoteParty: '',
      isMuted: false,
      isOnHold: false,
    });
  }

  public async call(targetExtension: string): Promise<void> {
    const cleanTarget = targetExtension.trim();
    if (!cleanTarget || this.state.registrationState !== 'registered') return;
    if (cleanTarget === this.state.extension) {
      this.updateState({ lastError: 'Kendi dahilinizi arayamazsınız; ikinci bir sekmede başka bir dahili açın.' });
      return;
    }

    this.activePeer = cleanTarget;
    this.updateState({
      callState: 'dialing',
      callDirection: 'outgoing',
      remoteParty: cleanTarget,
      lastError: null,
    });
    this.pushLog('info', `Yerel WebRTC çağrısı başlatılıyor -> Dahili ${cleanTarget}`);

    try {
      const pc = await this.createPeerConnection(cleanTarget, true);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.sendSignal({
        type: 'offer',
        to: cleanTarget,
        sdp: offer,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Çağrı başlatılamadı.';
      this.updateState({ lastError: msg });
      this.pushLog('error', msg);
      this.cleanupCall();
    }
  }

  public async answer(): Promise<void> {
    if (!this.pendingOffer) return;
    const { from, sdp } = this.pendingOffer;
    this.pendingOffer = null;
    this.activePeer = from;

    try {
      const pc = await this.createPeerConnection(from, false);
      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      await this.flushPendingCandidates(pc);

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.sendSignal({
        type: 'answer',
        to: from,
        sdp: answer,
      });

      this.updateState({
        callState: 'in_call',
        callStartedAt: Date.now(),
        remoteParty: from,
        lastError: null,
      });
      this.pushLog('info', `Dahili ${from} ile sesli WebRTC bağlantısı kuruldu.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Çağrı cevaplanamadı.';
      this.updateState({ lastError: msg });
      this.pushLog('error', msg);
      this.cleanupCall();
    }
  }

  public hangup(): void {
    const peer = this.activePeer || this.pendingOffer?.from;
    const wasRinging = this.state.callState === 'ringing' && this.state.callDirection === 'incoming';
    if (peer) {
      this.sendSignal({
        type: wasRinging ? 'reject' : 'hangup',
        to: peer,
      });
    }
    this.pushLog('info', 'Çağrı sonlandırıldı.');
    this.cleanupCall();
  }

  public toggleMute(): void {
    if (!this.localStream) return;
    const nextMuted = !this.state.isMuted;
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = !nextMuted && !this.state.isOnHold;
    }
    this.updateState({ isMuted: nextMuted });
  }

  public toggleHold(): void {
    const nextHold = !this.state.isOnHold;
    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = !nextHold && !this.state.isMuted;
      }
    }
    if (this.audioElement) {
      this.audioElement.muted = nextHold;
    }
    this.updateState({ isOnHold: nextHold });
  }

  public sendSubtitleToPeer(payload: {
    originalText: string;
    translatedText: string;
    engine: string;
    latencyMs: number;
  }): boolean {
    if (!this.activePeer || this.state.callState !== 'in_call') return false;

    const packet = {
      type: 'subtitle',
      from: this.state.extension,
      ...payload,
    };

    // Öncelik: Doğrudan P2P RTCDataChannel
    if (this.dataChannel && this.dataChannel.readyState === 'open') {
      try {
        this.dataChannel.send(JSON.stringify(packet));
        return true;
      } catch {
        // Sinyalleşme yedeğine düş
      }
    }

    // Yedek: Yerel WebSocket üzerinden hedef dahiliye ilet
    this.sendSignal({
      type: 'subtitle',
      to: this.activePeer,
      ...payload,
    });
    return true;
  }

  private async handleSignal(raw: string): Promise<void> {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = String(msg.type || '');
    if (type === 'registered') {
      this.updateState({ registrationState: 'registered', lastError: null });
      this.pushLog('info', `Yerel WebRTC kaydı tamamlandı: Dahili ${this.state.extension}`);
      if (Array.isArray(msg.peers)) {
        this.onlinePeers = msg.peers as LocalPeerInfo[];
        this.emitPeers();
      }
      return;
    }

    if (type === 'peers' && Array.isArray(msg.peers)) {
      this.onlinePeers = msg.peers as LocalPeerInfo[];
      this.emitPeers();
      return;
    }

    if (type === 'error' || type === 'peer-offline') {
      const text = String(msg.message || 'Bağlantı hatası');
      this.updateState({ lastError: text });
      this.pushLog('error', text);
      if (type === 'peer-offline') {
        this.cleanupCall();
      }
      return;
    }

    if (type === 'offer') {
      const from = String(msg.from || '');
      const fromName = msg.fromName ? String(msg.fromName) : undefined;
      this.pendingOffer = {
        from,
        fromName,
        sdp: msg.sdp as RTCSessionDescriptionInit,
      };
      this.updateState({
        callState: 'ringing',
        callDirection: 'incoming',
        remoteParty: fromName ? `${fromName} (${from})` : from,
      });
      this.pushLog('info', `Gelen WebRTC çağrısı: Dahili ${from}`);
      return;
    }

    if (type === 'answer' && this.pc) {
      await this.pc.setRemoteDescription(
        new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit),
      );
      await this.flushPendingCandidates(this.pc);
      this.updateState({ callState: 'in_call', callStartedAt: Date.now() });
      this.pushLog('info', `Dahili ${String(msg.from || '')} çağrıyı cevapladı.`);
      return;
    }

    if (type === 'ice' && msg.candidate) {
      const cand = msg.candidate as RTCIceCandidateInit;
      if (this.pc && this.pc.remoteDescription) {
        try {
          await this.pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch {
          // geçersiz aday
        }
      } else {
        this.pendingCandidates.push(cand);
      }
      return;
    }

    if (type === 'hangup') {
      this.pushLog('info', String(msg.reason || 'Karşı taraf çağrıyı sonlandırdı.'));
      this.cleanupCall();
      return;
    }

    if (type === 'subtitle') {
      this.emitSubtitle({
        from: String(msg.from || ''),
        originalText: msg.originalText ? String(msg.originalText) : undefined,
        translatedText: String(msg.translatedText || ''),
        engine: msg.engine ? String(msg.engine) : 'webrtc',
        latencyMs: typeof msg.latencyMs === 'number' ? msg.latencyMs : undefined,
      });
    }
  }

  private async acquireAudioStream(): Promise<MediaStream> {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      this.startAudioMeter(stream);
      return stream;
    } catch {
      // Mikrofon yoksa veya izin verilmediyse sessiz WebAudio akışı ile DataChannel + WebRTC'yi çalışır tut
      this.pushLog('info', 'Mikrofon erişimi yok; sessiz WebRTC ses kanalı ile devam ediliyor.');
      const ctx = new AudioContext();
      this.audioCtx = ctx;
      const dest = ctx.createMediaStreamDestination();
      return dest.stream;
    }
  }

  private startAudioMeter(stream: MediaStream): void {
    try {
      const ctx = new AudioContext();
      this.audioCtx = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      this.meterTimer = window.setInterval(() => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) sum += data[i];
        const avg = sum / data.length;
        const pct = Math.min(100, Math.round((avg / 128) * 100));
        this.emitAudioLevel(this.state.isMuted || this.state.isOnHold ? 0 : pct);
      }, 120);
    } catch {
      // AudioContext desteklenmiyorsa atla
    }
  }

  private async createPeerConnection(peerExt: string, isCaller: boolean): Promise<RTCPeerConnection> {
    this.localStream = await this.acquireAudioStream();

    const pc = new RTCPeerConnection({
      iceServers: this.stunServers.map((url) => ({ urls: url })),
    });
    this.pc = pc;

    for (const track of this.localStream.getTracks()) {
      pc.addTrack(track, this.localStream);
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.sendSignal({
          type: 'ice',
          to: peerExt,
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (ev) => {
      if (this.audioElement && ev.streams[0]) {
        this.audioElement.srcObject = ev.streams[0];
        this.audioElement.play().catch(() => {});
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        this.updateState({ callState: 'in_call', callStartedAt: Date.now() });
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        this.pushLog('info', `WebRTC bağlantı durumu: ${pc.connectionState}`);
      }
    };

    if (isCaller) {
      const dc = pc.createDataChannel('translation');
      this.attachDataChannel(dc, peerExt);
    } else {
      pc.ondatachannel = (ev) => {
        this.attachDataChannel(ev.channel, peerExt);
      };
    }

    return pc;
  }

  private attachDataChannel(dc: RTCDataChannel, peerExt: string): void {
    this.dataChannel = dc;
    dc.onopen = () => {
      this.pushLog('info', `P2P çeviri veri kanalı açıldı (Dahili ${peerExt}).`);
    };
    dc.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.data || '')) as PeerSubtitlePayload;
        if (parsed.translatedText) {
          this.emitSubtitle({
            from: parsed.from || peerExt,
            originalText: parsed.originalText,
            translatedText: parsed.translatedText,
            engine: parsed.engine || 'p2p',
            latencyMs: parsed.latencyMs,
          });
        }
      } catch {
        // yoksay
      }
    };
  }

  private async flushPendingCandidates(pc: RTCPeerConnection): Promise<void> {
    for (const cand of this.pendingCandidates) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // yoksay
      }
    }
    this.pendingCandidates = [];
  }

  private cleanupCall(): void {
    if (this.meterTimer !== null) {
      window.clearInterval(this.meterTimer);
      this.meterTimer = null;
    }
    this.emitAudioLevel(0);

    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    if (this.dataChannel) {
      try {
        this.dataChannel.close();
      } catch {
        // yoksay
      }
      this.dataChannel = null;
    }
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // yoksay
      }
      this.pc = null;
    }
    if (this.localStream) {
      for (const t of this.localStream.getTracks()) t.stop();
      this.localStream = null;
    }
    if (this.audioElement) {
      this.audioElement.srcObject = null;
      this.audioElement.muted = false;
    }
    this.pendingOffer = null;
    this.pendingCandidates = [];
    this.activePeer = null;

    this.updateState({
      callState: 'idle',
      callDirection: null,
      remoteParty: '',
      isMuted: false,
      isOnHold: false,
      callStartedAt: null,
    });
  }

  private sendSignal(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private updateState(partial: Partial<SipPhoneSnapshot>): void {
    this.state = {
      ...this.state,
      ...partial,
      registrationState: (partial.registrationState ??
        this.state.registrationState) as RegistrationState,
      callState: (partial.callState ?? this.state.callState) as CallState,
      callDirection:
        partial.callDirection !== undefined
          ? (partial.callDirection as CallDirection)
          : this.state.callDirection,
    };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private emitPeers(): void {
    for (const listener of this.peersListeners) {
      listener(this.onlinePeers);
    }
  }

  private emitAudioLevel(level: number): void {
    for (const listener of this.levelListeners) {
      listener(level);
    }
  }

  private emitSubtitle(payload: PeerSubtitlePayload): void {
    for (const listener of this.subtitleListeners) {
      listener(payload);
    }
  }

  private pushLog(level: SipLogEntry['level'], message: string): void {
    const entry: SipLogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: new Date().toLocaleTimeString('tr-TR'),
      level,
      message,
    };
    this.updateState({
      logs: [entry, ...this.state.logs].slice(0, 60),
    });
  }
}
