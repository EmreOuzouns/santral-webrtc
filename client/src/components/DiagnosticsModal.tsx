import { useState } from 'react';
import { Activity, RefreshCw, X } from 'lucide-react';
import { api } from '../core/api';
import type { SixGTelemetry, SixGWsState } from '../core/SixGStreamClient';
import type { SubtitleItem } from '../hooks/useVoiceTranslation';

interface DiagnosticsModalProps {
  open: boolean;
  onClose: () => void;
  apiConfigured: boolean;
  claudeConfigured: boolean;
  fallbackWebhookConfigured: boolean;
  sixGMode: 'local' | 'remote';
  sixGWsState: SixGWsState;
  telemetry: SixGTelemetry | null;
  cacheHits: number;
  claudeHits: number;
  freeApiHits: number;
  subtitles: SubtitleItem[];
}

function avgLatency(items: SubtitleItem[]): string {
  const nums = items
    .map((i) => i.translateLatencyMs)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (nums.length === 0) return '-';
  const sum = nums.reduce((a, b) => a + b, 0);
  return `${Math.round(sum / nums.length)} ms`;
}

export function DiagnosticsModal({
  open,
  onClose,
  apiConfigured,
  claudeConfigured,
  fallbackWebhookConfigured,
  sixGMode,
  sixGWsState,
  telemetry,
  cacheHits,
  claudeHits,
  freeApiHits,
  subtitles,
}: DiagnosticsModalProps) {
  const [testing, setTesting] = useState(false);
  const [healthText, setHealthText] = useState<string | null>(null);

  if (!open) return null;

  const cacheItems = subtitles.filter((s) => s.engine === 'cache');
  const claudeItems = subtitles.filter((s) => s.engine === 'claude');
  const freeItems = subtitles.filter((s) => s.engine === 'mymemory' || s.engine === 'offline');

  const lastSub = subtitles[0];
  const lastText = lastSub?.text || 'Emergency help is needed';
  const payloadBytes = new TextEncoder().encode(lastText).length;
  const wordCount = Math.max(1, lastText.trim().split(/\s+/).length);
  const estSec = Math.max(0.8, wordCount / 2.4);
  const rawPcmBytes = lastSub?.rawPcmBytes || Math.round(estSec * 32000);
  const opusBytes = Math.round(estSec * 3000);
  const savingVsPcm = Math.max(0, Math.min(99.99, (1 - payloadBytes / rawPcmBytes) * 100));
  const opusBarW = Math.max(24, (opusBytes / rawPcmBytes) * 640);
  const textBarW = Math.max(10, (payloadBytes / rawPcmBytes) * 640);

  const runHealthCheck = async () => {
    setTesting(true);
    setHealthText(null);
    try {
      const res = await api.checkHealth(apiConfigured);
      setHealthText(
        `API aktif. Yerel WebRTC dahili: ${res.onlineLocalPeers ?? 0}, Ücretsiz Çeviri: Hazır, Webhook: ${
          res.fallbackWebhookConfigured ? 'Aktif' : 'Yerel Kuyruk'
        }, NCVAV: ${res.apiConfigured ? 'Hazır' : 'Opsiyonel'}.`,
      );
    } catch (err) {
      setHealthText(err instanceof Error ? err.message : 'Sağlık kontrolü başarısız.');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="İletim ve Fiziksel 6G Karşılaştırması"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>İletim ve Fiziksel 6G Kanal Karşılaştırması</h2>
            <p>
              3 kademeli çeviri motoru (Önbellek, Claude, MyMemory), fiziksel FSPL/Shannon hesabı ve gerçek PCM veri boyutu özeti.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Kapat">
            <X size={16} />
          </button>
        </div>

        <div className="modal-section">
          <h3>Çeviri Motoru ve Kanal Karşılaştırması</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Metrik</th>
                  <th>Yerel Önbellek</th>
                  <th>Ücretsiz Yedek</th>
                  <th>Claude API</th>
                  <th>Fiziksel 6G Hattı</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Ortalama Gecikme</strong></td>
                  <td className="mono">{cacheItems.length ? avgLatency(cacheItems) : '< 5 ms'}</td>
                  <td className="mono">{freeItems.length ? avgLatency(freeItems) : '250-700 ms'}</td>
                  <td className="mono">{claudeItems.length ? avgLatency(claudeItems) : '350-900 ms'}</td>
                  <td className="mono">
                    {telemetry?.latencyMs !== undefined && telemetry?.latencyMs !== null
                      ? `${telemetry.latencyMs.toFixed(2)} ms`
                      : '-'}
                  </td>
                </tr>
                <tr>
                  <td><strong>Oturum Kullanımı</strong></td>
                  <td className="mono">{cacheHits}</td>
                  <td className="mono">{freeApiHits}</td>
                  <td className="mono">{claudeHits}</td>
                  <td className="mono">{telemetry?.layer || '-'}</td>
                </tr>
                <tr>
                  <td><strong>Kanal Bütçesi</strong></td>
                  <td>Tarayıcı RAM</td>
                  <td>MyMemory REST</td>
                  <td>Anthropic API</td>
                  <td className="mono">
                    FSPL {telemetry?.fsplDb ?? '-'} dB · SNR {telemetry?.snrDb ?? '-'} dB
                  </td>
                </tr>
                <tr className="highlight-row">
                  <td><strong>Durum</strong></td>
                  <td><span className="badge ok">HAZIR</span></td>
                  <td><span className="badge ok">ANAHTARSIZ</span></td>
                  <td>
                    <span className={`badge ${claudeConfigured ? 'ok' : 'warn'}`}>
                      {claudeConfigured ? 'TANIMLI' : 'OPSİYONEL'}
                    </span>
                  </td>
                  <td>
                    <span className={`badge ${telemetry?.scenario === 'outage' ? 'err' : 'ok'}`}>
                      {telemetry?.scenario === 'outage'
                        ? 'FALLBACK'
                        : `${telemetry?.capacityMbps ?? 0} Mbps`}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="modal-section">
          <h3>Veri Boyutu Karşılaştırması (Gerçek Konuşma Süresi: {estSec.toFixed(1)} sn)</h3>
          <p className="card-hint" style={{ marginBottom: 10 }}>
            Örnek metin: <span className="mono">{payloadBytes} bayt</span>, 16 kHz PCM ham sese göre (
            <span className="mono">{(rawPcmBytes / 1024).toFixed(1)} KB</span>) %{savingVsPcm.toFixed(2)} tasarruf.
          </p>
          <svg
            viewBox="0 0 640 122"
            width="100%"
            height="122"
            role="img"
            aria-label="Ham PCM ses, Opus ses ve anlamsal metin boyutu karşılaştırması"
          >
            <text x="0" y="15" fontSize="12" fill="var(--text-secondary)" fontWeight="600">
              Ham 16 kHz PCM Ses ({(rawPcmBytes / 1024).toFixed(1)} KB)
            </text>
            <rect x="0" y="23" width="640" height="13" rx="6" fill="var(--border-strong)" />
            <rect x="0" y="23" width="640" height="13" rx="6" fill="var(--coral)" opacity="0.88" />

            <text x="0" y="57" fontSize="12" fill="var(--text-secondary)" fontWeight="600">
              Sıkıştırılmış 24 kbps Opus Ses ({(opusBytes / 1024).toFixed(1)} KB)
            </text>
            <rect x="0" y="65" width="640" height="13" rx="6" fill="var(--border-strong)" />
            <rect x="0" y="65" width={opusBarW} height="13" rx="6" fill="var(--amber)" />

            <text x="0" y="99" fontSize="12" fill="var(--text-secondary)" fontWeight="600">
              Gönderilen Anlamsal Metin ({payloadBytes} bayt)
            </text>
            <rect x="0" y="107" width="640" height="13" rx="6" fill="var(--border-strong)" />
            <rect x="0" y="107" width={textBarW} height="13" rx="6" fill="var(--signal)" />
          </svg>
        </div>

        <div className="modal-section">
          <div className="card-head" style={{ marginBottom: 8 }}>
            <h3 style={{ marginBottom: 0 }}>Canlı Bağlantı Kontrolü</h3>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={testing}
              onClick={() => void runHealthCheck()}
            >
              <RefreshCw size={13} /> {testing ? 'Test Ediliyor...' : 'Sunucuyu Test Et'}
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <span className="badge ok">
              <Activity size={12} /> Yerel WebRTC + Ücretsiz Çeviri: Hazır
            </span>
            <span className={`badge ${sixGWsState === 'connected' ? 'ok' : 'warn'}`}>
              6G WS ({sixGMode}): {sixGWsState}
            </span>
            <span className={`badge ${fallbackWebhookConfigured ? 'ok' : ''}`}>
              Fallback: {fallbackWebhookConfigured ? 'Webhook Aktif' : 'Yerel Kuyruk'}
            </span>
            <span className={`badge ${apiConfigured ? 'ok' : ''}`}>
              NCVAV SIP: {apiConfigured ? 'Hazır' : 'Opsiyonel'}
            </span>
          </div>
          {healthText && (
            <div className="alert info" style={{ marginTop: 10 }}>
              {healthText}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
