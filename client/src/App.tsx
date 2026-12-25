import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Command,
  LogIn,
  LogOut,
  Mic,
  MicOff,
  Moon,
  Phone,
  Radio,
  Settings,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api, type ChannelConfig } from './core/api';
import type { PeerSubtitlePayload } from './core/LocalWebRtcEngine';
import { AudioWaveform } from './components/AudioWaveform';
import { CommandPalette, type CommandItem } from './components/CommandPalette';
import { DiagnosticsModal } from './components/DiagnosticsModal';
import { IncomingCallModal } from './components/IncomingCallModal';
import { KpiStrip } from './components/KpiStrip';
import { LiveStatusPanel } from './components/LiveStatusPanel';
import { RegisterPanel } from './components/RegisterPanel';
import { RfLinkStage } from './components/RfLinkStage';
import { Softphone } from './components/Softphone';
import { TranslationTable } from './components/TranslationTable';
import { TransmissionTimeline } from './components/TransmissionTimeline';
import { useSipPhone } from './hooks/useSipPhone';
import { useVoiceTranslation } from './hooks/useVoiceTranslation';

type WorkspaceTab = 'call' | 'sixg' | 'settings';
type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'santral_theme_v2';

const LANGUAGES = [
  { code: 'tr-TR', label: 'TR · Türkçe' },
  { code: 'en-US', label: 'EN · İngilizce' },
  { code: 'de-DE', label: 'DE · Almanca' },
  { code: 'fr-FR', label: 'FR · Fransızca' },
  { code: 'es-ES', label: 'ES · İspanyolca' },
  { code: 'ar-SA', label: 'AR · Arapça' },
];

function loadInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // localStorage erişilemezse temiz beyaz varsayılan
  }
  return 'light';
}

export function App() {
  const pushPeerRef = useRef<((p: PeerSubtitlePayload) => void) | null>(null);
  const handlePeerSubtitle = useCallback((p: PeerSubtitlePayload) => {
    pushPeerRef.current?.(p);
  }, []);

  const {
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
  } = useSipPhone(handlePeerSubtitle);

  const translation = useVoiceTranslation(
    config.sixGWsUrl,
    config.claudeConfigured,
    Boolean(config.serverSttAvailable),
    Boolean(config.serverTtsAvailable),
    sendSubtitleToPeer,
  );
  pushPeerRef.current = translation.pushPeerSubtitle;

  const [theme, setTheme] = useState<ThemeMode>(loadInitialTheme);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('call');
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  // Ortak dahili bilgisi (üst hızlı şeritte ve ayarlar sekmesinde senkron)
  const [extension, setExtension] = useState('101');
  const [displayName, setDisplayName] = useState('Kullanici 101');

  const [channelCfg, setChannelCfg] = useState<ChannelConfig>({
    band: 'thz',
    distanceM: 120,
    environment: 'los',
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // yoksay
    }
  }, [theme]);

  useEffect(() => {
    if (config.channelConfig) {
      setChannelCfg(config.channelConfig);
    }
  }, [config.channelConfig]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const sixGMode = config.sixGMode || 'local';
  const isConnected =
    snapshot.registrationState === 'registered' ||
    snapshot.registrationState === 'connecting' ||
    snapshot.registrationState === 'connected';

  const handleSwapLanguages = useCallback(() => {
    const prev = translation.sourceLang;
    translation.setSourceLang(translation.targetLang);
    translation.setTargetLang(prev);
  }, [translation]);

  const applyChannelUpdate = useCallback(
    (partial: Partial<ChannelConfig>) => {
      setChannelCfg((prev) => ({ ...prev, ...partial }));
      if (sixGMode === 'local') {
        void api.updateSixGChannel(partial);
      }
    },
    [sixGMode],
  );

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const handleQuickConnect = () => {
    if (isConnected) {
      disconnect();
      return;
    }
    if (phoneMode === 'sip') {
      setActiveTab('settings');
      return;
    }
    if (!extension.trim()) return;
    connect(extension.trim(), '', displayName.trim() || `Dahili ${extension.trim()}`);
  };

  const commands = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [
      {
        id: 'tab-call',
        group: 'Sekme',
        label: 'Arama ve Çeviri',
        run: () => setActiveTab('call'),
      },
      {
        id: 'tab-sixg',
        group: 'Sekme',
        label: '6G Sinyal Sahnesi',
        run: () => setActiveTab('sixg'),
      },
      {
        id: 'tab-settings',
        group: 'Sekme',
        label: 'Kayıtlar ve Ayarlar',
        run: () => setActiveTab('settings'),
      },
      {
        id: 'band-thz',
        group: '6G Bandı',
        label: '6G THz (140 GHz)',
        run: () => {
          applyChannelUpdate({ band: 'thz' });
          setActiveTab('sixg');
        },
      },
      {
        id: 'band-mmwave',
        group: '6G Bandı',
        label: 'mmWave (28 GHz)',
        run: () => {
          applyChannelUpdate({ band: 'mmwave' });
          setActiveTab('sixg');
        },
      },
      {
        id: 'band-sub6',
        group: '6G Bandı',
        label: 'Sub-6GHz (3.5 GHz)',
        run: () => {
          applyChannelUpdate({ band: 'sub6' });
          setActiveTab('sixg');
        },
      },
      {
        id: 'band-ntn',
        group: '6G Bandı',
        label: 'LEO Uydu (20 GHz)',
        run: () => {
          applyChannelUpdate({ band: 'ntn' });
          setActiveTab('sixg');
        },
      },
      {
        id: 'env-los',
        group: 'Ortam',
        label: 'Açık Görüş (LoS)',
        run: () => applyChannelUpdate({ environment: 'los' }),
      },
      {
        id: 'env-nlos',
        group: 'Ortam',
        label: 'Bina Engeli (NLoS)',
        run: () => applyChannelUpdate({ environment: 'nlos' }),
      },
      {
        id: 'env-rain',
        group: 'Ortam',
        label: 'Yoğun Yağmur',
        run: () => applyChannelUpdate({ environment: 'rain' }),
      },
      {
        id: 'env-outage',
        group: 'Ortam',
        label: 'Afet Çöküşü (Fallback)',
        run: () => applyChannelUpdate({ environment: 'outage' }),
      },
      {
        id: 'open-diagnostics',
        group: 'Araçlar',
        label: 'Kanal Bütçesi ve Karşılaştırma',
        run: () => setDiagnosticsOpen(true),
      },
      {
        id: 'toggle-stt',
        group: 'Ses',
        label: translation.isListening ? 'Mikrofonu Durdur' : 'Canlı Mikrofon Başlat',
        run: () => translation.toggleListening(),
      },
      {
        id: 'toggle-theme',
        group: 'Tema',
        label: theme === 'light' ? 'Koyu temaya geç' : 'Açık temaya geç',
        run: toggleTheme,
      },
    ];

    for (const phrase of translation.quickPhrases.slice(0, 6)) {
      items.push({
        id: `phrase-${phrase.id}`,
        group: 'Hızlı İfade',
        label: phrase.labelTr,
        hint: 'Gönder',
        run: () => translation.sendQuickPhrase(phrase),
      });
    }

    return items;
  }, [applyChannelUpdate, translation, theme, toggleTheme]);

  return (
    <div className="app-shell">
      <audio ref={audioRef} autoPlay playsInline />

      {/* Üst Şerit: Temiz Beyaz, Tek Satır */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark">
              <Radio size={18} />
            </div>
            <div>
              <div className="brand-name">Santral WebRTC</div>
              <div className="brand-sub">Sesli Arama ve 6G Çeviri</div>
            </div>
          </div>

          <nav className="main-tabs" aria-label="Ana sekmeler">
            <button
              type="button"
              className={`main-tab ${activeTab === 'call' ? 'active' : ''}`}
              onClick={() => setActiveTab('call')}
            >
              <Phone size={15} /> Arama ve Çeviri
            </button>
            <button
              type="button"
              className={`main-tab ${activeTab === 'sixg' ? 'active' : ''}`}
              onClick={() => setActiveTab('sixg')}
            >
              <Radio size={15} /> 6G Sinyal Sahnesi
            </button>
            <button
              type="button"
              className={`main-tab ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => setActiveTab('settings')}
            >
              <Settings size={15} /> Kayıtlar ve Ayarlar
            </button>
          </nav>

          <div className="topbar-right">
            <span className={`status-pill ${snapshot.registrationState === 'registered' ? 'ok' : ''}`}>
              <span className="dot" />
              {snapshot.registrationState === 'registered' ? `Dahili ${snapshot.extension}` : 'Bağlı değil'}
            </span>
            <span className={`status-pill ${translation.sixGWsState === 'connected' ? 'ok' : 'warn'}`}>
              <span className="dot" />
              {translation.sixGWsState === 'connected' ? '6G Hazır' : '6G Bekliyor'}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setCmdOpen(true)}
              title="Hızlı Komutlar (Ctrl+K)"
            >
              <Command size={13} /> <span className="hide-mobile">Ctrl+K</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm icon-btn"
              onClick={toggleTheme}
              aria-label={theme === 'light' ? 'Koyu temaya geç' : 'Açık temaya geç'}
              title={theme === 'light' ? 'Koyu tema' : 'Açık tema'}
            >
              {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
            </button>
          </div>
        </div>
      </header>

      <main className="page-container">
        {configError && (
          <div className="alert">
            Sunucuya ulaşılamadı ({configError}). <code>http://localhost:3001</code> adresini kontrol edin.
          </div>
        )}

        {/* ==================== SEKME 1: ARAMA VE ÇEVİRİ ==================== */}
        {activeTab === 'call' && (
          <div className="tab-stack">
            {/* İnce Hızlı Bağlantı ve Dil Şeridi */}
            <section className="card quick-bar" aria-label="Hızlı bağlantı ve mikrofon">
              <div className="quick-bar-group">
                <label className="quick-bar-label" htmlFor="quick-ext-input">
                  Dahili
                </label>
                <input
                  id="quick-ext-input"
                  className="input quick-ext-input mono"
                  value={extension}
                  onChange={(e) => setExtension(e.target.value)}
                  disabled={isConnected}
                  placeholder="101"
                />
                <button
                  type="button"
                  className={`btn ${isConnected ? 'btn-danger' : 'btn-primary'}`}
                  onClick={handleQuickConnect}
                >
                  {isConnected ? <LogOut size={15} /> : <LogIn size={15} />}
                  {isConnected ? 'Çıkış' : 'Odaya Bağlan'}
                </button>
              </div>

              <div className="quick-bar-group">
                <select
                  className="input quick-lang-select"
                  value={translation.sourceLang}
                  onChange={(e) => translation.setSourceLang(e.target.value)}
                  aria-label="Konuşma dili"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm icon-btn"
                  onClick={handleSwapLanguages}
                  title="Dilleri değiştir"
                  aria-label="Dilleri değiştir"
                >
                  <ArrowLeftRight size={14} />
                </button>
                <select
                  className="input quick-lang-select"
                  value={translation.targetLang}
                  onChange={(e) => translation.setTargetLang(e.target.value)}
                  aria-label="Hedef dil"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="quick-bar-group">
                {translation.isListening && (
                  <div className="quick-bar-wave">
                    <AudioWaveform level={audioLevel} active={false} listening compact />
                  </div>
                )}
                <button
                  type="button"
                  className={`btn ${translation.isListening ? 'btn-danger' : 'btn-primary'}`}
                  onClick={translation.toggleListening}
                >
                  {translation.isListening ? <MicOff size={15} /> : <Mic size={15} />}
                  {translation.isListening ? 'Durdur' : 'Canlı Mikrofon'}
                </button>
                <button
                  type="button"
                  className={`btn btn-ghost icon-btn ${translation.autoSpeak ? 'active' : ''}`}
                  onClick={() => translation.setAutoSpeak((v) => !v)}
                  title={translation.autoSpeak ? 'Otomatik seslendirme açık' : 'Otomatik seslendirme kapalı'}
                  aria-label="Otomatik seslendirme"
                >
                  {translation.autoSpeak ? <Volume2 size={16} /> : <VolumeX size={16} />}
                </button>
              </div>
            </section>

            {/* Ana 2 Alan: Solda Telefon + Çevrimiçi Dahililer, Sağda Canlı Çeviri Akışı */}
            <div className="two-col-main">
              <div className="col-stack">
                <Softphone
                  phoneMode={phoneMode}
                  snapshot={snapshot}
                  audioLevel={audioLevel}
                  callDurationSec={callDurationSec}
                  onCall={call}
                  onHangup={hangup}
                  onToggleMute={toggleMute}
                  onToggleHold={toggleHold}
                  onSendDtmf={sendDtmf}
                />

                <LiveStatusPanel
                  phoneMode={phoneMode}
                  apiConfigured={config.apiConfigured}
                  canCall={snapshot.registrationState === 'registered' && snapshot.callState === 'idle'}
                  currentExtension={snapshot.extension}
                  localPeers={localPeers}
                  logs={snapshot.logs}
                  refreshSignal={refreshSignal}
                  fallbackSignal={translation.fallbackSignal}
                  onQuickCall={call}
                  compactPeersOnly
                />
              </div>

              <TranslationTable
                mode="chat"
                quickPhrases={translation.quickPhrases}
                isTranslating={translation.isTranslating}
                interimText={translation.interimText}
                draftTranslation={translation.draftTranslation}
                draftSource={translation.draftSource}
                error={translation.error}
                subtitles={translation.subtitles}
                onManualSend={(txt) => void translation.sendForTranslation(txt)}
                onQuickPhrase={translation.sendQuickPhrase}
                onAddCustomPhrase={translation.addCustomPhrase}
                onRemoveCustomPhrase={translation.removeCustomPhrase}
                onSpeak={translation.speakNow}
                onClearSubtitles={translation.clearSubtitles}
              />
            </div>
          </div>
        )}

        {/* ==================== SEKME 2: 6G SİNYAL SAHNESİ ==================== */}
        {activeTab === 'sixg' && (
          <div className="tab-stack">
            <KpiStrip
              telemetry={translation.telemetry}
              subtitles={translation.subtitles}
              cacheHits={translation.cacheHits}
              claudeHits={translation.claudeHits}
              freeApiHits={translation.freeApiHits}
              sixGMode={sixGMode}
            />

            <RfLinkStage
              channelCfg={channelCfg}
              telemetry={translation.telemetry}
              sixGMode={sixGMode}
              onUpdateChannel={applyChannelUpdate}
              onOpenDiagnostics={() => setDiagnosticsOpen(true)}
            />

            <TransmissionTimeline
              subtitles={translation.subtitles}
              scenario={translation.telemetry?.scenario || null}
            />
          </div>
        )}

        {/* ==================== SEKME 3: KAYITLAR VE AYARLAR ==================== */}
        {activeTab === 'settings' && (
          <div className="two-col-main">
            <div className="col-stack">
              <section className="card">
                <div className="card-head">
                  <div className="card-title">
                    <Settings size={16} /> Bağlantı ve Ses Ayarları
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setDiagnosticsOpen(true)}
                  >
                    <BarChart3 size={13} /> Kanal Bütçesi
                  </button>
                </div>

                <RegisterPanel
                  phoneMode={phoneMode}
                  onPhoneModeChange={setPhoneMode}
                  registrationState={snapshot.registrationState}
                  sipDomain={config.sipDomain}
                  apiConfigured={config.apiConfigured}
                  onConnect={connect}
                  onDisconnect={disconnect}
                  onExtensionCreated={() => setRefreshSignal((n) => n + 1)}
                  extension={extension}
                  onExtensionChange={setExtension}
                  displayName={displayName}
                  onDisplayNameChange={setDisplayName}
                />

                <hr className="divider" />

                <div className="field">
                  <label>Acil Fallback Telefonu</label>
                  <input
                    className="input"
                    value={translation.targetPhone}
                    onChange={(e) => translation.setTargetPhone(e.target.value)}
                    placeholder="Örn: 905XXXXXXXXX"
                  />
                </div>

                <div className="field">
                  <label style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>TTS Konuşma Hızı</span>
                    <span className="mono">{translation.ttsRate.toFixed(2)}x</span>
                  </label>
                  <input
                    className="rf-range"
                    style={{ width: '100%' }}
                    type="range"
                    min="0.7"
                    max="1.5"
                    step="0.05"
                    value={translation.ttsRate}
                    onChange={(e) => translation.setTtsRate(Number(e.target.value))}
                  />
                </div>

                <label className="check-row">
                  <span>Otomatik TTS Seslendirme</span>
                  <input
                    type="checkbox"
                    checked={translation.autoSpeak}
                    onChange={() => translation.setAutoSpeak((v) => !v)}
                  />
                </label>

                <label className="check-row">
                  <span>Hızlı İfadede Yerel TTS</span>
                  <input
                    type="checkbox"
                    checked={translation.speakLocalOnQuick}
                    onChange={() => translation.setSpeakLocalOnQuick((v) => !v)}
                  />
                </label>
              </section>

              <LiveStatusPanel
                phoneMode={phoneMode}
                apiConfigured={config.apiConfigured}
                canCall={snapshot.registrationState === 'registered' && snapshot.callState === 'idle'}
                currentExtension={snapshot.extension}
                localPeers={localPeers}
                logs={snapshot.logs}
                refreshSignal={refreshSignal}
                fallbackSignal={translation.fallbackSignal}
                onQuickCall={call}
              />
            </div>

            <TranslationTable
              mode="table"
              quickPhrases={translation.quickPhrases}
              isTranslating={translation.isTranslating}
              interimText={translation.interimText}
              draftTranslation={translation.draftTranslation}
              draftSource={translation.draftSource}
              error={translation.error}
              subtitles={translation.subtitles}
              onManualSend={(txt) => void translation.sendForTranslation(txt)}
              onQuickPhrase={translation.sendQuickPhrase}
              onAddCustomPhrase={translation.addCustomPhrase}
              onRemoveCustomPhrase={translation.removeCustomPhrase}
              onSpeak={translation.speakNow}
              onClearSubtitles={translation.clearSubtitles}
            />
          </div>
        )}
      </main>

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} commands={commands} />

      <DiagnosticsModal
        open={diagnosticsOpen}
        onClose={() => setDiagnosticsOpen(false)}
        apiConfigured={config.apiConfigured}
        claudeConfigured={config.claudeConfigured}
        fallbackWebhookConfigured={Boolean(config.fallbackWebhookConfigured)}
        sixGMode={sixGMode}
        sixGWsState={translation.sixGWsState}
        telemetry={translation.telemetry}
        cacheHits={translation.cacheHits}
        claudeHits={translation.claudeHits}
        freeApiHits={translation.freeApiHits}
        subtitles={translation.subtitles}
      />

      {snapshot.callState === 'ringing' && snapshot.callDirection === 'incoming' && (
        <IncomingCallModal
          remoteParty={snapshot.remoteParty}
          onAnswer={answer}
          onReject={hangup}
        />
      )}
    </div>
  );
}

export default App;
