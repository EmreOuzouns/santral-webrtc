import { useState, type FormEvent } from 'react';
import { LogIn, LogOut, Plus } from 'lucide-react';
import { api } from '../core/api';
import type { RegistrationState } from '../core/SipPhoneEngine';
import type { PhoneMode } from '../hooks/useSipPhone';

interface RegisterPanelProps {
  phoneMode: PhoneMode;
  onPhoneModeChange: (mode: PhoneMode) => void;
  registrationState: RegistrationState;
  sipDomain: string;
  apiConfigured: boolean;
  onConnect: (extension: string, password: string, displayName?: string) => void;
  onDisconnect: () => void;
  onExtensionCreated?: () => void;
  extension: string;
  onExtensionChange: (ext: string) => void;
  displayName: string;
  onDisplayNameChange: (name: string) => void;
}

const STATE_LABELS: Record<RegistrationState, { text: string; cls: string }> = {
  disconnected: { text: 'Çevrimdışı', cls: '' },
  connecting: { text: 'Bağlanıyor...', cls: 'warn' },
  connected: { text: 'WS Bağlı', cls: 'warn' },
  registered: { text: 'Kayıtlı', cls: 'ok' },
  registration_failed: { text: 'Bağlantı Hatası', cls: 'err' },
};

export function RegisterPanel({
  phoneMode,
  onPhoneModeChange,
  registrationState,
  sipDomain,
  apiConfigured,
  onConnect,
  onDisconnect,
  onExtensionCreated,
  extension,
  onExtensionChange,
  displayName,
  onDisplayNameChange,
}: RegisterPanelProps) {
  const [password, setPassword] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [newExt, setNewExt] = useState('');
  const [newPass, setNewPass] = useState('');
  const [newName, setNewName] = useState('');
  const [createMsg, setCreateMsg] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const isConnected =
    registrationState === 'registered' ||
    registrationState === 'connecting' ||
    registrationState === 'connected';

  const statusMeta = STATE_LABELS[registrationState];

  const handleLogin = (e: FormEvent) => {
    e.preventDefault();
    if (!extension.trim()) return;
    if (phoneMode === 'sip' && !password.trim()) return;
    onConnect(extension.trim(), password.trim(), displayName.trim() || undefined);
  };

  const handleCreateExtension = async (e: FormEvent) => {
    e.preventDefault();
    if (!newExt.trim() || !newPass.trim() || !newName.trim()) return;

    setCreating(true);
    setCreateMsg(null);
    try {
      await api.createExtension({
        displayname: newName.trim(),
        extension: newExt.trim(),
        password: newPass.trim(),
        webrtc: 'yes',
      });
      setCreateMsg(`Dahili ${newExt.trim()} oluşturuldu.`);
      onExtensionChange(newExt.trim());
      setPassword(newPass.trim());
      onDisplayNameChange(newName.trim());
      setNewExt('');
      setNewPass('');
      setNewName('');
      setShowCreate(false);
      onExtensionCreated?.();
    } catch (err) {
      setCreateMsg(err instanceof Error ? err.message : 'Dahili oluşturulamadı.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="segmented-light">
        <button
          type="button"
          className={`segmented-light-btn ${phoneMode === 'local' ? 'active' : ''}`}
          onClick={() => onPhoneModeChange('local')}
        >
          Yerel WebRTC
        </button>
        <button
          type="button"
          className={`segmented-light-btn ${phoneMode === 'sip' ? 'active' : ''}`}
          onClick={() => onPhoneModeChange('sip')}
        >
          Harici SIP
        </button>
      </div>

      <div className="status-inline-row">
        <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
          {phoneMode === 'local' ? 'Yerel P2P (Şifresiz)' : `SIP (${sipDomain})`}
        </span>
        <span className={`badge ${statusMeta.cls}`}>{statusMeta.text}</span>
      </div>

      <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="field" style={{ marginBottom: 0 }}>
          <label>Dahili Numara</label>
          <input
            className="input"
            value={extension}
            onChange={(e) => onExtensionChange(e.target.value)}
            placeholder="101"
            disabled={isConnected}
            required
          />
        </div>

        {phoneMode === 'sip' && (
          <div className="field" style={{ marginBottom: 0 }}>
            <label>SIP Şifresi</label>
            <input
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Santral şifresi"
              disabled={isConnected}
              required
            />
          </div>
        )}

        <div className="field" style={{ marginBottom: 0 }}>
          <label>Görünen Ad</label>
          <input
            className="input"
            value={displayName}
            onChange={(e) => onDisplayNameChange(e.target.value)}
            placeholder="Kullanici 101"
            disabled={isConnected}
          />
        </div>

        <div className="inline-form">
          {!isConnected ? (
            <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
              <LogIn size={14} /> {phoneMode === 'local' ? 'Odaya Bağlan' : 'SIP Bağlan'}
            </button>
          ) : (
            <button type="button" className="btn btn-danger" style={{ flex: 1 }} onClick={onDisconnect}>
              <LogOut size={14} /> Bağlantıyı Kes
            </button>
          )}

          {phoneMode === 'sip' && apiConfigured && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setShowCreate((v) => !v)}
              title="Yeni WebRTC Dahilisi Oluştur"
            >
              <Plus size={14} />
            </button>
          )}
        </div>
      </form>

      {createMsg && <div className="alert info">{createMsg}</div>}

      {phoneMode === 'sip' && showCreate && (
        <form
          onSubmit={handleCreateExtension}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            padding: 12,
            borderRadius: 10,
            background: 'var(--card-subtle)',
            border: '1px solid var(--border)',
          }}
        >
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Yeni Dahili</label>
            <input
              className="input"
              value={newExt}
              onChange={(e) => setNewExt(e.target.value)}
              placeholder="105"
              required
            />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Ad Soyad</label>
            <input
              className="input"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Yeni Kullanici"
              required
            />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Şifre</label>
            <input
              className="input"
              type="password"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="Güçlü şifre"
              required
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={creating}>
            {creating ? 'Oluşturuluyor...' : 'Dahili Oluştur'}
          </button>
        </form>
      )}
    </div>
  );
}
