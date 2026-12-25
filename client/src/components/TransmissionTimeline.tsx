import { useState } from 'react';
import { Activity, ChevronDown, ChevronUp } from 'lucide-react';
import type { SubtitleItem } from '../hooks/useVoiceTranslation';

interface TransmissionTimelineProps {
  subtitles: SubtitleItem[];
  scenario: string | null;
}

function byteSize(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function TransmissionTimeline({ subtitles, scenario }: TransmissionTimelineProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // En yeni 12 paketi kronolojik sırayla göster
  const recent = [...subtitles].slice(0, 12).reverse();
  const outgoing = recent.filter((s) => s.direction === 'outgoing');
  const incoming = recent.filter((s) => s.direction === 'incoming');

  const selected =
    recent.find((item) => item.id === selectedId) || recent[recent.length - 1] || null;

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <div className="card-title">
            <Activity size={16} /> İletim ve Çeviri Zaman Şeridi
          </div>
          <div className="card-hint">
            Paket bloklarına tıklayarak gecikme, boyut ve katman bilgisini inceleyebilirsiniz.
          </div>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setCollapsed((v) => !v)}
          aria-label="Zaman şeridini daralt"
        >
          {collapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </button>
      </div>

      {!collapsed && (
        <>
          <div className="timeline-lanes">
            <div className="timeline-lane">
              <div className="timeline-lane-label">Çeviri Hattı</div>
              <div className="timeline-track">
                {outgoing.length === 0 ? (
                  <span className="timeline-empty">
                    Konuşma veya hızlı ifade gönderildiğinde çeviri blokları burada sıralanır.
                  </span>
                ) : (
                  outgoing.map((item, idx) => {
                    const cls = item.engine === 'cache' ? 'cache' : item.engine === 'claude' ? 'claude' : 'cache';
                    const ms = item.translateLatencyMs ?? 1;
                    return (
                      <div key={item.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <button
                          type="button"
                          className={`timeline-block ${cls} ${selected?.id === item.id ? 'selected' : ''}`}
                          onClick={() => setSelectedId(item.id)}
                          title={`${item.originalText || ''} -> ${item.text}`}
                        >
                          P{idx + 1} · {ms}ms
                        </button>
                        {idx < outgoing.length - 1 && (
                          <span className="timeline-block gap" aria-hidden="true">
                            6G
                          </span>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="timeline-lane">
              <div className="timeline-lane-label">6G / Gelen Akış</div>
              <div className="timeline-track">
                {incoming.length === 0 ? (
                  <span className="timeline-empty">
                    {scenario === 'outage'
                      ? 'Ağ çöküşü aktif. Mesajlar SMS Fallback yoluna yönlendirilir.'
                      : 'WebSocket akışından gelen paketler burada görünür.'}
                  </span>
                ) : (
                  incoming.map((item, idx) => {
                    const isFallback =
                      (item.sixGStatus || '').toLowerCase().includes('sms') ||
                      (item.sixGStatus || '').toLowerCase().includes('fallback');
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`timeline-block ${isFallback ? 'fallback' : 'incoming'} ${
                          selected?.id === item.id ? 'selected' : ''
                        }`}
                        onClick={() => setSelectedId(item.id)}
                        title={item.text}
                      >
                        G{idx + 1} · {item.time}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {selected && (
            <div className="timeline-inspector">
              <div>
                <strong>{selected.direction === 'outgoing' ? 'Giden Paket' : 'Gelen Paket'}</strong>{' '}
                <span className="mono" style={{ color: 'var(--text-muted)' }}>
                  ({selected.time})
                </span>
                <div style={{ marginTop: 2 }}>
                  {selected.originalText ? `${selected.originalText} -> ` : ''}
                  <strong>{selected.text}</strong>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <span className="badge">
                  Motor:{' '}
                  {selected.engine === 'cache'
                    ? 'Önbellek'
                    : selected.engine === 'claude'
                      ? 'Claude'
                      : selected.engine === 'mymemory'
                        ? 'MyMemory'
                        : selected.engine === 'p2p'
                          ? 'WebRTC P2P'
                          : '6G'}
                </span>
                <span className="badge">Boyut: {byteSize(selected.text)} B</span>
                {selected.translateLatencyMs !== undefined && (
                  <span className="badge ok">{selected.translateLatencyMs} ms</span>
                )}
                {selected.sixGStatus && <span className="badge">{selected.sixGStatus}</span>}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
