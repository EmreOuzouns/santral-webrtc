import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowUpDown,
  Download,
  MessageSquare,
  Plus,
  Search,
  Send,
  Trash2,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import type { QuickPhrase } from '../core/LocalPhraseCache';
import type { SubtitleItem } from '../hooks/useVoiceTranslation';

interface TranslationTableProps {
  mode?: 'chat' | 'table';
  quickPhrases: QuickPhrase[];
  isTranslating: boolean;
  interimText: string;
  draftTranslation: string;
  draftSource: 'cache' | 'claude' | null;
  error: string | null;
  subtitles: SubtitleItem[];
  onManualSend: (text: string) => void;
  onQuickPhrase: (phrase: QuickPhrase) => void;
  onAddCustomPhrase: (text: string) => void;
  onRemoveCustomPhrase: (id: string) => void;
  onSpeak: (text: string) => void;
  onClearSubtitles: () => void;
}

type SortKey = 'time' | 'direction' | 'engine' | 'latency';
type EngineFilter = 'all' | 'cache' | 'claude' | 'mymemory' | 'p2p';

function escapeCsv(val: string): string {
  return `"${val.replace(/"/g, '""')}"`;
}

function byteSize(text: string): number {
  return new TextEncoder().encode(text).length;
}

function engineLabel(item: SubtitleItem): string {
  if (item.engine === 'cache') return 'Önbellek';
  if (item.engine === 'claude') return 'Claude';
  if (item.engine === 'mymemory') return 'MyMemory';
  if (item.engine === 'p2p') return 'WebRTC P2P';
  if (item.engine === 'offline') return 'Çevrimdışı';
  return item.source;
}

export function TranslationTable({
  mode = 'chat',
  quickPhrases,
  isTranslating,
  interimText,
  draftTranslation,
  draftSource,
  error,
  subtitles,
  onManualSend,
  onQuickPhrase,
  onAddCustomPhrase,
  onRemoveCustomPhrase,
  onSpeak,
  onClearSubtitles,
}: TranslationTableProps) {
  const [manualText, setManualText] = useState('');
  const [newPhraseText, setNewPhraseText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDir, setFilterDir] = useState<'all' | 'outgoing' | 'incoming'>('all');
  const [filterEngine, setFilterEngine] = useState<EngineFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('time');
  const [sortAsc, setSortAsc] = useState(false);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  const rows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = subtitles.filter((s) => {
      if (mode === 'table') {
        if (filterDir !== 'all' && s.direction !== filterDir) return false;
        if (filterEngine !== 'all' && s.engine !== filterEngine) return false;
        if (q) {
          const hay = `${s.originalText || ''} ${s.text} ${s.sixGStatus || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
      }
      return true;
    });

    const list = [...filtered];
    if (mode === 'table') {
      list.sort((a, b) => {
        let cmp = 0;
        if (sortKey === 'time') cmp = a.time.localeCompare(b.time);
        else if (sortKey === 'direction') cmp = a.direction.localeCompare(b.direction);
        else if (sortKey === 'engine') cmp = (a.engine || '').localeCompare(b.engine || '');
        else if (sortKey === 'latency')
          cmp = (a.translateLatencyMs ?? 0) - (b.translateLatencyMs ?? 0);
        return sortAsc ? cmp : -cmp;
      });
    }
    return list;
  }, [subtitles, mode, filterDir, filterEngine, searchQuery, sortKey, sortAsc]);

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!manualText.trim() || isTranslating) return;
    onManualSend(manualText.trim());
    setManualText('');
  };

  const handleExportCsv = () => {
    if (rows.length === 0) return;
    const header = ['Saat', 'Yon', 'Motor', 'Orijinal', 'Ceviri', 'Sure_ms', 'Durum'];
    const lines = [
      header.join(','),
      ...rows.map((r) =>
        [
          escapeCsv(r.time),
          escapeCsv(r.direction),
          escapeCsv(r.engine || r.source),
          escapeCsv(r.originalText || ''),
          escapeCsv(r.text),
          String(r.translateLatencyMs ?? ''),
          escapeCsv(r.sixGStatus || ''),
        ].join(','),
      ),
    ];
    const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `santral-ceviri-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ==================== SEKME 1: SADE CANLI ÇEVİRİ AKIŞI ====================
  if (mode === 'chat') {
    return (
      <section className="card chat-card">
        <div className="card-head">
          <div>
            <div className="card-title">
              <MessageSquare size={16} /> Canlı Çeviri Akışı ({subtitles.length})
            </div>
            <div className="card-hint">Konuşun, hızlı ifade seçin veya aşağıdan cümle yazın.</div>
          </div>
          {subtitles.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClearSubtitles}>
              <Trash2 size={13} /> Temizle
            </button>
          )}
        </div>

        {error && (
          <div className="alert" style={{ marginBottom: 10 }}>
            {error}
          </div>
        )}

        {/* Hızlı İfadeler */}
        <div className="quick-chips" style={{ marginBottom: 12 }}>
          {quickPhrases.map((phrase, idx) => (
            <button
              key={phrase.id}
              type="button"
              className={`quick-chip-btn ${phrase.category === 'emergency' ? 'emergency' : ''}`}
              disabled={isTranslating}
              onClick={() => onQuickPhrase(phrase)}
              title={idx < 6 ? `Kısayol: Alt+${idx + 1}` : undefined}
            >
              {idx < 6 && <span className="kbd-tag">A+{idx + 1}</span>}
              {phrase.labelTr}
            </button>
          ))}
        </div>

        {/* Mesaj Yazıp Çevir */}
        <form onSubmit={handleManualSubmit} className="inline-form" style={{ marginBottom: 14 }}>
          <input
            className="input"
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            placeholder="Bir cümle yazın (anahtar gerekmeden çevrilir ve karşı tarafa gider)..."
            disabled={isTranslating}
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={isTranslating || !manualText.trim()}
          >
            <Send size={14} /> {isTranslating ? '...' : 'Gönder'}
          </button>
        </form>

        {(interimText || draftTranslation) && (
          <div className="draft-banner">
            <div className="draft-banner-head">
              <span>
                Dinleniyor {draftSource === 'cache' ? '(Önbellek)' : '(Taslak)'}
              </span>
              <span className="mono">CANLI</span>
            </div>
            {interimText && <div className="draft-banner-orig">{interimText}</div>}
            {draftTranslation && <div className="draft-banner-text">{draftTranslation}</div>}
          </div>
        )}

        {/* Sade Sohbet Akışı */}
        <div className="stream-list">
          {rows.length === 0 ? (
            <div className="stream-empty">
              Henüz mesaj yok. Üstteki <strong>Canlı Mikrofon</strong> butonuna basabilir ya da hızlı ifadelerden birini seçebilirsiniz.
            </div>
          ) : (
            rows.map((item) => {
              const isFallback = (item.sixGStatus || '').toLowerCase().includes('fallback');
              return (
                <article
                  key={item.id}
                  className={`stream-card ${item.direction} ${isFallback ? 'fallback' : ''}`}
                >
                  <div className="stream-card-head">
                    <div className="stream-card-meta">
                      <span className={`badge ${item.direction === 'outgoing' ? 'ok' : 'warn'}`}>
                        {item.direction === 'outgoing' ? 'GİDEN' : 'GELEN'}
                      </span>
                      <span className="badge">{engineLabel(item)}</span>
                      <span className="mono stream-time">{item.time}</span>
                    </div>
                    <div className="stream-card-meta">
                      {item.translateLatencyMs !== undefined && (
                        <span className="mono stream-time">{item.translateLatencyMs} ms</span>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => onSpeak(item.text)}
                        title="Seslendir"
                      >
                        <Volume2 size={13} />
                      </button>
                    </div>
                  </div>
                  {item.originalText && <div className="stream-orig">{item.originalText}</div>}
                  <div className="stream-text">{item.text}</div>
                </article>
              );
            })
          )}
        </div>
      </section>
    );
  }

  // ==================== SEKME 3: TEKNİK TABLO VE ÖZEL İFADE YÖNETİMİ ====================
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
      <section className="card">
        <div className="card-head">
          <div className="card-title">
            <Zap size={16} /> Özel Hızlı İfadeler ({quickPhrases.length})
          </div>
          <span className="card-hint">İlk 6 ifade Alt+1 .. Alt+6 ile gönderilir.</span>
        </div>

        <div className="quick-chips" style={{ marginBottom: 12 }}>
          {quickPhrases.map((phrase) => (
            <div key={phrase.id} className="quick-chip-wrap">
              <button
                type="button"
                className={`quick-chip ${phrase.category}`}
                disabled={isTranslating}
                onClick={() => onQuickPhrase(phrase)}
              >
                {phrase.labelTr}
              </button>
              {phrase.category === 'custom' && (
                <button
                  type="button"
                  className="quick-remove"
                  onClick={() => onRemoveCustomPhrase(phrase.id)}
                  title="Sil"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="inline-form">
          <input
            className="input"
            value={newPhraseText}
            onChange={(e) => setNewPhraseText(e.target.value)}
            placeholder="Yeni özel hızlı ifade ekle..."
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newPhraseText.trim()) {
                e.preventDefault();
                onAddCustomPhrase(newPhraseText);
                setNewPhraseText('');
              }
            }}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={!newPhraseText.trim()}
            onClick={() => {
              onAddCustomPhrase(newPhraseText);
              setNewPhraseText('');
            }}
          >
            <Plus size={14} /> Ekle
          </button>
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Çeviri ve Paket Tablosu ({rows.length})</div>
            <div className="card-hint">Arama yapın, motor filtreleyin veya CSV olarak indirin.</div>
          </div>

          <div className="table-toolbar">
            <div className="search-input-wrap">
              <Search size={13} className="search-icon" />
              <input
                className="input search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Metin ara..."
                aria-label="Tabloda ara"
              />
            </div>

            <div className="category-tabs">
              {(['all', 'outgoing', 'incoming'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`category-tab ${filterDir === d ? 'active' : ''}`}
                  onClick={() => setFilterDir(d)}
                >
                  {d === 'all' ? 'Tümü' : d === 'outgoing' ? 'Giden' : 'Gelen'}
                </button>
              ))}
            </div>

            <select
              className="input"
              style={{ width: 'auto', padding: '5px 8px', fontSize: '0.76rem' }}
              value={filterEngine}
              onChange={(e) => setFilterEngine(e.target.value as EngineFilter)}
              aria-label="Motor filtresi"
            >
              <option value="all">Motor: Tümü</option>
              <option value="cache">Önbellek</option>
              <option value="mymemory">MyMemory</option>
              <option value="claude">Claude</option>
              <option value="p2p">WebRTC P2P</option>
            </select>

            {rows.length > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={handleExportCsv}>
                <Download size={13} /> CSV
              </button>
            )}
            {subtitles.length > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={onClearSubtitles}>
                <Trash2 size={13} /> Temizle
              </button>
            )}
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th className="sortable" onClick={() => handleSort('time')}>
                  Saat <ArrowUpDown size={11} />
                </th>
                <th className="sortable" onClick={() => handleSort('direction')}>
                  Yön <ArrowUpDown size={11} />
                </th>
                <th className="sortable" onClick={() => handleSort('engine')}>
                  Motor <ArrowUpDown size={11} />
                </th>
                <th>Orijinal</th>
                <th>Çeviri</th>
                <th className="sortable" onClick={() => handleSort('latency')}>
                  Süre <ArrowUpDown size={11} />
                </th>
                <th>Boyut</th>
                <th>6G Durumu</th>
                <th>Ses</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 24 }}>
                    Kayıt bulunamadı.
                  </td>
                </tr>
              ) : (
                rows.map((item) => {
                  const isFallback = (item.sixGStatus || '').toLowerCase().includes('fallback');
                  return (
                    <tr key={item.id} className={isFallback ? 'highlight-row' : undefined}>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                        {item.time}
                      </td>
                      <td>
                        <span className={`badge ${item.direction === 'outgoing' ? 'ok' : 'warn'}`}>
                          {item.direction === 'outgoing' ? 'GİDEN' : 'GELEN'}
                        </span>
                      </td>
                      <td className="mono">{engineLabel(item)}</td>
                      <td style={{ color: 'var(--text-secondary)', maxWidth: 180 }}>
                        {item.originalText || '-'}
                      </td>
                      <td style={{ fontWeight: 600, maxWidth: 260 }}>{item.text}</td>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                        {item.translateLatencyMs !== undefined ? `${item.translateLatencyMs} ms` : '-'}
                      </td>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                        {byteSize(item.text)} B
                      </td>
                      <td>
                        <span className={`badge ${isFallback ? 'err' : ''}`}>
                          {item.sixGStatus || '6G'}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onSpeak(item.text)}
                          title="Seslendir"
                        >
                          <Volume2 size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
