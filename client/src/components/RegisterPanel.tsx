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
}

const STATE_LABELS: Record<RegistrationState, { text: string; color: string }> = {
  disconnected: { text: 'Çevrimdışı', color: '#a6c4c2' },
  connecting: { text: 'Bağlanıyor...', color: '#fcd34d' },
  connected: { text: 'WS Bağlı', color: '#fcd34d' },
  registered: { text: 'Kayıtlı', color: '#6ee7b7' },
  registration_failed: { text: 'Bağlantı Hatası', color: '#fca5a5' },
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
}: RegisterPanelProps) {
  const [extension, setExtension] = useState('101');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('Kullanici 101');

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
      setExtension(newExt.trim());
      setPassword(newPass.trim());
      setDisplayName(newName.trim());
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
    <div className="sidebar-block">
      <div className="segmented">
        <button
          type="button"
          className={`segmented-btn ${phoneMode === 'local' ? 'active' : ''}`}
          onClick={() => onPhoneModeChange('local')}
        >
          Yerel WebRTC
        </button>
        <button
          type="button"
          className={`segmented-btn ${phoneMode === 'sip' ? 'active' : ''}`}
          onClick={() => onPhoneModeChange('sip')}
        >
          Harici SIP
        </button>
      </div>

      <div className="sidebar-status-row">
        <span>{phoneMode === 'local' ? 'Yerel P2P (Şifresiz)' : `SIP (${sipDomain})`}</span>
        <strong style={{ color: statusMeta.color }}>{statusMeta.text}</strong>
      </div>

      <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="sidebar-field">
          <label>Dahili Numara</label>
          <input
            className="sidebar-input"
            value={extension}
            onChange={(e) => setExtension(e.target.value)}
            placeholder="101"
            disabled={isConnected}
            required
          />
        </div>

        {phoneMode === 'sip' && (
          <div className="sidebar-field">
            <label>SIP Şifresi</label>
            <input
              className="sidebar-input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Santral şifresi"
              disabled={isConnected}
              required
            />
          </div>
        )}

        <div className="sidebar-field">
          <label>Görünen Ad</label>
          <input
            className="sidebar-input"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Kullanici 101"
            disabled={isConnected}
          />
        </div>

        <div className="sidebar-row">
          {!isConnected ? (
            <button type="submit" className="sidebar-btn-ghost" style={{ flex: 1 }}>
              <LogIn size={14} /> {phoneMode === 'local' ? 'Odaya Bağlan' : 'SIP Bağlan'}
            </button>
          ) : (
            <button
              type="button"
              className="sidebar-btn-ghost"
              style={{ flex: 1, background: 'rgba(194, 65, 12, 0.45)', borderColor: '#fb923c' }}
              onClick={onDisconnect}
            >
              <LogOut size={14} /> Bağlantıyı Kes
            </button>
          )}

          {phoneMode === 'sip' && apiConfigured && (
            <button
              type="button"
              className="sidebar-btn-ghost"
              onClick={() => setShowCreate((v) => !v)}
              title="Yeni WebRTC Dahilisi Oluştur"
            >
              <Plus size={14} />
            </button>
          )}
        </div>
      </form>

      {createMsg && (
        <div style={{ fontSize: '0.74rem', color: '#99f6e4', padding: '4px 2px' }}>
          {createMsg}
        </div>
      )}

      {phoneMode === 'sip' && showCreate && (
        <form
          onSubmit={handleCreateExtension}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
            padding: 9,
            borderRadius: 8,
            background: 'rgba(0, 0, 0, 0.22)',
          }}
        >
          <div className="sidebar-field">
            <label>Yeni Dahili</label>
            <input
              className="sidebar-input"
              value={newExt}
              onChange={(e) => setNewExt(e.target.value)}
              placeholder="105"
              required
            />
          </div>
          <div className="sidebar-field">
            <label>Ad Soyad</label>
            <input
              className="sidebar-input"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Yeni Kullanici"
              required
            />
          </div>
          <div className="sidebar-field">
            <label>Şifre</label>
            <input
              className="sidebar-input"
              type="password"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="Güçlü şifre"
              required
            />
          </div>
          <button type="submit" className="sidebar-btn-ghost" disabled={creating}>
            {creating ? 'Oluşturuluyor...' : 'Dahili Oluştur'}
          </button>
        </form>
      )}
    </div>
  );
}
