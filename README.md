# AeroClass

**Akıllı sınıf ortam izleme sistemi.** Sınıfa yayılmış üç ESP32 sensör düğümü (Sol, Orta, Sağ) ışığı, sesi,
sıcaklığı, nemi, hava kalitesini, iki pencerenin açık/kapalı durumunu, sınıf içi ısıyı ve tavan kliması menfezinin
sıcaklığını ölçer ve EMQX Cloud'a gönderir; kamera görüntüsünden anonim kişi sayımı yapılır. Android uygulaması ve web
paneli tüm verileri gerçek zamanlı gösterir ve ortamın ne zaman havalandırılması, ne zaman sessizleşmesi gerektiğini
kullanıcıya söyler.

Proje iki istemciden oluşur: **[Mobil](mobile)** (Android uygulaması) ve **[Web](web)** (öğretmen bilgisayarı ve
projeksiyon için panel). İkisi aynı veri sözleşmesini, aynı değerlendirme kurallarını ve aynı veri hattını
(`mobile/src`) paylaşır; bir sınıfı ikisinden de aynı anda izlemek mümkündür.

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

- **Canlı sınıf krokisi** — oturan kişiler, pencerenin açık/kapalı durumu, hava kalitesine göre renklenen zemin,
  kamera ve sensör düğümü tek bakışta. Yana kaydırınca (webde "Kamera" sekmesi) canlı görüntüye geçilir.
- **Ortam skoru ve öneriler** — "Sınıf havasız, hemen havalandırın", "Sınıf şu anda çok gürültülü",
  "Sınıf boş, ışıklar açık olabilir" gibi duruma özel geri bildirimler. Kurallar ASHRAE, WHO ve EN 12464-1
  önerilerine dayanır; eşikler uygulamadan değiştirilebilir.
- **Telefon bildirimleri** — ciddi durumlar birkaç saniye sürerse bildirim gelir; aynı uyarı 10 dakikada bir
  tekrarlanır, anlık sıçramalar alarm üretmez.
- **Veri akışı ekranı** — sensörden uygulamaya giden her MQTT mesajı şemada canlı olarak akar; ham mesajlar,
  mesaj hızı ve şemaya uymayan paketler görülebilir.
- **Grafikler** — 5 dakika, 30 dakika ve 24 saatlik görünüm, eşik çizgileri, dokunarak değer okuma.
- **Analiz** — ölçümlerden hesaplanan çıkarımlar: CO₂'nin eşiğe ne zaman ulaşacağı, sıcaklığın hedefe varış
  süresi, kalabalığa göre CO₂ tahmini, havalandırma etkinliği ve hava değişim hızı (ACH), kişi başı CO₂, enerji
  israfı (boş sınıfta klima/ışık), klima verimliliği, gün ışığı önerisi, anomali tespiti, Sol↔Sağ düğüm
  karşılaştırması, düğüm güvenilirliği, skorun kırılımı ve önerilerin sonucu (uygulandı mı, işe yaradı mı).
- **Veritabanı ve raporlar** — sınıf bilgisayarındaki kayıt servisi tüm ölçümleri dakikalık olarak SQLite'a yazar;
  günlük karne (A–F not), ders başı/sonu tespiti ve ders raporu, eşik ihlali günlüğü, son 7 gün ve doluluk
  çizelgesi üretir. Raporlar uygulamada **Analiz › Raporlar**'da görünür; mesajla paylaşılabilir, webden metin
  olarak indirilebilir ya da yazdırılabilir (PDF). Veritabanı ayrıca CSV olarak dışa aktarılabilir.
- **Pencereye göre öneriler** — havasız sınıfta pencere açıksa "açık tutun", havalandırma bitip sınıf soğumaya
  başlayınca "pencereyi kapatın", boş sınıfta pencere açık kalmışsa hatırlatma.
- **Kişi sayımı** — Tapo C200 kameranın görüntüsü bilgisayarda YOLO ile işlenir; sayı anında güncellenir. Kamera
  koparsa kişi sayısı "bilinmiyor" gösterilir, eski sayı gösterilmez. Sayım uygulamadan ya da web panelinden
  duraklatılabilir (sınav, görüşme).
- **Kamera analizi** — Makine Öğrenmesi projesinin canlı programı aynı kamerayla sınıfın durumunu (odaklanmış,
  dikkati dağınık, uykulu), altı yüz ifadesini ve yorgunluğu tahmin eder; uygulamada sınıfın özeti ve her kişinin
  durumunun çizildiği canlı görüntü gösterilir. Program ayrı depodadır (`aeroclass-ml`).
- **Makine öğrenmesiyle sınıf durumu** — aynı program sensörlerin son 70 dakikasından klimanın açık olup olmadığını,
  sıcaklık sensörünün sağlamlığını ve sınıfın genel durumunu tahmin eder (Analiz ekranı). Sunumda ortam, bilgisayardaki panelde seçilen senaryodan gelebilir;
  o zaman "Senaryo" etiketiyle gösterilir.
- **Makine öğrenmesiyle öneri** — CO₂ ve sıcaklığın 20 dakika sonrasını tahmin eder; bunu kameradan ölçülen odakla
  birleştirip pencerenin ne zaman ve kaç dakika açılacağını, aranın ne zaman verileceğini önerir (mobil).
- **Gizlilik** — görüntü buluta hiç gitmez ve kaydedilmez; internete yalnızca anonim sayı çıkar. Canlı görüntü
  yalnızca okulun yerel ağında, erişim anahtarıyla ve kullanıcı açtığında gösterilir.
- **Simülasyon modu** — donanım olmadan tüm uygulama çalışır; sunum için hazır senaryolar (havasız sınıf,
  teneffüs, boş sınıf…) içerir.
- Aydınlık (varsayılan) ve koyu tema, ekran okuyucu etiketleri, hareket azaltma desteği.

## Mimari

```mermaid
flowchart LR
  S[Sensörler<br/>BH1750 ışık · INMP441 ses<br/>DHT11 sıcaklık/nem · MQ-135 hava<br/>MC-38 pencere · DS18B20 ısı/menfez] --> E[ESP32]
  C[Tapo C200] -->|RTSP, yerel ağ| V[Kişi sayımı<br/>YOLO11]
  E -- MQTT --> B[(Broker<br/>EMQX Cloud)]
  V -- yalnızca sayı --> B
  C -->|RTSP, yerel ağ| M[Kamera analizi<br/>durum · ifade · yorgunluk]
  M -- yalnızca sınıfın özeti --> B
  B -- ölçümler --> R[Kayıt servisi<br/>SQLite]
  R -- raporlar --> B
  B -- MQTT / WebSocket --> A[Mobil<br/>Android]
  B -- MQTT / WebSocket --> W[Web<br/>paneli]
  A -- sayımı duraklat --> B
  W -- sayımı duraklat --> B
  V -. canlı görüntü, yalnızca yerel ağ .-> A
  V -. canlı görüntü, yalnızca yerel ağ .-> W
```

Bileşenler yalnızca [MQTT veri sözleşmesi](docs/MQTT_SOZLESMESI.md) üzerinden haberleşir. Ayrıntılar:
[docs/MIMARI.md](docs/MIMARI.md).

## Depo yapısı

| Klasör | İçerik |
| --- | --- |
| [`mobile/`](mobile) | Mobil uygulama — React Native, Expo, TypeScript |
| [`web/`](web) | Web paneli (öğretmen bilgisayarı, projeksiyon) — React, Vite; `mobile/src` katmanlarını paylaşır |
| [`firmware/esp32-sensor-node/`](firmware/esp32-sensor-node) | İlk tek düğümlü ESP32 tasarımı (artık kullanılmıyor; bkz. not) |
| [`vision/`](vision) | Kişi sayım ve kayıt servisi — Python, YOLO, OpenCV, SQLite |
| [`infra/mosquitto/`](infra/mosquitto) | Yerel MQTT broker (Docker; yalnızca geliştirme denemeleri için) |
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

Simülatör üç düğümü (FW 0.6 şemasıyla) ve kamerayı taklit ederek EMQX Cloud'a gerçek mesajlar yayımlar.
Gerçek düğümlerle karışmaması için ayrı bir kök kullanın:

```bash
cd mobile && npm run simulate -- --url mqtts://<adres>.emqxsl.com:8883 --username <kullanıcı> --password <şifre> --root aeroforge/aeroclass/deneme
```

Uygulamada **Ayarlar › EMQX Cloud bağlantısı** bölümüne adresi ve hesabı yazın, **Sensör konu kökü**nü
`aeroforge/aeroclass/deneme` yapıp **Kaydet ve bağlan**'a dokunun.

### Donanımla çalıştırma

Adım adım rehber: [docs/KURULUM.md](docs/KURULUM.md) · Bağlantı şeması: [docs/DONANIM.md](docs/DONANIM.md)

> **Not:** Üç düğüm arkadaşımızın yazılımını (FW 0.6, Arduino IDE) çalıştırır. Yazılım paketinde gerçek Wi-Fi ve EMQX
> şifreleri olduğu için depoya eklenmez; uygulama onun MQTT şemasını okur ([MQTT_SOZLESMESI.md](docs/MQTT_SOZLESMESI.md)).
> Depodaki `firmware/esp32-sensor-node` ilk tek düğümlü tasarımdır; uygulama artık onun mesajlarını okumaz.

## APK üretimi

`mobile/` klasöründe bir değişiklik `main`'e gönderildiğinde GitHub Actions APK'yı derler. APK, ilgili çalışmanın
özet sayfasındaki **Artifacts** bölümünden indirilir ve 90 gün saklanır. Actions sekmesinde
**Android APK → Run workflow** ile elle de başlatılabilir.

Sürüm yayınlamak için **Releases → Draft a new release** ile `v1.6.0` gibi bir etiket oluşturulup yayımlanır; APK
derlenip sürüme kendiliğinden eklenir (~15 dk). Var olan bir sürüme eklemek için **Actions → Android APK → Run
workflow** ve "Sürüm etiketi" alanı kullanılır. Sürüm numarası `mobile/app.json` içindeki `version` alanıdır.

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

React Native 0.88 · Expo SDK 58 · React 19 · Vite · TypeScript · Expo Router · zustand · zod · mqtt.js · react-native-svg ·
ESP32 (Arduino) · Python · Ultralytics YOLO11 · OpenCV · EMQX Cloud · Eclipse Mosquitto · GitHub Actions

## Lisans

[MIT](LICENSE) © 2026 Eren KADİROĞLU
