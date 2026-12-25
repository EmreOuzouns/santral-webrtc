import { createHash } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeTextFrame(text: string): Buffer {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;

  if (len < 126) {
    const header = Buffer.alloc(2);
    header[0] = 0x81; // FIN + text frame
    header[1] = len;
    return Buffer.concat([header, payload]);
  }

  if (len < 65536) {
    const header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
    return Buffer.concat([header, payload]);
  }

  const header = Buffer.alloc(10);
  header[0] = 0x81;
  header[1] = 127;
  header.writeBigUInt64BE(BigInt(len), 2);
  return Buffer.concat([header, payload]);
}

export interface LocalTelemetryState {
  scenario: 'normal' | 'outage';
  layer: string;
  snrDb: number;
  latencyMs: number;
  packetLossPct: number;
  semComSavingPct: number;
}

class LocalWsHub {
  private clients = new Set<Duplex>();
  private timer: NodeJS.Timeout | null = null;
  private state: LocalTelemetryState = {
    scenario: 'normal',
    layer: '6G-THz (Yerel)',
    snrDb: 28.4,
    latencyMs: 1.8,
    packetLossPct: 0.1,
    semComSavingPct: 99.6,
  };

  public attach(server: Server, path = '/ws/6g/stream'): void {
    server.on('upgrade', (req: IncomingMessage, socket: Duplex) => {
      const reqUrl = (req.url || '').split('?')[0];
      if (reqUrl !== path) {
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

      this.clients.add(socket);

      // İlk bağlantıda güncel telemetriyi hemen gönder
      this.sendTo(socket, { type: 'telemetry', data: this.buildTelemetry() });

      socket.on('data', (buf: Buffer) => {
        // RFC 6455 close frame (0x8)
        if (buf.length > 0 && (buf[0] & 0x0f) === 0x08) {
          this.clients.delete(socket);
          socket.end();
        }
      });

      socket.on('close', () => this.clients.delete(socket));
      socket.on('error', () => this.clients.delete(socket));
    });

    if (!this.timer) {
      this.timer = setInterval(() => {
        if (this.clients.size > 0) {
          this.broadcast({ type: 'telemetry', data: this.buildTelemetry() });
        }
      }, 2500);
    }
  }

  public setScenario(scenario: 'normal' | 'outage'): LocalTelemetryState {
    this.state.scenario = scenario;
    if (scenario === 'outage') {
      this.state.layer = 'SMS Fallback';
      this.state.snrDb = 4.2;
      this.state.latencyMs = 42.0;
      this.state.packetLossPct = 38.0;
    } else {
      this.state.layer = '6G-THz (Yerel)';
      this.state.snrDb = 28.4;
      this.state.latencyMs = 1.8;
      this.state.packetLossPct = 0.1;
    }
    this.broadcast({ type: 'telemetry', data: this.buildTelemetry() });
    return this.getState();
  }

  public getState(): LocalTelemetryState {
    return { ...this.state };
  }

  public recordTransmission(savingPct: number): LocalTelemetryState {
    this.state.semComSavingPct = Number(savingPct.toFixed(2));
    return this.getState();
  }

  public broadcast(payload: unknown): void {
    if (this.clients.size === 0) return;
    const frame = encodeTextFrame(JSON.stringify(payload));
    for (const client of this.clients) {
      try {
        if (!client.destroyed) {
          client.write(frame);
        } else {
          this.clients.delete(client);
        }
      } catch {
        this.clients.delete(client);
      }
    }
  }

  private sendTo(socket: Duplex, payload: unknown): void {
    try {
      if (!socket.destroyed) {
        socket.write(encodeTextFrame(JSON.stringify(payload)));
      }
    } catch {
      this.clients.delete(socket);
    }
  }

  private buildTelemetry() {
    const jitter = () => (Math.random() - 0.5) * 0.8;
    const snr = Math.max(1, Number((this.state.snrDb + jitter()).toFixed(1)));
    const lat = Math.max(
      0.6,
      Number((this.state.latencyMs + jitter() * (this.state.scenario === 'outage' ? 4 : 0.4)).toFixed(1)),
    );
    return {
      scenario: this.state.scenario,
      layer: this.state.layer,
      snr_db: snr,
      latency_ms: lat,
      packet_loss_pct: this.state.packetLossPct,
      semcom_saving_pct: this.state.semComSavingPct,
    };
  }
}

export const localWsHub = new LocalWsHub();
