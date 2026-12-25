# Santral WebRTC ve Fiziksel 6G Çeviri Paneli

Harici bir santral hesabı veya ücretli API anahtarı olmadan doğrudan yerelde çalışan, tarayıcı tabanlı P2P WebRTC sesli arama, 3 kademeli anlık konuşma çevirisi ve fiziksel 6G kanal/SemCom hesaplama uygulamasıdır.

## Ekran Görüntüleri

### Ana Çalışma Alanı
![Santral WebRTC Ana Arayüz](docs/dashboard.png)

### Fiziksel 6G Kanal ve Çeviri Karşılaştırması
![İletim ve Fiziksel 6G Karşılaştırması](docs/diagnostics-modal.png)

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

## Çalışan Temel Özellikler (Sıfır Anahtar ile Hazır)

- **Yerel P2P WebRTC Sesli Arama (Hesapsız):** Node.js üzerinde yerleşik `/ws/webrtc` sinyalleşme sunucusuyla iki tarayıcı sekmesinde şifresiz (`101` ve `102`) gerçek `RTCPeerConnection` ses görüşmesi kurulur. Softphone içinde canlı ses seviyesi göstergesi (`Web Audio API`) bulunur; isteğe bağlı olarak `Harici SIP (NCVAV / JsSIP)` moduna geçilebilir.
- **Arama İçi Canlı Çeviri Köprüsü:** Aktif WebRTC görüşmesinde açılan `RTCDataChannel` üzerinden bir tarafın çevirdiği cümle doğrudan karşı sekmenin altyazı tablosuna düşer ve isteğe bağlı TTS ile seslendirilir.
- **3 Kademeli Anahtarsız Çeviri Motoru:**
  1. Tarayıcı içi yerel önbellek (`<5 ms`).
  2. `.env` içinde geçerli `ANTHROPIC_API_KEY` varsa Claude API.
  3. Anahtar boşsa veya yetkisizse otomatik olarak ücretsiz MyMemory REST API yedeği (herhangi bir Türkçe/İngilizce/Almanca/Fransızca/İspanyolca/Arapça serbest cümle anında çevrilir).
- **Fiziksel 6G Kanal ve SemCom Hesaplama Motoru:**
  - `Sub-6GHz (3.5 GHz)`, `mmWave (28 GHz)`, `6G THz (140 GHz)` ve `LEO Uydu NTN (20 GHz / 550 km)` bantları arasında anlık geçiş.
  - Mesafe (`10 m` - `1000 m`) ve ortam koşulu (`Açık Görüş`, `Bina Engeli`, `Yoğun Yağmur`, `Afet Çöküşü`) değiştikçe gerçek `FSPL`, atmosferik soğurma, `SNR (dB)`, `Shannon Kapasitesi (Mbps / Gbps)` ve paket kaybı yeniden hesaplanır.
  - Sabit sayı yerine konuşmanın kelime sayısından hesaplanan gerçek `16 kHz PCM` (`32 KB/sn`) ve `24 kbps Opus` ses boyutları ile gönderilen UTF-8 metin boyutu karşılaştırılır.
- **Gerçek Fallback Webhook ve Acil Kuyruk:** Ağ çöküşünde veya `SNR < 0 dB` durumunda `.env` içindeki `FALLBACK_WEBHOOK_URL` adresine gerçek HTTP POST bildirimi gönderilir; tanımlı değilse `/api/6g/fallback-log` yerel kuyruğuna kaydedilip arayüzden takip ve yeniden deneme yapılabilir.
- **Kategorileşmiş Arayüz:** 4 canlı KPI kartı, `Genel Bakış / Sesli Arama / Çeviri ve 6G` sekmeleri, 3 katlanabilir sol panel grubu, zaman şeridi, kategorili hızlı ifadeler (`Alt+1..6`), aramalı ve CSV dışa aktarmalı tablo.

## Kurulum ve Çalıştırma

Node.js 20+ (LTS) yeterlidir. `.env` dosyası oluşturmadan bile yerel P2P arama, serbest çeviri ve fiziksel 6G kanal motoru doğrudan çalışır.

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

Çalışan adresler:
- Arayüz: `http://localhost:5173`
- Backend API: `http://localhost:3001`
- Yerel WebRTC Sinyalleşme: `ws://localhost:3001/ws/webrtc`
- 6G Telemetri Akışı: `ws://localhost:3001/ws/6g/stream`

İki sekmede sesli arama testi:
1. İlk sekmede `http://localhost:5173` açın, soldan `101` ile **Odaya Bağlan** butonuna basın.
2. İkinci bir sekme açın, `102` ile **Odaya Bağlan** butonuna basın.
3. `Anlık Sistem Durumu` listesinden diğer dahiliyi tek tıkla arayın; karşı sekmede gelen arama penceresi açılır.

## Ortam Değişkenleri (`.env`, Tamamı Opsiyonel)

| Değişken | Varsayılan | Açıklama |
| --- | --- | --- |
| `SIXG_MODE` | `local` | `local` (fiziksel kanal motoru + yerel WS) veya `remote` |
| `FALLBACK_WEBHOOK_URL` | - | Afet çöküşünde gerçek HTTP POST bildirimi atılacak URL (`ntfy.sh`, Discord, Slack vb.) |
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

Test paketi toplam **14 test** çalıştırır (`server`: 8 fiziksel kanal, fallback ve API testi; `client`: 6 yerel önbellek ve telemetri ayrıştırma testi). `.github/workflows/ci.yml` her `push` ve `pull_request` üzerinde tüm bu kontrolleri otomatik doğrular.

## Proje Yapısı

- `client/`: React, Vite, `LocalWebRtcEngine`, JsSIP ve kategorileşmiş arayüz.
- `server/`: Express API, fiziksel 6G kanal motoru (`channelModel.ts`), 3 kademeli çeviri (`translationService.ts`), fallback servisi (`fallbackService.ts`), sıfır bağımlılıklı çift kanallı RFC 6455 WebSocket sunucusu (`localWsHub.ts`) ve `node:test` testleri.
- `deploy/`: Genel `systemd`, Nginx ve dağıtım şablonları.
- `fastapi_module/`: İsteğe bağlı Python FastAPI sürümü.
- `local_preview/`: Python standart kütüphanesi ile küçük önizleme sunucusu.

## Lisans

MIT ([LICENSE](LICENSE))
