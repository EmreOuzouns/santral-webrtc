import { useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  ChevronDown,
  ChevronRight,
  Languages,
  LayoutDashboard,
  Mic,
  MicOff,
  PanelLeft,
  Phone,
  Radio,
  RefreshCw,
} from 'lucide-react';
import { api } from './core/api';
import { DiagnosticsModal } from './components/DiagnosticsModal';
import { IncomingCallModal } from './components/IncomingCallModal';
import { KpiStrip } from './components/KpiStrip';
import { LiveStatusPanel } from './components/LiveStatusPanel';
import { RegisterPanel } from './components/RegisterPanel';
import { Softphone } from './components/Softphone';
import { TranslationTable } from './components/TranslationTable';
import { TransmissionTimeline } from './components/TransmissionTimeline';
import { useSipPhone } from './hooks/useSipPhone';
import { useVoiceTranslation } from './hooks/useVoiceTranslation';

type WorkspaceView = 'overview' | 'phone' | 'translation';

const LANGUAGES = [
  { code: 'tr-TR', label: 'Türkçe (TR)' },
  { code: 'en-US', label: 'İngilizce (EN)' },
  { code: 'de-DE', label: 'Almanca (DE)' },
  { code: 'fr-FR', label: 'Fransızca (FR)' },
  { code: 'es-ES', label: 'İspanyolca (ES)' },
  { code: 'ar-SA', label: 'Arapça (AR)' },
];

export function App() {
  const {
    snapshot,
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
  } = useSipPhone();

  const translation = useVoiceTranslation(
    config.sixGWsUrl,
    config.claudeConfigured,
    Boolean(config.serverSttAvailable),
    Boolean(config.serverTtsAvailable),
  );

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeView, setActiveView] = useState<WorkspaceView>('overview');
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  // Sol panel katlanabilir kategori durumları
  const [openGroups, setOpenGroups] = useState({
    network: true,
    sip: true,
    speech: true,
  });

  const toggleGroup = (key: keyof typeof openGroups) => {
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const sixGMode = config.sixGMode || 'local';
  const isOutage = translation.telemetry?.scenario === 'outage';

  const handleSwapLanguages = () => {
    const prev = translation.sourceLang;
    translation.setSourceLang(translation.targetLang);
    translation.setTargetLang(prev);
  };

  const switchScenario = (scenario: 'normal' | 'outage') => {
    if (sixGMode !== 'local') return;
    void api.setSixGScenario(scenario);
  };

  return (
    <div className="app-frame">
      {/* Uzak WebRTC ses akışının çalınacağı gizli audio elementi */}
      <audio ref={audioRef} autoPlay playsInline />

      {/* Üst Şerit */}
      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="sidebar-toggle"
            onClick={() => setSidebarOpen((v) => !v)}
          >
            <PanelLeft size={16} /> Panel
          </button>

          <div className="topbar-brand">
            <div className="topbar-logo">
              <Radio size={18} />
            </div>
            <div>
              <div className="topbar-title">Santral WebRTC</div>
              <div className="topbar-sub">
                {config.sipDomain} · {sixGMode === 'local' ? 'Yerel Simülatör' : 'Uzak 6G'}
              </div>
            </div>
          </div>
        </div>

        {/* Çalışma Alanı Kategori Sekmeleri */}
        <nav className="topbar-nav" aria-label="Çalışma alanı kategorileri">
          <button
            type="button"
            className={`topbar-pill-btn ${activeView === 'overview' ? 'active' : ''}`}
            onClick={() => setActiveView('overview')}
          >
            <LayoutDashboard size={14} /> Genel Bakış
          </button>
          <button
            type="button"
            className={`topbar-pill-btn ${activeView === 'phone' ? 'active' : ''}`}
            onClick={() => setActiveView('phone')}
          >
            <Phone size={14} /> Sesli Arama
          </button>
          <button
            type="button"
            className={`topbar-pill-btn ${activeView === 'translation' ? 'active' : ''}`}
            onClick={() => setActiveView('translation')}
          >
            <Languages size={14} /> Çeviri ve 6G
          </button>
        </nav>

        {/* Sağ Durum ve Hızlı İşlemler */}
        <div className="topbar-status">
          <span className={`topbar-dot-pill ${snapshot.registrationState === 'registered' ? 'ok' : ''}`}>
            <span className="status-dot" /> SIP: {snapshot.registrationState === 'registered' ? snapshot.extension : 'Kapalı'}
          </span>
          <span className={`topbar-dot-pill ${translation.sixGWsState === 'connected' ? 'ok' : 'warn'}`}>
            <span className="status-dot" /> WS: {translation.sixGWsState === 'connected' ? 'Bağlı' : 'Bekliyor'}
          </span>
          <button
            type="button"
            className="topbar-pill-btn"
            onClick={() => setDiagnosticsOpen(true)}
          >
            <BarChart3 size={14} /> Karşılaştır
          </button>
        </div>
      </header>

      <div className="app-body">
        {/* Kategorileşmiş Sol Kontrol Paneli */}
        <aside className={`sidebar ${sidebarOpen ? '' : 'collapsed'}`}>
          {/* 1. Ağ ve 6G Modu */}
          <div className="sidebar-group">
            <button
              type="button"
              className="sidebar-group-head"
              onClick={() => toggleGroup('network')}
            >
              <span className="sidebar-group-title">
                {openGroups.network ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                1. Ağ ve 6G Modu
              </span>
              <span className={`sidebar-mini-tag ${isOutage ? 'danger' : 'ok'}`}>
                {isOutage ? 'ÇÖKÜŞ' : '6G'}
              </span>
            </button>

            {openGroups.network && (
              <div className="sidebar-group-body">
                <div className="segmented">
                  <button
                    type="button"
                    className={`segmented-btn ${!isOutage ? 'active' : ''}`}
                    onClick={() => switchScenario('normal')}
                    disabled={sixGMode !== 'local'}
                  >
                    Normal 6G
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${isOutage ? 'danger-active' : ''}`}
                    onClick={() => switchScenario('outage')}
                    disabled={sixGMode !== 'local'}
                  >
                    Ağ Çöküşü
                  </button>
                </div>

                <div className="sidebar-row">
                  <button
                    type="button"
                    className="sidebar-btn-ghost"
                    style={{ flex: 1 }}
                    onClick={() => setDiagnosticsOpen(true)}
                  >
                    <BarChart3 size={13} /> Yol Karşılaştır
                  </button>
                  <button
                    type="button"
                    className="sidebar-btn-ghost"
                    onClick={translation.reconnectSixG}
                    title={`Yeniden bağlan: ${config.sixGWsUrl}`}
                  >
                    <RefreshCw size={13} />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 2. SIP Santral Hesabı */}
          <div className="sidebar-group">
            <button
              type="button"
              className="sidebar-group-head"
              onClick={() => toggleGroup('sip')}
            >
              <span className="sidebar-group-title">
                {openGroups.sip ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                2. SIP Santral Hesabı
              </span>
              <span
                className={`sidebar-mini-tag ${
                  snapshot.registrationState === 'registered' ? 'ok' : ''
                }`}
              >
                {snapshot.registrationState === 'registered' ? 'KAYITLI' : 'KAPALI'}
              </span>
            </button>

            {openGroups.sip && (
              <div className="sidebar-group-body">
                <RegisterPanel
                  registrationState={snapshot.registrationState}
                  sipDomain={config.sipDomain}
                  apiConfigured={config.apiConfigured}
                  onConnect={connect}
                  onDisconnect={disconnect}
                  onExtensionCreated={() => setRefreshSignal((n) => n + 1)}
                />
              </div>
            )}
          </div>

          {/* 3. Dil ve Ses Ayarları */}
          <div className="sidebar-group">
            <button
              type="button"
              className="sidebar-group-head"
              onClick={() => toggleGroup('speech')}
            >
              <span className="sidebar-group-title">
                {openGroups.speech ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                3. Dil ve Ses Ayarları
              </span>
              <span className="sidebar-mini-tag mono">
                {translation.sourceLang.slice(0, 2).toUpperCase()}-
                {translation.targetLang.slice(0, 2).toUpperCase()}
              </span>
            </button>

            {openGroups.speech && (
              <div className="sidebar-group-body">
                <div className="sidebar-field">
                  <label>
                    <span>Konuşma Dili (STT)</span>
                    <button
                      type="button"
                      className="sidebar-btn-ghost"
                      style={{ padding: '2px 6px', fontSize: '0.7rem' }}
                      onClick={handleSwapLanguages}
                      title="Dilleri değiştir"
                    >
                      <ArrowLeftRight size={11} /> Değiştir
                    </button>
                  </label>
                  <select
                    className="sidebar-select"
                    value={translation.sourceLang}
                    onChange={(e) => translation.setSourceLang(e.target.value)}
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sidebar-field">
                  <label>Hedef Dil (Çeviri / TTS)</label>
                  <select
                    className="sidebar-select"
                    value={translation.targetLang}
                    onChange={(e) => translation.setTargetLang(e.target.value)}
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sidebar-field">
                  <label>SMS Fallback Telefonu</label>
                  <input
                    className="sidebar-input"
                    value={translation.targetPhone}
                    onChange={(e) => translation.setTargetPhone(e.target.value)}
                    placeholder="905XXXXXXXXX"
                  />
                </div>

                <div className="sidebar-field">
                  <label>
                    <span>TTS Konuşma Hızı</span>
                    <span className="mono">{translation.ttsRate.toFixed(2)}x</span>
                  </label>
                  <input
                    className="sidebar-range"
                    type="range"
                    min="0.7"
                    max="1.5"
                    step="0.05"
                    value={translation.ttsRate}
                    onChange={(e) => translation.setTtsRate(Number(e.target.value))}
                  />
                </div>

                <label className="sidebar-toggle-row">
                  <span>Otomatik TTS Seslendirme</span>
                  <input
                    type="checkbox"
                    checked={translation.autoSpeak}
                    onChange={() => translation.setAutoSpeak((v) => !v)}
                  />
                </label>

                <label className="sidebar-toggle-row">
                  <span>Hızlı İfadede Yerel TTS</span>
                  <input
                    type="checkbox"
                    checked={translation.speakLocalOnQuick}
                    onChange={() => translation.setSpeakLocalOnQuick((v) => !v)}
                  />
                </label>
              </div>
            )}
          </div>

          {/* Alt Ana Aksiyon */}
          <button
            type="button"
            className={`sidebar-cta ${translation.isListening ? 'listening' : ''}`}
            onClick={translation.toggleListening}
          >
            {translation.isListening ? <MicOff size={16} /> : <Mic size={16} />}
            {translation.isListening ? 'STT DİNLEMEYİ DURDUR' : 'CANLI STT BAŞLAT'}
          </button>
        </aside>

        {/* Sağ Ana Çalışma Alanı */}
        <main className="workspace">
          {configError && (
            <div className="alert">
              Backend sunucusuna ulaşılamadı ({configError}). Sunucunun <code>http://localhost:3001</code>{' '}
              adresinde çalıştığından emin olun.
            </div>
          )}

          {/* Canlı Sayısal Metrik Kartları */}
          <KpiStrip
            telemetry={translation.telemetry}
            subtitles={translation.subtitles}
            cacheHits={translation.cacheHits}
            claudeHits={translation.claudeHits}
            sixGMode={sixGMode}
          />

          {/* Zaman Şeridi (Genel Bakış ve Çeviri sekmesinde) */}
          {activeView !== 'phone' && (
            <TransmissionTimeline
              subtitles={translation.subtitles}
              scenario={translation.telemetry?.scenario || null}
            />
          )}

          {activeView === 'overview' && (
            <div className="workspace-lower">
              <div className="left-stack">
                <Softphone
                  snapshot={snapshot}
                  callDurationSec={callDurationSec}
                  onCall={call}
                  onHangup={hangup}
                  onToggleMute={toggleMute}
                  onToggleHold={toggleHold}
                  onSendDtmf={sendDtmf}
                />

                <LiveStatusPanel
                  apiConfigured={config.apiConfigured}
                  canCall={snapshot.registrationState === 'registered' && snapshot.callState === 'idle'}
                  currentExtension={snapshot.extension}
                  logs={snapshot.logs}
                  refreshSignal={refreshSignal}
                  onQuickCall={call}
                />
              </div>

              <TranslationTable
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

          {activeView === 'phone' && (
            <div className="workspace-phone-grid">
              <Softphone
                snapshot={snapshot}
                callDurationSec={callDurationSec}
                onCall={call}
                onHangup={hangup}
                onToggleMute={toggleMute}
                onToggleHold={toggleHold}
                onSendDtmf={sendDtmf}
              />
              <LiveStatusPanel
                apiConfigured={config.apiConfigured}
                canCall={snapshot.registrationState === 'registered' && snapshot.callState === 'idle'}
                currentExtension={snapshot.extension}
                logs={snapshot.logs}
                refreshSignal={refreshSignal}
                onQuickCall={call}
              />
            </div>
          )}

          {activeView === 'translation' && (
            <TranslationTable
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
          )}
        </main>
      </div>

      <DiagnosticsModal
        open={diagnosticsOpen}
        onClose={() => setDiagnosticsOpen(false)}
        apiConfigured={config.apiConfigured}
        claudeConfigured={config.claudeConfigured}
        sixGMode={sixGMode}
        sixGWsState={translation.sixGWsState}
        telemetry={translation.telemetry}
        cacheHits={translation.cacheHits}
        claudeHits={translation.claudeHits}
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
