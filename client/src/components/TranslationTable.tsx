import { useMemo, useState, type FormEvent } from 'react';
import { ArrowUpDown, Download, Plus, Search, Send, Trash2, Volume2, X, Zap } from 'lucide-react';
import type { QuickPhrase } from '../core/LocalPhraseCache';
import type { SubtitleItem } from '../hooks/useVoiceTranslation';

interface TranslationTableProps {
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
type PhraseCategoryFilter = 'all' | 'emergency' | 'call' | 'custom';
type EngineFilter = 'all' | 'cache' | 'claude' | 'mymemory' | 'p2p';

function escapeCsv(val: string): string {
  const safe = val.replace(/"/g, '""');
  return `"${safe}"`;
}

export function TranslationTable({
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
  const [phraseCategory, setPhraseCategory] = useState<PhraseCategoryFilter>('all');

  const [searchQuery, setSearchQuery] = useState('');
  const [filterDir, setFilterDir] = useState<'all' | 'outgoing' | 'incoming'>('all');
  const [filterEngine, setFilterEngine] = useState<EngineFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('time');
  const [sortAsc, setSortAsc] = useState(false);

  const phraseCounts = useMemo(() => {
    return {
      all: quickPhrases.length,
      emergency: quickPhrases.filter((p) => p.category === 'emergency').length,
      call: quickPhrases.filter((p) => p.category === 'call').length,
      custom: quickPhrases.filter((p) => p.category === 'custom').length,
    };
  }, [quickPhrases]);

  const visiblePhrases = useMemo(() => {
    if (phraseCategory === 'all') return quickPhrases;
    return quickPhrases.filter((p) => p.category === phraseCategory);
  }, [quickPhrases, phraseCategory]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((v) => !v);
    } else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  const rows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = subtitles.filter((s) => {
      if (filterDir !== 'all' && s.direction !== filterDir) return false;
      if (filterEngine !== 'all' && s.engine !== filterEngine) return false;
      if (q) {
        const hay = `${s.originalText || ''} ${s.text} ${s.sixGStatus || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const list = [...filtered];
    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'time') {
        cmp = a.time.localeCompare(b.time);
      } else if (sortKey === 'direction') {
        cmp = a.direction.localeCompare(b.direction);
      } else if (sortKey === 'engine') {
        cmp = (a.engine || '').localeCompare(b.engine || '');
      } else if (sortKey === 'latency') {
        cmp = (a.translateLatencyMs ?? 0) - (b.translateLatencyMs ?? 0);
      }
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [subtitles, filterDir, filterEngine, searchQuery, sortKey, sortAsc]);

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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Kategorileşmiş Hızlı İfade ve Manuel Test Kartı */}
      <section className="card">
        <div className="card-head">
          <div className="card-title">
            <Zap size={16} /> Hızlı İfadeler ve Manuel Test
          </div>
          <div className="category-tabs" role="tablist" aria-label="Hızlı ifade kategorileri">
            {(
              [
                { id: 'all', label: 'Tümü', count: phraseCounts.all },
                { id: 'emergency', label: 'Acil Durum', count: phraseCounts.emergency },
                { id: 'call', label: 'Görüşme', count: phraseCounts.call },
                { id: 'custom', label: 'Özel', count: phraseCounts.custom },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={phraseCategory === tab.id}
                className={`category-tab ${phraseCategory === tab.id ? 'active' : ''}`}
                onClick={() => setPhraseCategory(tab.id)}
              >
                {tab.label}
                <span className="category-count">{tab.count}</span>
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="alert" style={{ marginBottom: 10 }}>
            {error}
          </div>
        )}

        <div className="quick-strip">
          <div className="quick-chips">
            {visiblePhrases.length === 0 ? (
              <span className="card-hint">Bu kategoride henüz ifade yok. Aşağıdan ekleyebilirsiniz.</span>
            ) : (
              visiblePhrases.map((phrase) => {
                const globalIdx = quickPhrases.findIndex((p) => p.id === phrase.id);
                return (
                  <div key={phrase.id} className="quick-chip-wrap">
                    <button
                      type="button"
                      className={`quick-chip ${phrase.category}`}
                      disabled={isTranslating}
                      onClick={() => onQuickPhrase(phrase)}
                      title={globalIdx >= 0 && globalIdx < 6 ? `Kısayol: Alt+${globalIdx + 1}` : undefined}
                    >
                      {globalIdx >= 0 && globalIdx < 6 && (
                        <span className="kbd-tag">A+{globalIdx + 1}</span>
                      )}
                      {phrase.labelTr}
                    </button>
                    {phrase.category === 'custom' && (
                      <button
                        type="button"
                        className="quick-remove"
                        onClick={() => onRemoveCustomPhrase(phrase.id)}
                        title="Özel ifadeyi sil"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="manual-and-add">
            <form onSubmit={handleManualSubmit} className="inline-form">
              <input
                className="input"
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                placeholder="Serbest cümle yazıp çevir (anahtarsız çalışır) + 6G hattına gönder..."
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

            <div className="inline-form">
              <input
                className="input"
                value={newPhraseText}
                onChange={(e) => setNewPhraseText(e.target.value)}
                placeholder="Özel hızlı ifade ekle..."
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
                className="btn btn-ghost"
                disabled={!newPhraseText.trim()}
                onClick={() => {
                  onAddCustomPhrase(newPhraseText);
                  setNewPhraseText('');
                }}
              >
                <Plus size={14} /> Ekle
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Çeviri ve Paket Tablosu */}
      <section className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Çeviri ve Paket Tablosu ({rows.length})</div>
            <div className="card-hint">Sütun başlığına tıklayarak sıralayın veya metin içinde arayın.</div>
          </div>

          <div className="table-toolbar">
            <div className="search-input-wrap">
              <Search size={13} className="search-icon" />
              <input
                className="input search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Metin ara..."
                aria-label="Çeviri tablosunda ara"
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
              <option value="mymemory">MyMemory (Ücretsiz)</option>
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

        {(interimText || draftTranslation) && (
          <div className="draft-banner">
            <div className="draft-banner-head">
              <span>
                Taslak (konuşuluyor, yüklem bekleniyor)
                {draftSource === 'cache'
                  ? ' · Yerel Önbellek'
                  : draftSource === 'claude'
                    ? ' · Claude Taslak'
                    : ''}
              </span>
              <span className="mono">DRAFT</span>
            </div>
            {interimText && <div className="draft-banner-orig">STT: {interimText}</div>}
            {draftTranslation && <div className="draft-banner-text">{draftTranslation}</div>}
          </div>
        )}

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
                <th>Çeviri / Mesaj</th>
                <th className="sortable" onClick={() => handleSort('latency')}>
                  Süre <ArrowUpDown size={11} />
                </th>
                <th>6G Durumu</th>
                <th>Ses</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 24 }}>
                    {subtitles.length === 0
                      ? 'Henüz paket yok. Soldan STT başlatın, hızlı ifade seçin veya yukarıdan cümle gönderin.'
                      : 'Seçili filtrelere uyan kayıt bulunamadı.'}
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
                      <td className="mono">
                        {item.engine === 'cache'
                          ? 'Önbellek'
                          : item.engine === 'claude'
                            ? 'Claude'
                            : item.engine === 'mymemory'
                              ? 'MyMemory'
                              : item.engine === 'p2p'
                                ? 'WebRTC P2P'
                                : item.engine === 'offline'
                                  ? 'Çevrimdışı'
                                  : item.source}
                      </td>
                      <td style={{ color: 'var(--text-secondary)', maxWidth: 200 }}>
                        {item.originalText || '-'}
                      </td>
                      <td style={{ fontWeight: 600, maxWidth: 280 }}>{item.text}</td>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                        {item.translateLatencyMs !== undefined ? `${item.translateLatencyMs} ms` : '-'}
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
                          title="TTS ile seslendir"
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
