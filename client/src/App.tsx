import { useCallback, useEffect, useRef, useState } from 'react';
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
import { api, type ChannelConfig } from './core/api';
import type { PeerSubtitlePayload } from './core/LocalWebRtcEngine';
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

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeView, setActiveView] = useState<WorkspaceView>('overview');
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const [channelCfg, setChannelCfg] = useState<ChannelConfig>({
    band: 'thz',
    distanceM: 120,
    environment: 'los',
  });

  useEffect(() => {
    if (config.channelConfig) {
      setChannelCfg(config.channelConfig);
    }
  }, [config.channelConfig]);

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

  const applyChannelUpdate = (partial: Partial<ChannelConfig>) => {
    const next = { ...channelCfg, ...partial };
    setChannelCfg(next);
    if (sixGMode === 'local') {
      void api.updateSixGChannel(partial);
    }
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
                {phoneMode === 'local' ? 'Yerel P2P WebRTC' : config.sipDomain} ·{' '}
                {translation.telemetry?.bandLabel || '6G Fiziksel Kanal'}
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
          <span
            className={`topbar-dot-pill ${snapshot.registrationState === 'registered' ? 'ok' : ''}`}
          >
            <span className="status-dot" /> {phoneMode === 'local' ? 'P2P' : 'SIP'}:{' '}
            {snapshot.registrationState === 'registered' ? snapshot.extension : 'Kapalı'}
          </span>
          <span
            className={`topbar-dot-pill ${translation.sixGWsState === 'connected' ? 'ok' : 'warn'}`}
          >
            <span className="status-dot" /> 6G WS:{' '}
            {translation.sixGWsState === 'connected' ? 'Bağlı' : 'Bekliyor'}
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
          {/* 1. Fiziksel 6G Kanalı */}
          <div className="sidebar-group">
            <button
              type="button"
              className="sidebar-group-head"
              onClick={() => toggleGroup('network')}
            >
              <span className="sidebar-group-title">
                {openGroups.network ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                1. Fiziksel 6G Kanalı
              </span>
              <span className={`sidebar-mini-tag ${isOutage ? 'danger' : 'ok'}`}>
                {isOutage ? 'FALLBACK' : channelCfg.band.toUpperCase()}
              </span>
            </button>

            {openGroups.network && (
              <div className="sidebar-group-body">
                <div className="sidebar-field">
                  <label>Frekans Bandı</label>
                  <select
                    className="sidebar-select"
                    value={channelCfg.band}
                    disabled={sixGMode !== 'local'}
                    onChange={(e) =>
                      applyChannelUpdate({ band: e.target.value as ChannelConfig['band'] })
                    }
                  >
                    <option value="thz">6G THz (140 GHz / 2 GHz BW)</option>
                    <option value="mmwave">mmWave (28 GHz / 400 MHz)</option>
                    <option value="sub6">Sub-6GHz (3.5 GHz / 100 MHz)</option>
                    <option value="ntn">LEO Uydu NTN (20 GHz / 550 km)</option>
                  </select>
                </div>

                <div className="sidebar-field">
                  <label>
                    <span>Mesafe {channelCfg.band === 'ntn' ? '(Yer Ofseti)' : ''}</span>
                    <span className="mono">{channelCfg.distanceM} m</span>
                  </label>
                  <input
                    className="sidebar-range"
                    type="range"
                    min="10"
                    max="1000"
                    step="10"
                    disabled={sixGMode !== 'local'}
                    value={channelCfg.distanceM}
                    onChange={(e) => applyChannelUpdate({ distanceM: Number(e.target.value) })}
                  />
                </div>

                <div className="sidebar-field">
                  <label>Ortam Koşulu</label>
                  <select
                    className="sidebar-select"
                    value={channelCfg.environment}
                    disabled={sixGMode !== 'local'}
                    onChange={(e) =>
                      applyChannelUpdate({
                        environment: e.target.value as ChannelConfig['environment'],
                      })
                    }
                  >
                    <option value="los">Açık Görüş (LoS)</option>
                    <option value="nlos">Bina Engeli (NLoS)</option>
                    <option value="rain">Yoğun Yağmur</option>
                    <option value="outage">Afet Çöküşü (Fallback)</option>
                  </select>
                </div>

                <div className="sidebar-row">
                  <button
                    type="button"
                    className="sidebar-btn-ghost"
                    style={{ flex: 1 }}
                    onClick={() => setDiagnosticsOpen(true)}
                  >
                    <BarChart3 size={13} /> Kanal Bütçesi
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

          {/* 2. Sesli Arama Hesabı (Yerel P2P WebRTC / Harici SIP) */}
          <div className="sidebar-group">
            <button
              type="button"
              className="sidebar-group-head"
              onClick={() => toggleGroup('sip')}
            >
              <span className="sidebar-group-title">
                {openGroups.sip ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                2. Sesli Arama Bağlantısı
              </span>
              <span
                className={`sidebar-mini-tag ${
                  snapshot.registrationState === 'registered' ? 'ok' : ''
                }`}
              >
                {snapshot.registrationState === 'registered' ? 'BAĞLI' : 'KAPALI'}
              </span>
            </button>

            {openGroups.sip && (
              <div className="sidebar-group-body">
                <RegisterPanel
                  phoneMode={phoneMode}
                  onPhoneModeChange={setPhoneMode}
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
                  <label>Acil Fallback Telefonu</label>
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

          <KpiStrip
            telemetry={translation.telemetry}
            subtitles={translation.subtitles}
            cacheHits={translation.cacheHits}
            claudeHits={translation.claudeHits}
            freeApiHits={translation.freeApiHits}
            sixGMode={sixGMode}
          />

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
