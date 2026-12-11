# Mimari ve teknik kararlar

## Genel bakış

```mermaid
flowchart TB
  subgraph Cihazlar
    ESP[ESP32 sensör düğümü<br/>C++ / Arduino / PlatformIO]
    VIS[Kişi sayım servisi<br/>Python / YOLO / OpenCV]
  end
  BRK[(MQTT broker<br/>EMQX Cloud veya Mosquitto)]
  subgraph Uygulama[AeroClass — React Native]
    DS[Veri kaynağı<br/>MQTT veya Simülasyon]
    PARSE[Sözleşme doğrulama<br/>zod]
    STORE[Durum deposu<br/>zustand]
    EVAL[Değerlendirme motoru<br/>skor, öneriler, uyarılar]
    UI[Ekranlar<br/>Panel, Grafikler, Akış, Uyarılar, Ayarlar]
  end
  ESP -- telemetry, status --> BRK
  VIS -- occupancy, status --> BRK
  BRK <--> DS
  DS --> PARSE --> STORE --> UI
  STORE --> EVAL --> STORE
  UI -- fan komutu --> DS
```

## Katmanlar (mobile/src)

| Klasör | Sorumluluk | Bağımlılık |
| --- | --- | --- |
| `domain/` | Veri tipleri, MQTT sözleşmesi (zod şemaları), eşikler, değerlendirme kuralları | Yok (saf TypeScript) |
| `services/simulation/` | Fiziksel olarak tutarlı sınıf simülatörü | Yok — Node.js'te de çalışır |
| `services/datasource/` | `DataSource` arayüzü; `MqttDataSource` ve `SimulationDataSource` | mqtt.js |
| `services/runtime.ts` | Mesajları ayrıştırır, depoyu günceller, uyarı ve bildirim üretir | domain, store |
| `store/` | Canlı durum (`live`) ve kalıcı ayarlar (`settings`, AsyncStorage) | zustand |
| `components/`, `app/` | Arayüz; Expo Router ile dosya tabanlı yönlendirme | React Native |

`domain/` ve simülasyon motoru React Native'e bağımlı olmadığından birim testleri Node.js'te çalışır ve aynı
motor `scripts/simulator.ts` ile gerçek bir MQTT broker'ına da yayın yapar.

## Kararlar

### React Native + Expo + TypeScript

- Tek kod tabanından Android APK (ve gerekirse iOS) çıkar; sunum için mağazaya yüklemek gerekmez.
- Expo SDK, yerel modülleri (bildirim, titreşim, yazı tipleri) hazır sunar; `expo prebuild` ile yine tam
  Android projesine dönülebilir, yani ileride bir kısıtlama yoktur.
- TypeScript sıkı mod: sözleşmedeki alan adlarındaki bir yazım hatası derleme anında yakalanır.

Alternatifler: Flutter (Dart; ekip TypeScript bildiği için öğrenme maliyeti), yerel Kotlin (yalnızca Android),
web paneli (bildirim ve telefonda çalışma deneyimi zayıf).

### MQTT (yayınla/abone ol)

- IoT için standart protokol; ESP32 için olgun kütüphaneler (PubSubClient) mevcut.
- Cihazlar ve uygulama birbirini tanımaz; yalnızca başlıkları bilir. Kamera servisi, ESP32 veya uygulama
  birbirinden bağımsız yeniden başlatılabilir.
- **Retained + LWT** ile cihazın çevrimdışı olduğu, uygulama sonradan açılsa bile bilinir.
- Telefon tarafında MQTT over WebSocket kullanılır; ek bir sunucu (backend) gerekmez.

HTTP/REST yerine MQTT: sürekli akan, küçük ve sık mesajlar için yoklama (polling) gerektirmez, gecikme düşüktür.

### Simülasyon öncelikli geliştirme

Donanım hazır değilken uygulamanın tamamı, gerçek cihazların göndereceği mesajların **aynısını** üreten bir
simülatörle geliştirildi. Simülasyon mesajları da aynı doğrulama ve değerlendirme hattından geçer; donanım
geldiğinde uygulamada kod değişikliği gerekmez, yalnızca **Ayarlar → Canlı (MQTT)** seçilir.

### zod ile sözleşme doğrulama

Cihazdan gelen her mesaj şemaya göre doğrulanır. Hatalı firmware'in gönderdiği bozuk bir mesaj uygulamayı
çökertmez; **Akış** ekranında "Şemaya uymuyor" olarak işaretlenir. Bu, donanım entegrasyonunda hata ayıklamayı
hızlandırır.

### Değerlendirme motoru

`domain/evaluate.ts` saf bir fonksiyondur: ölçümler + eşikler → skor, durum, öneriler. Kurallar standartlara
dayanır (ASHRAE 62.1/55, WHO, EN 12464-1) ve eşikler Ayarlar'dan değiştirilebilir.

Uyarı yorgunluğunu önlemek için:

- Yalnızca **ciddi** ve **kritik** durumlar bildirim üretir.
- Durumun en az 6 saniye sürmesi gerekir (anlık sıçramalar elenir).
- Aynı uyarı 10 dakikada en fazla bir kez bildirilir.

### Kişi sayımı bilgisayarda

ESP32 görüntü işleyemez; Tapo C200 de kişi sayısı vermez. Kameranın RTSP akışı bilgisayarda YOLO11n ile
işlenir ve yalnızca **sayı** yayımlanır. Görüntü yalnızca bellekte anlık işlenir; kaydedilmez ve hiçbir yere
gönderilmez. Çıktı anonim bir sayıdır. Ancak tanınabilir kişilerin görüntüsünü anlık işlemek de KVKK kapsamında
kişisel veri işlemedir; bu yüzden kurum izni ve sınıfta bilgilendirme notu gerekir
(bkz. [KAMERA_PLANI.md §6](KAMERA_PLANI.md#6-gizlilik-ve-kvkk)).

Servis kamera durumunu ayrıca bildirir (`status/vision` → `camera`). Kamera görüntüsü yokken ya da sayı bayatken
uygulama kişi sayısını **bilinmiyor** kabul eder: eski değeri canlıymış gibi göstermez, sınıfı boş da saymaz
(`domain/occupancy.ts`).

Medyan filtresi tek karelik yanlış tespitleri ve öğrencilerin birbirini kısa süre kapatmasını bastırır.
İsteğe bağlı ilgi bölgesi (ROI), kapıdan görünen koridordaki kişileri sayım dışında bırakır.

### Görsel dil

"Kara tahta ve tebeşir": koyu tema sınıf tahtasının arduvaz yeşili, metinler tebeşir beyazı. Panelin ana öğesi
sınıfın canlı krokisidir; oturan kişiler, pencere/kapı durumu ve fanın dönüş hızı anlık olarak çizilir. Durumlar
hiçbir zaman yalnızca renkle anlatılmaz (simge + metin), renk paleti renk körlüğü simülasyonuyla doğrulanmıştır.
Hareket azaltma (reduce motion) ayarı açık cihazlarda animasyonlar durur.

## Teknoloji listesi

| Bileşen | Teknoloji |
| --- | --- |
| Mobil uygulama | React Native 0.88, Expo SDK 58, TypeScript 6, Expo Router |
| Durum yönetimi | zustand 5 (+ AsyncStorage kalıcılığı) |
| Doğrulama | zod 4 |
| MQTT istemcisi | mqtt.js 5 (WebSocket) |
| Grafikler | react-native-svg ile özel çizim (ek grafik kütüphanesi yok) |
| Firmware | ESP32 Arduino çekirdeği, PlatformIO, PubSubClient, ArduinoJson 7 |
| Kişi sayımı | Python, Ultralytics YOLO11n, OpenCV, paho-mqtt 2 |
| Broker | EMQX Cloud Serverless (TLS, kimlik doğrulama) / Eclipse Mosquitto 2 (yerel) |
| CI/CD | GitHub Actions: tip denetimi, testler, firmware derleme, APK üretimi |
