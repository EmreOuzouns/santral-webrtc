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
  sixGMode: 'local' | 'remote';
  sixGWsState: SixGWsState;
  telemetry: SixGTelemetry | null;
  cacheHits: number;
  claudeHits: number;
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
  sixGMode,
  sixGWsState,
  telemetry,
  cacheHits,
  claudeHits,
  subtitles,
}: DiagnosticsModalProps) {
  const [testing, setTesting] = useState(false);
  const [healthText, setHealthText] = useState<string | null>(null);

  if (!open) return null;

  const cacheItems = subtitles.filter((s) => s.engine === 'cache');
  const claudeItems = subtitles.filter((s) => s.engine === 'claude');
  const lastText = subtitles[0]?.text || 'Acil yardim gerekiyor';
  const payloadBytes = new TextEncoder().encode(lastText).length;
  const rawAudioBytes = 1200 * 1024;
  const savingPct = Math.max(0, Math.min(99.9, (1 - payloadBytes / rawAudioBytes) * 100));
  const textBarWidth = Math.max(2, (payloadBytes / rawAudioBytes) * 100);

  const runHealthCheck = async () => {
    setTesting(true);
    setHealthText(null);
    try {
      const res = await api.checkHealth(apiConfigured);
      setHealthText(
        `API yanıt verdi. NCVAV: ${res.apiConfigured ? 'Hazır' : 'Token eksik'}, Claude: ${
          res.claudeConfigured ? 'Hazır' : 'Key eksik'
        }.`,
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
      aria-label="İletim ve Sistem Karşılaştırması"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>İletim ve Çeviri Karşılaştırması</h2>
            <p>
              Yerel önbellek, Claude API, 6G simülatörü ve SMS Fallback metriklerinin bu oturumdaki özeti.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Kapat">
            <X size={16} />
          </button>
        </div>

        <div className="modal-section">
          <h3>Yol Karşılaştırması</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Metrik</th>
                  <th>Yerel Önbellek</th>
                  <th>Claude API</th>
                  <th>6G Kanalı</th>
                  <th>SMS Fallback</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Ortalama Gecikme</strong></td>
                  <td className="mono">{cacheItems.length ? avgLatency(cacheItems) : '< 5 ms'}</td>
                  <td className="mono">{claudeItems.length ? avgLatency(claudeItems) : '350-900 ms'}</td>
                  <td className="mono">
                    {telemetry?.latencyMs !== undefined && telemetry?.latencyMs !== null
                      ? `${telemetry.latencyMs.toFixed(1)} ms`
                      : '1.8 ms'}
                  </td>
                  <td className="mono">~42 ms (simüle)</td>
                </tr>
                <tr>
                  <td><strong>Oturum Kullanımı</strong></td>
                  <td className="mono">{cacheHits}</td>
                  <td className="mono">{claudeHits}</td>
                  <td className="mono">{subtitles.length} paket</td>
                  <td className="mono">{telemetry?.scenario === 'outage' ? 'Aktif' : 'Beklemede'}</td>
                </tr>
                <tr>
                  <td><strong>Bağımlılık</strong></td>
                  <td>Tarayıcı belleği</td>
                  <td>Anthropic API</td>
                  <td>{sixGMode === 'local' ? 'Yerel WebSocket' : 'Uzak 6G Servisi'}</td>
                  <td>Hedef telefon numarası</td>
                </tr>
                <tr className="highlight-row">
                  <td><strong>Durum</strong></td>
                  <td><span className="badge ok">HAZIR</span></td>
                  <td>
                    <span className={`badge ${claudeConfigured ? 'ok' : 'warn'}`}>
                      {claudeConfigured ? 'HAZIR' : 'KEY EKSİK'}
                    </span>
                  </td>
                  <td>
                    <span className={`badge ${sixGWsState === 'connected' ? 'ok' : 'warn'}`}>
                      {sixGWsState === 'connected' ? 'BAĞLI' : sixGWsState.toUpperCase()}
                    </span>
                  </td>
                  <td>
                    <span className={`badge ${telemetry?.scenario === 'outage' ? 'err' : ''}`}>
                      {telemetry?.scenario === 'outage' ? 'ÇÖKÜŞ MODU' : 'NORMAL'}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="modal-section">
          <h3>Veri Boyutu Karşılaştırması (Ham Ses vs Anlamsal Metin)</h3>
          <p className="card-hint" style={{ marginBottom: 10 }}>
            Örnek paket: <span className="mono">{payloadBytes} bayt</span> metin, <span className="mono">1200 KB</span> ham ses yerine iletildi (%{savingPct.toFixed(2)} tasarruf).
          </p>
          <svg
            viewBox="0 0 640 84"
            width="100%"
            height="84"
            role="img"
            aria-label="Ham ses ve metin veri boyutu karşılaştırması"
          >
            <text x="0" y="16" fontSize="12" fill="#4c6261" fontWeight="600">
              Ham Ses (1200 KB)
            </text>
            <rect x="0" y="24" width="640" height="14" rx="7" fill="#d7e1de" />
            <rect x="0" y="24" width="640" height="14" rx="7" fill="#c2410c" opacity="0.82" />

            <text x="0" y="58" fontSize="12" fill="#4c6261" fontWeight="600">
              Gönderilen Metin ({payloadBytes} bayt)
            </text>
            <rect x="0" y="66" width="640" height="14" rx="7" fill="#d7e1de" />
            <rect
              x="0"
              y="66"
              width={Math.max(14, (textBarWidth / 100) * 640)}
              height="14"
              rx="7"
              fill="#0f766e"
            />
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
            <span className={`badge ${apiConfigured ? 'ok' : 'warn'}`}>
              <Activity size={12} /> NCVAV: {apiConfigured ? 'Hazır' : 'Token Eksik'}
            </span>
            <span className={`badge ${claudeConfigured ? 'ok' : 'warn'}`}>
              Claude API: {claudeConfigured ? 'Hazır' : 'Key Eksik'}
            </span>
            <span className={`badge ${sixGWsState === 'connected' ? 'ok' : 'warn'}`}>
              6G WS ({sixGMode}): {sixGWsState}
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
