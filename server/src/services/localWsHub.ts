import { createHash } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import {
  computeChannelMetrics,
  type ChannelConfig,
  type ChannelMetrics,
  type EnvironmentId,
  type FrequencyBandId,
} from './channelModel.js';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  if (len < 126) {
    const header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
    return Buffer.concat([header, payload]);
  }
  if (len < 65536) {
    const header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
    return Buffer.concat([header, payload]);
  }
  const header = Buffer.alloc(10);
  header[0] = 0x80 | opcode;
  header[1] = 127;
  header.writeBigUInt64BE(BigInt(len), 2);
  return Buffer.concat([header, payload]);
}

function encodeTextFrame(text: string): Buffer {
  return encodeFrame(0x1, Buffer.from(text, 'utf8'));
}

/**
 * RFC 6455 istemci çerçevelerini (maskeli) ayrıştırır.
 * Tamponda eksik çerçeve varsa kalan tamponu döner.
 */
function decodeFrames(buffer: Buffer): {
  frames: Array<{ opcode: number; payload: Buffer }>;
  remaining: Buffer;
} {
  const frames: Array<{ opcode: number; payload: Buffer }> = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const byte1 = buffer[offset];
    const byte2 = buffer[offset + 1];
    const opcode = byte1 & 0x0f;
    const masked = (byte2 & 0x80) !== 0;
    let payloadLen = byte2 & 0x7f;
    let headerLen = 2;

    if (payloadLen === 126) {
      if (offset + 4 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (payloadLen === 127) {
      if (offset + 10 > buffer.length) break;
      payloadLen = Number(buffer.readBigUInt64BE(offset + 2));
      headerLen = 10;
    }

    const maskLen = masked ? 4 : 0;
    const totalLen = headerLen + maskLen + payloadLen;
    if (offset + totalLen > buffer.length) break;

    let payload = Buffer.from(
      buffer.subarray(offset + headerLen + maskLen, offset + totalLen),
    );
    if (masked) {
      const mask = buffer.subarray(offset + headerLen, offset + headerLen + 4);
      for (let i = 0; i < payload.length; i += 1) {
        payload[i] ^= mask[i & 3];
      }
    }

    frames.push({ opcode, payload });
    offset += totalLen;
  }

  return { frames, remaining: buffer.subarray(offset) };
}

export interface WebRtcPeerInfo {
  extension: string;
  displayName: string;
  connectedAt: string;
  inCallWith: string | null;
}

interface SignalingClient {
  socket: Duplex;
  extension: string | null;
  displayName: string;
  connectedAt: string;
  inCallWith: string | null;
}

class LocalWsHub {
  private sixGClients = new Set<Duplex>();
  private signalingClients = new Map<Duplex, SignalingClient>();
  private timer: NodeJS.Timeout | null = null;
  private lastSavingPct = 99.6;

  private channelConfig: ChannelConfig = {
    band: 'thz',
    distanceM: 120,
    environment: 'los',
  };

  public attach(server: Server): void {
    server.on('upgrade', (req: IncomingMessage, socket: Duplex) => {
      const reqUrl = (req.url || '').split('?')[0];
      if (reqUrl !== '/ws/6g/stream' && reqUrl !== '/ws/webrtc') {
        socket.destroy();
        return;
      }

      const key = req.headers['sec-websocket-key'];
      if (!key || Array.isArray(key)) {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      const accept = createHash('sha1').update(`${key}${WS_GUID}`).digest('base64');
      socket.write(
        [
          'HTTP/1.1 101 Switching Protocols',
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Accept: ${accept}`,
          '\r\n',
        ].join('\r\n'),
      );

      if (reqUrl === '/ws/6g/stream') {
        this.attachSixGClient(socket);
      } else {
        this.attachSignalingClient(socket);
      }
    });

    if (!this.timer) {
      this.timer = setInterval(() => {
        if (this.sixGClients.size > 0) {
          this.broadcastSixG({ type: 'telemetry', data: this.buildTelemetryPayload() });
        }
      }, 2000);
      this.timer.unref();
    }

    server.on('close', () => {
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
    });
  }

  private attachSixGClient(socket: Duplex): void {
    this.sixGClients.add(socket);
    this.sendTo(socket, { type: 'telemetry', data: this.buildTelemetryPayload() });

    let rxBuf: Buffer = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      rxBuf = Buffer.concat([rxBuf, chunk]);
      const { frames, remaining } = decodeFrames(rxBuf);
      rxBuf = Buffer.from(remaining);
      for (const frame of frames) {
        if (frame.opcode === 0x8) {
          this.sixGClients.delete(socket);
          socket.end();
        } else if (frame.opcode === 0x9) {
          socket.write(encodeFrame(0xa, frame.payload)); // pong
        }
      }
    });

    socket.on('close', () => this.sixGClients.delete(socket));
    socket.on('error', () => this.sixGClients.delete(socket));
  }

  private attachSignalingClient(socket: Duplex): void {
    const client: SignalingClient = {
      socket,
      extension: null,
      displayName: '',
      connectedAt: new Date().toLocaleTimeString('tr-TR'),
      inCallWith: null,
    };
    this.signalingClients.set(socket, client);
    this.sendTo(socket, { type: 'peers', peers: this.getOnlinePeers() });

    let rxBuf: Buffer = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      rxBuf = Buffer.concat([rxBuf, chunk]);
      const { frames, remaining } = decodeFrames(rxBuf);
      rxBuf = Buffer.from(remaining);

      for (const frame of frames) {
        if (frame.opcode === 0x8) {
          this.removeSignalingClient(socket);
          socket.end();
        } else if (frame.opcode === 0x9) {
          socket.write(encodeFrame(0xa, frame.payload));
        } else if (frame.opcode === 0x1) {
          this.handleSignalingMessage(client, frame.payload.toString('utf8'));
        }
      }
    });

    socket.on('close', () => this.removeSignalingClient(socket));
    socket.on('error', () => this.removeSignalingClient(socket));
  }

  private removeSignalingClient(socket: Duplex): void {
    const client = this.signalingClients.get(socket);
    if (!client) return;
    this.signalingClients.delete(socket);

    if (client.inCallWith && client.extension) {
      const peer = this.findPeerByExtension(client.inCallWith);
      if (peer) {
        peer.inCallWith = null;
        this.sendTo(peer.socket, {
          type: 'hangup',
          from: client.extension,
          reason: 'Karşı taraf bağlantıyı kapattı.',
        });
      }
    }
    this.broadcastPeers();
  }

  private findPeerByExtension(ext: string): SignalingClient | null {
    const target = ext.trim();
    for (const c of this.signalingClients.values()) {
      if (c.extension === target) return c;
    }
    return null;
  }

  private handleSignalingMessage(client: SignalingClient, raw: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = String(msg.type || '');
    if (type === 'register') {
      const ext = String(msg.extension || '').trim();
      const displayName = String(msg.displayName || ext).trim();
      if (!ext) {
        this.sendTo(client.socket, { type: 'error', message: 'Dahili numara boş olamaz.' });
        return;
      }

      // Aynı dahili başka açık sekmede varsa onu düşür
      const existing = this.findPeerByExtension(ext);
      if (existing && existing.socket !== client.socket) {
        this.sendTo(existing.socket, {
          type: 'error',
          message: `Dahili ${ext} başka bir sekmede açıldığı için oturum kapatıldı.`,
        });
        existing.extension = null;
      }

      client.extension = ext;
      client.displayName = displayName;
      this.sendTo(client.socket, {
        type: 'registered',
        extension: ext,
        displayName,
        peers: this.getOnlinePeers(),
      });
      this.broadcastPeers();
      return;
    }

    if (!client.extension) {
      this.sendTo(client.socket, { type: 'error', message: 'Önce bir dahili ile kayıt olun.' });
      return;
    }

    const to = String(msg.to || '').trim();
    const target = this.findPeerByExtension(to);
    if (!target) {
      this.sendTo(client.socket, {
        type: 'peer-offline',
        to,
        message: `Dahili ${to} şu anda çevrimiçi değil.`,
      });
      return;
    }

    if (type === 'offer') {
      client.inCallWith = target.extension;
      target.inCallWith = client.extension;
      this.sendTo(target.socket, {
        type: 'offer',
        from: client.extension,
        fromName: client.displayName,
        sdp: msg.sdp,
      });
      this.broadcastPeers();
      return;
    }

    if (type === 'answer') {
      client.inCallWith = target.extension;
      target.inCallWith = client.extension;
      this.sendTo(target.socket, {
        type: 'answer',
        from: client.extension,
        sdp: msg.sdp,
      });
      this.broadcastPeers();
      return;
    }

    if (type === 'ice') {
      this.sendTo(target.socket, {
        type: 'ice',
        from: client.extension,
        candidate: msg.candidate,
      });
      return;
    }

    if (type === 'hangup' || type === 'reject') {
      client.inCallWith = null;
      if (target.inCallWith === client.extension) {
        target.inCallWith = null;
      }
      this.sendTo(target.socket, {
        type: 'hangup',
        from: client.extension,
        reason: type === 'reject' ? 'Çağrı reddedildi.' : 'Çağrı sonlandırıldı.',
      });
      this.broadcastPeers();
      return;
    }

    if (type === 'subtitle') {
      this.sendTo(target.socket, {
        type: 'subtitle',
        from: client.extension,
        originalText: msg.originalText,
        translatedText: msg.translatedText,
        engine: msg.engine,
        latencyMs: msg.latencyMs,
      });
    }
  }

  public getOnlinePeers(): WebRtcPeerInfo[] {
    const peers: WebRtcPeerInfo[] = [];
    for (const c of this.signalingClients.values()) {
      if (c.extension) {
        peers.push({
          extension: c.extension,
          displayName: c.displayName,
          connectedAt: c.connectedAt,
          inCallWith: c.inCallWith,
        });
      }
    }
    return peers;
  }

  private broadcastPeers(): void {
    const payload = { type: 'peers', peers: this.getOnlinePeers() };
    for (const socket of this.signalingClients.keys()) {
      this.sendTo(socket, payload);
    }
  }

  // ==================== 6G PHYSICAL CHANNEL STATE ====================

  public updateChannel(partial: Partial<ChannelConfig>): ChannelMetrics {
    const validBands: FrequencyBandId[] = ['sub6', 'mmwave', 'thz', 'ntn'];
    const validEnvs: EnvironmentId[] = ['los', 'nlos', 'rain', 'outage'];

    if (partial.band && validBands.includes(partial.band)) {
      this.channelConfig.band = partial.band;
    }
    if (partial.environment && validEnvs.includes(partial.environment)) {
      this.channelConfig.environment = partial.environment;
    }
    if (typeof partial.distanceM === 'number' && Number.isFinite(partial.distanceM)) {
      this.channelConfig.distanceM = Math.max(5, Math.min(2000, Math.round(partial.distanceM)));
    }

    const metrics = this.getChannelMetrics();
    this.broadcastSixG({ type: 'telemetry', data: this.buildTelemetryPayload() });
    return metrics;
  }

  public setScenario(scenario: 'normal' | 'outage'): ChannelMetrics {
    return this.updateChannel({
      environment: scenario === 'outage' ? 'outage' : 'los',
    });
  }

  public getChannelConfig(): ChannelConfig {
    return { ...this.channelConfig };
  }

  public getChannelMetrics(withJitter = false): ChannelMetrics {
    const jitter = withJitter ? (Math.random() - 0.5) * 0.7 : 0;
    return computeChannelMetrics(this.channelConfig, jitter);
  }

  public recordTransmission(savingPct: number): ChannelMetrics {
    this.lastSavingPct = Number(savingPct.toFixed(2));
    return this.getChannelMetrics(true);
  }

  public broadcastSixG(payload: unknown): void {
    if (this.sixGClients.size === 0) return;
    const frame = encodeTextFrame(JSON.stringify(payload));
    for (const client of this.sixGClients) {
      try {
        if (!client.destroyed) {
          client.write(frame);
        } else {
          this.sixGClients.delete(client);
        }
      } catch {
        this.sixGClients.delete(client);
      }
    }
  }

  private sendTo(socket: Duplex, payload: unknown): void {
    try {
      if (!socket.destroyed) {
        socket.write(encodeTextFrame(JSON.stringify(payload)));
      }
    } catch {
      this.sixGClients.delete(socket);
      this.signalingClients.delete(socket);
    }
  }

  private buildTelemetryPayload() {
    const m = this.getChannelMetrics(true);
    return {
      band: m.band,
      band_label: m.bandLabel,
      frequency_ghz: m.frequencyGhz,
      bandwidth_mhz: m.bandwidthMhz,
      distance_m: m.distanceM,
      environment: m.environment,
      scenario: m.scenario,
      layer: m.layer,
      fspl_db: m.fsplDb,
      total_path_loss_db: m.totalPathLossDb,
      snr_db: m.snrDb,
      capacity_mbps: m.capacityMbps,
      latency_ms: m.latencyMs,
      packet_loss_pct: m.packetLossPct,
      semcom_saving_pct: this.lastSavingPct,
    };
  }
}

export const localWsHub = new LocalWsHub();
