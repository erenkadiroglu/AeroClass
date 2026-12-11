# AeroClass

**Akıllı sınıf ve ofis ortam izleme sistemi.** ESP32 tabanlı sensör düğümü hava kalitesini, sıcaklığı, nemi,
gürültüyü, aydınlığı ve pencere/kapı durumunu ölçer; kamera görüntüsünden kişi sayımı yapılır. Android uygulaması
tüm verileri gerçek zamanlı gösterir ve ortamın ne zaman havalandırılması, ne zaman sessizleşmesi gerektiğini
kullanıcıya söyler.

[![CI](https://github.com/erenkadiroglu/AeroClass/actions/workflows/ci.yml/badge.svg)](https://github.com/erenkadiroglu/AeroClass/actions/workflows/ci.yml)
[![Android APK](https://github.com/erenkadiroglu/AeroClass/actions/workflows/android.yml/badge.svg)](https://github.com/erenkadiroglu/AeroClass/actions/workflows/android.yml)
[![Lisans: MIT](https://img.shields.io/badge/lisans-MIT-blue.svg)](LICENSE)

<table>
  <tr>
    <td><img src="docs/gorseller/panel-koyu.png" width="200" alt="Panel: canlı sınıf krokisi ve ortam skoru"></td>
    <td><img src="docs/gorseller/oneriler.png" width="200" alt="Öneriler ve ölçümler"></td>
    <td><img src="docs/gorseller/akis.png" width="200" alt="Veri akışı ve MQTT mesaj günlüğü"></td>
    <td><img src="docs/gorseller/grafikler.png" width="200" alt="Grafikler"></td>
  </tr>
  <tr>
    <td align="center">Panel</td>
    <td align="center">Öneriler</td>
    <td align="center">Veri akışı</td>
    <td align="center">Grafikler</td>
  </tr>
</table>

## Özellikler

- **Canlı sınıf krokisi** — oturan kişiler, pencere ve kapının açık/kapalı durumu, fanın dönüş hızı ve sensör
  düğümü tek bakışta.
- **Ortam skoru ve öneriler** — "Sınıf havasız, hemen havalandırın", "Sınıf şu anda çok gürültülü",
  "Sınıf boş, ışıklar açık olabilir" gibi duruma özel geri bildirimler. Kurallar ASHRAE, WHO ve EN 12464-1
  önerilerine dayanır; eşikler uygulamadan değiştirilebilir.
- **Telefon bildirimleri** — ciddi durumlar birkaç saniye sürerse bildirim gelir; aynı uyarı 10 dakikada bir
  tekrarlanır, anlık sıçramalar alarm üretmez.
- **Veri akışı ekranı** — sensörden uygulamaya giden her MQTT mesajı şemada canlı olarak akar; ham mesajlar,
  mesaj hızı ve şemaya uymayan paketler görülebilir.
- **Grafikler** — 5 dakika, 30 dakika ve 24 saatlik görünüm, eşik çizgileri, dokunarak değer okuma.
- **Havalandırma kontrolü** — fan otomatik (CO₂'ye göre) veya elle kontrol edilir; komut MQTT ile ESP32'ye gider.
- **Kişi sayımı** — Tapo C200 kameranın görüntüsü bilgisayarda YOLO ile işlenir. Kamera koparsa uygulama kişi sayısını
  "bilinmiyor" gösterir, eski sayıyı göstermez. Görüntü kaydedilmez, yalnızca
  sayı iletilir.
- **Simülasyon modu** — donanım olmadan tüm uygulama çalışır; sunum için hazır senaryolar (havasız sınıf,
  teneffüs, boş sınıf…) içerir.
- Koyu ve açık tema, ekran okuyucu etiketleri, hareket azaltma desteği.

## Mimari

```mermaid
flowchart LR
  S[Sensörler<br/>DHT11 · DS18B20 · INMP441<br/>BH1750 · MQ-135 · MC-38] --> E[ESP32]
  E -->|PWM| F[Fan]
  C[Tapo C200] -->|RTSP| V[Kişi sayımı<br/>YOLO11n]
  E -- MQTT --> B[(Broker)]
  V -- MQTT --> B
  B -- MQTT / WebSocket --> A[AeroClass<br/>Android]
  B -- MQTT / WebSocket --> W[AeroClass<br/>Web paneli]
  A -- fan komutu --> B
  W -- fan komutu --> B
```

Bileşenler yalnızca [MQTT veri sözleşmesi](docs/MQTT_SOZLESMESI.md) üzerinden haberleşir. Ayrıntılar:
[docs/MIMARI.md](docs/MIMARI.md).

## Depo yapısı

| Klasör | İçerik |
| --- | --- |
| [`mobile/`](mobile) | Mobil uygulama — React Native, Expo, TypeScript |
| [`web/`](web) | Web paneli (öğretmen bilgisayarı, projeksiyon) — React, Vite; `app/src` katmanlarını paylaşır |
| [`firmware/esp32-sensor-node/`](firmware/esp32-sensor-node) | ESP32 firmware — PlatformIO, Arduino |
| [`vision/`](vision) | Kişi sayım servisi — Python, YOLO, OpenCV |
| [`infra/mosquitto/`](infra/mosquitto) | Yerel MQTT broker (Docker) |
| [`docs/`](docs) | Plan, mimari, donanım, kurulum, sunum ve test dokümanları |

## Hızlı başlangıç

### APK

En güncel APK [Sürümler](https://github.com/erenkadiroglu/AeroClass/releases) sayfasındadır. Telefona kurup
açtığınızda uygulama simülasyon modunda çalışır; donanım gerekmez.

### Geliştirme

```bash
cd mobile
npm install
npx expo start          # Expo Go ile telefonda açın
npm run typecheck
npm test
```

### Web paneli

```bash
cd web
npm install
npm run dev             # http://localhost:5173
```

Mobil uygulamanın masaüstü karşılığı ve projeksiyon için sınıf ekranı; ayrıntılar: [web/README.md](web/README.md).

### Donanımsız canlı mod denemesi

```bash
docker compose -f infra/mosquitto/docker-compose.yml up -d
cd mobile && npm run simulate -- --url mqtt://localhost:1883
```

Uygulamada **Ayarlar → MQTT broker** adresini `ws://<bilgisayar-IP>:9001` yapıp **Kaydet ve bağlan**'a dokunun.

### Donanımla çalıştırma

Adım adım rehber: [docs/KURULUM.md](docs/KURULUM.md) · Bağlantı şeması: [docs/DONANIM.md](docs/DONANIM.md)

## APK üretimi

`mobile/` klasöründe bir değişiklik `main`'e gönderildiğinde GitHub Actions APK'yı derler. APK, ilgili çalışmanın
özet sayfasındaki **Artifacts** bölümünden indirilir ve 90 gün saklanır. Actions sekmesinde
**Android APK → Run workflow** ile elle de başlatılabilir.

Sürüm yayınlamak için **Releases → Draft a new release** ile `v1.0.0` gibi bir etiket oluşturulur ve indirilen APK
sürüme eklenir. Sürüm numarası `mobile/app.json` içindeki `version` alanıdır.

Alternatif: Expo hesabıyla `npx eas-cli build -p android --profile preview`.

## Dokümanlar

| Doküman | İçerik |
| --- | --- |
| [PLAN.md](docs/PLAN.md) | Hızlandırılmış proje planı, aşamalar ve riskler |
| [MIMARI.md](docs/MIMARI.md) | Mimari ve teknik kararlar |
| [MQTT_SOZLESMESI.md](docs/MQTT_SOZLESMESI.md) | Başlıklar ve mesaj biçimleri |
| [DONANIM.md](docs/DONANIM.md) | Malzeme listesi, pin haritası, güç, kalibrasyon |
| [KURULUM.md](docs/KURULUM.md) | Devreye alma adımları ve sorun giderme |
| [TEST_PLANI.md](docs/TEST_PLANI.md) | Uygulama, donanım ve kabul testleri |
| [SUNUM.md](docs/SUNUM.md) | Demo senaryosu ve muhtemel sorular |

## Teknolojiler

React Native 0.88 · Expo SDK 58 · TypeScript · Expo Router · zustand · zod · mqtt.js · react-native-svg ·
ESP32 (Arduino, PlatformIO) · Python · Ultralytics YOLO11 · OpenCV · Eclipse Mosquitto · GitHub Actions

## Lisans

[MIT](LICENSE) © 2026 Eren KADİROĞLU
