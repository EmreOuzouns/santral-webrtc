# Santral WebRTC ve Fiziksel 6G Çeviri Paneli

Harici bir santral hesabı veya ücretli API anahtarı olmadan doğrudan yerelde çalışan, tarayıcı tabanlı P2P WebRTC sesli arama, 3 kademeli anlık konuşma çevirisi ve fiziksel 6G kanal/SemCom hesaplama uygulamasıdır.

## Ekran Görüntüleri

### 1. Arama ve Çeviri
![Arama ve Çeviri](docs/dashboard.png)

### 2. 6G Sinyal Sahnesi
![6G Sinyal Sahnesi](docs/sixg-stage.png)

### 3. Kanal Bütçesi ve Çeviri Karşılaştırması
![Kanal Bütçesi Modalı](docs/diagnostics-modal.png)

## Mimari Akış

```mermaid
flowchart LR
    TabA["Sekme 1 (Dahili 101)"] <-- "RTCPeerConnection + DataChannel" --> TabB["Sekme 2 (Dahili 102)"]
    TabA -- "Sinyalleşme (/ws/webrtc)" --> Hub["Node.js WebSocket Hub"]
    TabB -- "Sinyalleşme (/ws/webrtc)" --> Hub
    Mic["STT / Serbest Metin"] --> T1{"1. Yerel Önbellek (<5ms)"}
    T1 -- "Eşleşmedi" --> T2["2. Claude API (Opsiyonel) -> 3. MyMemory (Anahtarsız)"]
    T1 -- "Eşleşti" --> Ch["Fiziksel 6G Kanal Motoru (FSPL / SNR / Shannon)"]
    T2 --> Ch
    Ch -- "SNR >= 0 dB" --> WS["6G Akışı (/ws/6g/stream)"]
    Ch -- "Afet Çöküşü veya SNR < 0 dB" --> FB["Fallback Webhook / Yerel Acil Kuyruk"]
```

## Çalışan Özellikler (Sıfır Anahtar ile Hazır)

- **3 Sade Sekmeli Arayüz (Açık + Opsiyonel Koyu Tema):**
  - **Arama ve Çeviri:** Üstte tek satırlık hızlı bağlantı, dil seçimi ve mikrofon şeridi. Solda `Softphone` (24 çubuklu canlı ses dalga formu, tuş takımı, çevrimiçi dahililer), sağda hızlı ifadeler (`Alt+1..6`) ve canlı çeviri akışı.
  - **6G Sinyal Sahnesi:** 4 canlı KPI kartı, sürüklenebilir cihazlı SVG 6G radyo sahnesi, yarım daire SNR kadranı ve paket zaman şeridi.
  - **Kayıtlar ve Ayarlar:** `Yerel WebRTC / Harici SIP` ayarları, acil fallback telefonu, TTS hızı, fallback kuyruğu, özel hızlı ifade ekleme, arama, filtreler ve CSV dışa aktarma destekli tablo.
  - **`Ctrl+K` Komut Paleti:** Bant/ortam değişimi, tema geçişi, sekme açma ve hızlı ifadeler klavyeden çalıştırılabilir.
- **Yerel P2P WebRTC Sesli Arama (Hesapsız):** Node.js üzerinde yerleşik `/ws/webrtc` sinyalleşme sunucusuyla iki tarayıcı sekmesinde veya telefon ile bilgisayar arasında şifresiz (`101` ve `102`) gerçek `RTCPeerConnection` ses görüşmesi kurulur. İsteğe bağlı olarak `Harici SIP (NCVAV / JsSIP)` moduna geçilebilir.
- **Arama İçi Canlı Çeviri Köprüsü:** Aktif WebRTC görüşmesinde açılan `RTCDataChannel` üzerinden çevrilen cümle doğrudan karşı cihazın ekranına düşer ve isteğe bağlı TTS ile seslendirilir.
- **3 Kademeli Anahtarsız Çeviri Motoru:**
  1. Tarayıcı içi yerel önbellek (`<5 ms`).
  2. `.env` içinde geçerli `ANTHROPIC_API_KEY` varsa Claude API.
  3. Anahtar boşsa veya yetkisizse otomatik ücretsiz MyMemory REST API yedeği.
- **Fiziksel 6G Kanal ve SemCom Hesaplama Motoru:**
  - `Sub-6GHz (3.5 GHz)`, `mmWave (28 GHz)`, `6G THz (140 GHz)` ve `LEO Uydu NTN (20 GHz / 550 km)` bantları arasında tek tık geçiş.
  - Mesafe (`10 m` - `1000 m`) ve ortam koşulu (`Açık Görüş`, `Bina Engeli`, `Yoğun Yağmur`, `Afet Çöküşü`) değiştikçe gerçek `FSPL`, atmosferik soğurma, `SNR (dB)`, `Shannon Kapasitesi (Mbps / Gbps)` ve paket kaybı hesaplanır.
  - Konuşmanın kelime sayısından hesaplanan tahmini `16 kHz PCM` (`32 KB/sn`) ve `24 kbps Opus` ses boyutları ile gönderilen UTF-8 metin boyutu karşılaştırılır.
- **Fallback Webhook ve Acil Kuyruk:** Ağ çöküşünde veya `SNR < 0 dB` durumunda `.env` içindeki `FALLBACK_WEBHOOK_URL` adresine HTTP POST bildirimi atılır; tanımlı değilse `/api/6g/fallback-log` kuyruğunda tutulup arayüzden yeniden denenebilir.

## Kurulum ve Çalıştırma

Node.js 20+ (LTS) yeterlidir. `.env` dosyası oluşturmadan yerel P2P arama, serbest çeviri ve fiziksel 6G kanal motoru doğrudan çalışır.

```bash
npm install
npm run install:all
npm run dev
```

Windows PowerShell script kısıtlaması varsa `npm` yerine `npm.cmd` kullanın:

```powershell
npm.cmd install
npm.cmd run install:all
npm.cmd run dev
```

Derlenmiş tek port modunda (`client/dist` doğrudan Express üzerinden sunulur, telefon tüneli için idealdir):

```bash
npm run build
npm run start --prefix server
```

Çalışan adresler:
- Arayüz (geliştirme): `http://localhost:5173`
- Backend + derlenmiş arayüz: `http://localhost:3001`
- Yerel WebRTC Sinyalleşme: `ws://localhost:3001/ws/webrtc`
- 6G Telemetri Akışı: `ws://localhost:3001/ws/6g/stream`

Telefon ile test için:
- Mikrofon izinleri HTTPS gerektirdiği için `http://localhost:3001` adresini Cloudflare Quick Tunnel gibi bir tünelden açıp (`npx cloudflared tunnel --url http://localhost:3001`) telefonda `102`, bilgisayarda `101` ile bağlanabilirsiniz. İstemci `ws://` / `wss://` adreslerini açıldığı sayfadan otomatik türetir.

## Ortam Değişkenleri (`.env`, Tamamı Opsiyonel)

| Değişken | Varsayılan | Açıklama |
| --- | --- | --- |
| `SIXG_MODE` | `local` | `local` (fiziksel kanal motoru + yerel WS) veya `remote` |
| `FALLBACK_WEBHOOK_URL` | - | Afet çöküşünde HTTP POST bildirimi atılacak URL (`ntfy.sh`, Discord, Slack vb.) |
| `ANTHROPIC_API_KEY` | - | Verilirse Claude birincil çeviri motoru olur; yoksa ücretsiz MyMemory çalışır |
| `ANTHROPIC_MODEL` | `claude-sonnet-5-5` | Claude kullanıldığında seçilen model |
| `NCVAV_TOKEN` | - | Harici `capi.ncvav.com` SIP santral erişimi için opsiyonel anahtar |
| `SIP_WSS_URL` / `SIP_DOMAIN` | `wss://cls.ncvav.com:4443/ws` | Harici SIP modu ayarları |
| `PORT` | `3001` | Backend HTTP ve WebSocket portu |

## Test ve Doğrulama

```bash
npm run typecheck
npm test
npm run build
```

Test paketi toplam **14 test** çalıştırır (`server`: 8 fiziksel kanal, fallback ve API testi; `client`: 6 yerel önbellek ve telemetri ayrıştırma testi). `.github/workflows/ci.yml` her `push` ve `pull_request` üzerinde tüm kontrolleri otomatik çalıştırır.

## Proje Yapısı

- `client/`: React, Vite, `LocalWebRtcEngine`, JsSIP, 3 sekmeli arayüz, `RfLinkStage`, `AudioWaveform` ve `CommandPalette`.
- `server/`: Express API (`client/dist` statik sunumu dahil), fiziksel 6G kanal motoru (`channelModel.ts`), 3 kademeli çeviri (`translationService.ts`), fallback servisi (`fallbackService.ts`), çift kanallı RFC 6455 WebSocket sunucusu (`localWsHub.ts`) ve `node:test` testleri.
- `deploy/`: Genel `systemd`, Nginx ve dağıtım şablonları.
- `fastapi_module/`: İsteğe bağlı Python FastAPI sürümü.
- `local_preview/`: Python standart kütüphanesi ile küçük önizleme sunucusu.

## Lisans

MIT ([LICENSE](LICENSE))
