# Santral WebRTC ve Gerçek Zamanlı Çeviri

Tarayıcı üzerinden SIP/WebRTC sesli arama yapabilen, konuşmayı anlık çeviren ve yerel 6G SemCom simülatörüyle ileten bireysel bir web uygulamasıdır. Harici bir takım sunucusuna ihtiyaç duymadan yerel olarak çalışır.

## Ekran Görüntüleri

### Ana Çalışma Alanı
![Santral WebRTC Ana Arayüz](docs/dashboard.png)

### İletim ve Çeviri Karşılaştırma Modalı
![İletim ve Çeviri Karşılaştırması](docs/diagnostics-modal.png)

## Mimari Akış

```mermaid
flowchart LR
    Mic["Tarayıcı Mikrofon (STT)"] --> Cache{"Yerel Önbellek (<5ms)"}
    Cache -- "Eşleşti" --> SixG["6G Katmanı (Yerel veya Uzak)"]
    Cache -- "Eşleşmedi" --> Claude["Backend Proxy -> Claude API"]
    Claude --> SixG
    SixG -- "Normal Mod" --> WS["WebSocket (/ws/6g/stream)"]
    SixG -- "Ağ Çöküşü + Telefon" --> SMS["SMS Fallback"]
    WS --> Table["Canlı Altyazı Tablosu & TTS"]
    SIP["JsSIP WebRTC"] <--> NCVAV["cls.ncvav.com / capi.ncvav.com"]
```

## Temel Özellikler

- **Sesli Arama (JsSIP + NCVAV):** Tarayıcı içi SIP kaydı, arama başlatma, cevaplama, sessize alma, bekletme, DTMF tuş takımı ve çevrimiçi dahili listesi.
- **Hibrit Konuşma Çevirisi:** Sık kullanılan ifadeler tarayıcı önbelleğinden `<5 ms` içinde çevrilir. Diğer cümleler backend proxy üzerinden Claude API'ye gönderilir; konuşma sürerken taslak (draft), cümle bitince kesin çeviri üretilir.
- **Kategorileşmiş Arayüz ve KPI Kartları:**
  - Üstte 4 canlı metrik kartı: çeviri gecikmesi (mini SVG çizgi grafikli), 6G kanal kalitesi (SNR / hat gecikmesi / paket kaybı), SemCom veri tasarrufu ve motor dağılımı.
  - `Genel Bakış`, `Sesli Arama` ve `Çeviri ve 6G` çalışma sekmeleri.
  - Katlanabilir 3 gruplu sol kontrol paneli (`Ağ ve 6G Modu`, `SIP Santral Hesabı`, `Dil ve Ses Ayarları`).
  - `Acil Durum`, `Görüşme` ve `Özel` kategorili hızlı ifade panosu (`Alt+1` .. `Alt+6`) ve arama + CSV dışa aktarma destekli sıralanabilir paket tablosu.
- **Yerel 6G Simülatörü ve WebSocket:** Ek paket kurmadan Node.js içinde çalışan RFC 6455 WebSocket sunucusu, `1200 KB` ham ses bazına göre tasarruf hesabı ve tek tıkla `Ağ Çöküşü (SMS Fallback)` testi.
- **Karşılaştırma ve Tanılama Modalı:** Yerel önbellek, Claude API, 6G kanalı ve SMS Fallback yollarını tek tabloda ve SVG veri boyutu grafiğiyle karşılaştırır.

## Kurulum ve Çalıştırma

Node.js 20+ (LTS) gerekir. `.env.example` dosyasını `.env` olarak kopyalayıp kendi anahtarlarınızı ekleyin.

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
- Yerel 6G WebSocket: `ws://localhost:3001/ws/6g/stream`

## Ortam Değişkenleri (`.env`)

| Değişken | Zorunlu | Varsayılan | Açıklama |
| --- | --- | --- | --- |
| `NCVAV_TOKEN` | Santral API için | - | `capi.ncvav.com` REST erişim anahtarı |
| `NCVAV_USERNAME` / `NCVAV_PASSWORD` | Opsiyonel | - | Token boşsa otomatik token almak için |
| `SIP_WSS_URL` | Opsiyonel | `wss://cls.ncvav.com:4443/ws` | WebRTC SIP WebSocket sunucusu |
| `SIP_DOMAIN` | Opsiyonel | `cls.ncvav.com` | SIP etki alanı |
| `ANTHROPIC_API_KEY` | Claude çevirisi için | - | Anthropic Messages API anahtarı |
| `ANTHROPIC_MODEL` | Opsiyonel | `claude-sonnet-5-5` | Çeviri için kullanılan model adı |
| `SIXG_MODE` | Opsiyonel | `local` | `local` (yerleşik simülatör) veya `remote` |
| `SIXG_API_URL` | `remote` modda | `http://localhost:3001` | 6G transmit uç noktası |
| `SIXG_WS_URL` | `remote` modda | `ws://localhost:3001/ws/6g/stream` | 6G telemetri ve mesaj WebSocket adresi |
| `PORT` | Opsiyonel | `3001` | Backend HTTP/WS portu |

## Test ve Doğrulama

```bash
npm run typecheck
npm test
npm run build
```

GitHub Actions (`.github/workflows/ci.yml`) her `push` ve `pull_request` üzerinde `server` tip kontrolü, API testleri, backend derlemesi ve `client` derlemesini otomatik çalıştırır.

## Proje Yapısı

- `client/`: React, Vite ve JsSIP arayüzü.
- `server/`: Express backend, NCVAV/Claude proxy, yerel 6G simülatörü, WebSocket sunucusu ve `node:test` API testleri.
- `deploy/`: Genel `systemd`, Nginx ve dağıtım şablonları.
- `fastapi_module/`: İsteğe bağlı Python FastAPI sürümü.
- `local_preview/`: Yalnızca Python standart kütüphanesi ile çalışan küçük önizleme sunucusu.

## Güvenlik ve Gizlilik

- API anahtarları yalnızca sunucudaki `.env` dosyasından okunur; `/api/config/webrtc` yanıtında hiçbir gizli anahtar dönülmez.
- Çeviri geçmişi kalıcı bir veritabanına yazılmaz; yalnızca tarayıcı oturum belleğinde tutulur ve istenirse kullanıcı tarafından CSV olarak indirilir.

## Lisans

MIT ([LICENSE](LICENSE))
