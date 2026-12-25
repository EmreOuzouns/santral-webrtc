import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Phone,
  PhoneOff,
  RefreshCw,
  RotateCcw,
  Terminal,
  Users,
} from 'lucide-react';
import {
  api,
  type FallbackLogItem,
  type RegisterStatusItem,
  type TalkStatusItem,
} from '../core/api';
import type { LocalPeerInfo } from '../core/LocalWebRtcEngine';
import type { SipLogEntry } from '../core/SipPhoneEngine';
import type { PhoneMode } from '../hooks/useSipPhone';

interface LiveStatusPanelProps {
  phoneMode: PhoneMode;
  apiConfigured: boolean;
  canCall: boolean;
  currentExtension: string;
  localPeers: LocalPeerInfo[];
  logs: SipLogEntry[];
  refreshSignal: number;
  fallbackSignal: number;
  onQuickCall: (extension: string) => void;
  compactPeersOnly?: boolean;
}

export function LiveStatusPanel({
  phoneMode,
  apiConfigured,
  canCall,
  currentExtension,
  localPeers,
  logs,
  refreshSignal,
  fallbackSignal,
  onQuickCall,
  compactPeersOnly = false,
}: LiveStatusPanelProps) {
  const [registered, setRegistered] = useState<RegisterStatusItem[]>([]);
  const [talks, setTalks] = useState<TalkStatusItem[]>([]);
  const [fallbackItems, setFallbackItems] = useState<FallbackLogItem[]>([]);
  const [webhookConfigured, setWebhookConfigured] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (!compactPeersOnly) {
        const fbRes = await api.getFallbackLog();
        setFallbackItems(fbRes.items || []);
        setWebhookConfigured(Boolean(fbRes.webhookConfigured));
      }

      if (phoneMode === 'sip' && apiConfigured) {
        const res = await api.getExtensionsStatus();
        setRegistered(Array.isArray(res.registerstatus) ? res.registerstatus : []);
        setTalks(Array.isArray(res.extensionstalk) ? res.extensionstalk : []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Durum bilgisi alınamadı.');
    } finally {
      setLoading(false);
    }
  }, [phoneMode, apiConfigured, compactPeersOnly]);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus, refreshSignal, fallbackSignal]);

  const handleApiHangup = async (uniqueid?: string) => {
    if (!uniqueid) return;
    try {
      await api.hangupByUniqueId(uniqueid);
      void fetchStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Çağrı sonlandırılamadı.');
    }
  };

  const handleRetryFallback = async (id: string) => {
    try {
      await api.retryFallbackItem(id);
      void fetchStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Yeniden gönderilemedi.');
    }
  };

  return (
    <section className="card">
      <div className="card-head">
        <div className="card-title">
          {compactPeersOnly ? <Users size={16} /> : <Activity size={16} />}
          {compactPeersOnly ? `Çevrimiçi Dahililer (${phoneMode === 'local' ? localPeers.length : registered.length})` : 'Sistem Durumu ve Kayıtlar'}
        </div>
        {(!compactPeersOnly || phoneMode === 'sip') && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void fetchStatus()}
            disabled={loading}
          >
            <RefreshCw size={13} /> {loading ? '...' : 'Yenile'}
          </button>
        )}
      </div>

      {error && (
        <div className="alert" style={{ marginBottom: 10 }}>
          {error}
        </div>
      )}

      {/* Çevrimiçi Dahililer */}
      {phoneMode === 'local' ? (
        <div style={{ marginBottom: compactPeersOnly ? 0 : 14 }}>
          {!compactPeersOnly && (
            <div className="panel-subhead">
              <Users size={14} /> Yerel WebRTC Dahilileri ({localPeers.length})
            </div>
          )}
          {localPeers.length === 0 ? (
            <div className="list-item" style={{ color: 'var(--text-muted)' }}>
              Henüz bağlı dahili yok. Üst şeritten <strong>Bağlan</strong> ile odaya katılın.
            </div>
          ) : (
            <div className="list">
              {localPeers.map((peer) => (
                <div className="list-item" key={peer.extension}>
                  <div>
                    <strong>
                      Dahili {peer.extension} ({peer.displayName})
                    </strong>
                    <div className="meta">
                      {peer.inCallWith
                        ? `Görüşmede -> ${peer.inCallWith}`
                        : `Bağlandı: ${peer.connectedAt}`}
                    </div>
                  </div>
                  {peer.extension !== currentExtension ? (
                    <button
                      type="button"
                      className="btn btn-success btn-sm"
                      disabled={!canCall || Boolean(peer.inCallWith)}
                      onClick={() => onQuickCall(peer.extension)}
                    >
                      <Phone size={13} /> Ara
                    </button>
                  ) : (
                    <span className="badge ok">Siz</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          <div style={{ marginBottom: compactPeersOnly ? 0 : 14 }}>
            {!compactPeersOnly && (
              <div className="panel-subhead">
                <Users size={14} /> SIP Çevrimiçi Dahililer ({registered.length})
              </div>
            )}
            {registered.length === 0 ? (
              <div className="list-item" style={{ color: 'var(--text-muted)' }}>
                Kayıtlı SIP dahilisi bulunamadı.
              </div>
            ) : (
              <div className="list">
                {registered.map((item) => (
                  <div className="list-item" key={`${item.extension}-${item.registeraddr || ''}`}>
                    <div>
                      <strong>Dahili {item.extension}</strong>
                      <div className="meta">{item.device || item.registeraddr || 'WebRTC / SIP'}</div>
                    </div>
                    {item.extension !== currentExtension && (
                      <button
                        type="button"
                        className="btn btn-success btn-sm"
                        disabled={!canCall}
                        onClick={() => onQuickCall(item.extension)}
                      >
                        <Phone size={13} /> Ara
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {!compactPeersOnly && (
            <div style={{ marginBottom: 14 }}>
              <div className="panel-subhead">
                <Activity size={14} /> Aktif SIP Görüşmeleri ({talks.length})
              </div>
              {talks.length === 0 ? (
                <div className="list-item" style={{ color: 'var(--text-muted)' }}>
                  Aktif SIP görüşmesi yok.
                </div>
              ) : (
                <div className="list">
                  {talks.map((t) => (
                    <div className="list-item" key={t.uniqueid || `${t.extension}-${t.talknumber}`}>
                      <div>
                        <strong>
                          {t.extension} - {t.talknumber}
                        </strong>
                        <div className="meta">
                          {t.direction || 'CALL'} · {t.uniqueid || ''}
                        </div>
                      </div>
                      {t.uniqueid && (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => void handleApiHangup(t.uniqueid)}
                        >
                          <PhoneOff size={13} /> Kapat
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {!compactPeersOnly && (
        <>
          <hr className="divider" />
          <div style={{ marginBottom: 14 }}>
            <div className="panel-subhead" style={{ justifyContent: 'space-between' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <AlertTriangle size={14} /> Acil Fallback Kuyruğu ({fallbackItems.length})
              </span>
              <span className={`badge ${webhookConfigured ? 'ok' : ''}`}>
                {webhookConfigured ? 'Webhook Aktif' : 'Yerel Kuyruk'}
              </span>
            </div>

            {fallbackItems.length === 0 ? (
              <div className="list-item" style={{ color: 'var(--text-muted)' }}>
                Afet çöküşü veya SNR &lt; 0 dB durumunda mesajlar burada listelenir.
              </div>
            ) : (
              <div className="list">
                {fallbackItems.slice(0, 6).map((item) => (
                  <div className="list-item" key={item.id}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: '0.78rem' }}>{item.text}</div>
                      <div className="meta">
                        {item.time} · Hedef: {item.targetPhone} · SNR: {item.snrDb} dB
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span
                        className={`badge ${
                          item.deliveryStatus === 'delivered'
                            ? 'ok'
                            : item.deliveryStatus === 'failed'
                              ? 'err'
                              : 'warn'
                        }`}
                      >
                        {item.deliveryStatus === 'delivered'
                          ? 'TESLİM'
                          : item.deliveryStatus === 'failed'
                            ? 'HATA'
                            : 'KUYRUK'}
                      </span>
                      {item.deliveryStatus !== 'delivered' && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => void handleRetryFallback(item.id)}
                          title="Webhook tekrar dene"
                        >
                          <RotateCcw size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <hr className="divider" />
          <div className="panel-subhead">
            <Terminal size={14} /> Sinyal Kayıtları
          </div>
          <div className="logs">
            {logs.length === 0 ? (
              <div className="log-row">Henüz olay yok. Bağlantı kurduğunuzda kayıtlar görünür.</div>
            ) : (
              logs.map((entry) => (
                <div key={entry.id} className={`log-row ${entry.level}`}>
                  [{entry.time}] {entry.message}
                </div>
              ))
            )}
          </div>
        </>
      )}
    </section>
  );
}
