# Mimari ve teknik kararlar

## Genel bakış

```mermaid
flowchart TB
  subgraph Cihazlar
    ESP[ESP32 sensör düğümü<br/>C++ / Arduino / PlatformIO]
    VIS[Kişi sayım servisi<br/>Python / YOLO / OpenCV]
  end
  BRK[(MQTT broker<br/>EMQX Cloud)]
  subgraph Ortak[Ortak katmanlar — mobile/src]
    DS[Veri kaynağı<br/>MQTT veya Simülasyon]
    PIPE[Veri hattı<br/>services/pipeline.ts]
    PARSE[Sözleşme doğrulama<br/>zod]
    STORE[Durum deposu<br/>zustand]
    EVAL[Değerlendirme motoru<br/>skor, öneriler, uyarılar]
  end
  MOB[Mobil uygulama<br/>React Native / Expo]
  WEB[Web paneli<br/>React / Vite]
  ESP -- telemetri, durum, saglik --> BRK
  VIS -- occupancy, status --> BRK
  BRK <--> DS
  DS --> PIPE --> PARSE --> STORE
  STORE --> EVAL --> STORE
  STORE --> MOB
  STORE --> WEB
  MOB -- cmd/vision --> DS
  WEB -- cmd/vision --> DS
  VIS -. canlı görüntü, yalnızca yerel ağ .-> MOB
  VIS -. canlı görüntü, yalnızca yerel ağ .-> WEB
```

## Katmanlar (mobile/src)

| Klasör | Sorumluluk | Bağımlılık |
| --- | --- | --- |
| `domain/` | Veri tipleri, MQTT sözleşmesi (zod şemaları), eşikler, değerlendirme kuralları | Yok (saf TypeScript) |
| `services/simulation/` | Fiziksel olarak tutarlı sınıf simülatörü | Yok — Node.js'te de çalışır |
| `services/datasource/` | `DataSource` arayüzü; `MqttDataSource` ve `SimulationDataSource` | mqtt.js |
| `services/pipeline.ts` | Platformdan bağımsız veri hattı: mesajları ayrıştırır, depoyu günceller, düğüm zaman aşımını izler, uyarı ve bildirim üretir | domain, store |
| `services/runtime.ts` | Hattın mobil bağlantısı: AsyncStorage, Expo bildirimleri (web panelinde `web/src/services/runtime.ts`: localStorage, tarayıcı bildirimi) | pipeline |
| `store/` | Canlı durum (`live`) ve kalıcı ayarlar (`settings`, AsyncStorage) | zustand |
| `components/`, `app/` | Arayüz; Expo Router ile dosya tabanlı yönlendirme | React Native |

`domain/` ve simülasyon motoru React Native'e bağımlı olmadığından birim testleri Node.js'te çalışır ve aynı
motor `scripts/simulator.ts` ile gerçek bir MQTT broker'ına da yayın yapar.

Web paneli bu katmanları kopyalamaz, doğrudan `../mobile/src` içinden derler (Vite takma adı `@/`). Böylece bir
kural ya da sözleşme değişikliği iki istemciye birlikte gelir; mobil ile web arasında "biri güncel, öteki eski"
durumu oluşmaz. Ekranlar ise her platformda ayrıdır (React Native bileşenleri / HTML ve CSS).

## Kararlar

### React Native + Expo + TypeScript

- Tek kod tabanından Android APK (ve gerekirse iOS) çıkar; sunum için mağazaya yüklemek gerekmez.
- Expo SDK, yerel modülleri (bildirim, titreşim, yazı tipleri) hazır sunar; `expo prebuild` ile yine tam
  Android projesine dönülebilir, yani ileride bir kısıtlama yoktur.
- TypeScript sıkı mod: sözleşmedeki alan adlarındaki bir yazım hatası derleme anında yakalanır.

Alternatifler: Flutter (Dart; ekip TypeScript bildiği için öğrenme maliyeti), yerel Kotlin (yalnızca Android),
yalnızca web (bildirim ve telefonda çalışma deneyimi zayıf). Web paneli bu yüzden telefonun yerine değil,
öğretmen bilgisayarı ve projeksiyon için ikinci bir istemci olarak eklendi.

### MQTT (yayınla/abone ol)

- IoT için standart protokol; ESP32 için olgun kütüphaneler (PubSubClient) mevcut.
- Cihazlar ve uygulama birbirini tanımaz; yalnızca başlıkları bilir. Kamera servisi, ESP32 veya uygulama
  birbirinden bağımsız yeniden başlatılabilir.
- **Retained + LWT** ile cihazın çevrimdışı olduğu, uygulama sonradan açılsa bile bilinir.
- Telefon ve tarayıcı tarafında MQTT over WebSocket kullanılır; ek bir sunucu (backend) gerekmez.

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

Sayım, mobil uygulamanın ya da web panelinin **Kişi sayımı** ekranından duraklatılabilir (`cmd/vision`, retained).
Duraklatma bir arıza sayılmaz: uyarı üretilmez, kişi sayısı "Sayım duraklatıldı" olarak gösterilir.

Canlı görüntü broker'dan geçmez: servis yerel ağda erişim anahtarlı küçük bir HTTP sunucusu açar, broker'a yalnızca
adres ve anahtarı yazar. Telefon ya da tarayıcı aynı ağdaysa görüntüyü doğrudan bilgisayardan alır. Web paneli
https ile yayımlanırsa tarayıcı http görüntüyü (karışık içerik) engeller; panel bu durumu algılar ve görüntüyü yeni
sekmede açmayı önerir.

### Kamera analizi (Makine Öğrenmesi projesi)

Sınıftaki insanların durumu ayrı bir programdır (`aeroclass-ml` deposu, `canli/calistir.py --aeroclass`). Aynı
kamerada kişileri bulur, yüzleri okur; altı yüz ifadesini, yorgunluğu ve dikkat durumunu (odaklanmış, dikkati dağınık,
uykulu) tahmin eder. Kişi sayım servisinin broker ayarlarını kullanır ve iki saniyede bir yalnızca sınıfın özetini
yazar (`analysis`); kişi bazlı sonuç gönderilmez. Uygulama bunu **Kamera analizi** ekranında gösterir
(`domain/classAnalysis.ts`); ortam skoru bundan etkilenmez, ara önerisi odak oranını kullanır (aşağıda). Canlı görüntüsü kişi sayımındaki gibi yalnızca
yerel ağdan, anahtarla gelir (port 8091).

Aynı program sensör ölçümlerinden **sınıf durumunu** da söyler (`roomstate`, `domain/roomState.ts`): klima açık mı,
sıcaklık sensörü sağlam mı, sınıfın genel durumu ne. Kart **Analiz** ekranındadır; servis hiç bağlanmadıysa görünmez.
Sınıfta sensör sonucu yokken panelde açık olan ortam senaryosu da bu başlıktan gelir ve "Senaryo" etiketiyle gösterilir.

### Model önerisi (mobil, `src/focusflow/`)

Her değerlendirmede model çalışır; hava, pencere ve ara kurallarının yerine tek öneri koyar. Diğer kurallar (ses, ışık,
kapasite, cihaz) olduğu gibi kalır. Model hata verirse uygulama kurallarla devam eder. Girdileri: ölçümlerin son
30 dakikası, kamera analizinden odak oranı (`eren.ts`), klima ve sensör sonucu (`huseyin.ts`, canlı modda `roomstate`).

| | Canlı mod | Simülasyon |
|---|---|---|
| CO₂ tahmini | LSTM, 14 gerçek derslik | Aynı LSTM, simülasyon verisiyle uyarlandı; havalandırma hesabıyla ortalanır |
| Sıcaklık tahmini | Random Forest, 14 gerçek derslik | Random Forest, simülasyon verisi |
| Klima, genel durum | Bilgisayardaki program (gerçek veri) | Uygulamada, simülasyon verisi |
| Odak | Kamera programı | Kamera programı; bağlı değilse ölçülmez |

Simülasyonda `cameraLink.ts` broker'a yalnızca kamera analizini dinlemek için bağlanır.

Medyan filtresi tek karelik yanlış tespitleri ve öğrencilerin birbirini kısa süre kapatmasını bastırır.
İsteğe bağlı ilgi bölgesi (ROI), kapıdan görünen koridordaki kişileri sayım dışında bırakır.

### Sensör kapsamı

Üç düğüm (yazılım FW 0.6, sözleşme v3): **Sol** — ışık (BH1750), ısı (DS18B20, sınıf içi termometre), iki pencere (MC-38 ×2), ses
(INMP441), hava kalitesi (MQ-135); **Orta** — sıcaklık ve nem (DHT11), menfez (DS18B20, tavan kliması kanalı);
**Sağ** — ışık, sıcaklık ve nem, ses, hava kalitesi. Uygulama ve panel düğümleri birleştirir (ortalama ya da en kötü
değer; bkz. [MQTT_SOZLESMESI.md](MQTT_SOZLESMESI.md)). Menfez − ısı farkından klimanın durumu çıkarılır; öneriler
pencerelere ve klimaya göre verilir. Kapı sensörü yok, fan şimdilik yok. Düğüm yazılımının kendi şeması
(`aeroforge/aeroclass/d101/<düğüm>/telemetri`) `domain/firmware.ts` içinde uygulamanın veri modeline çevrilir;
yazılımın sensör sağlık tablosu ve arıza listesi düğüm listesinde ve önerilerde gösterilir.

### Görsel dil

"Kara tahta ve tebeşir": varsayılan aydınlık temada açık gri-yeşil zemin üzerinde beyaz kartlar ve arduvaz rengi
çizgiler; koyu tema sınıf tahtasının arduvaz yeşili, metinler tebeşir beyazı. Panelin ana öğesi sınıfın canlı
krokisidir; oturan kişiler, pencere durumu ve hava kalitesine göre renklenen zemin anlık olarak çizilir. Durumlar
hiçbir zaman yalnızca renkle anlatılmaz (simge + metin), renk paleti renk körlüğü simülasyonuyla doğrulanmıştır.
Hareket azaltma (reduce motion) ayarı açık cihazlarda animasyonlar durur.

## Teknoloji listesi

| Bileşen | Teknoloji |
| --- | --- |
| Mobil uygulama | React Native 0.88, Expo SDK 58, TypeScript 6, Expo Router |
| Web paneli | React 19, Vite 8, TypeScript 6, @mdi/js simgeleri |
| Durum yönetimi | zustand 5 (+ AsyncStorage / localStorage kalıcılığı) |
| Doğrulama | zod 4 |
| MQTT istemcisi | mqtt.js 5 (WebSocket) |
| Grafikler | react-native-svg / SVG ile özel çizim (ek grafik kütüphanesi yok) |
| Düğüm yazılımı | ESP32 Arduino çekirdeği (Arduino IDE), PubSubClient, ArduinoJson 7 |
| Kişi sayımı | Python, Ultralytics YOLO11n, OpenCV, paho-mqtt 2 |
| Kamera analizi | Python, YOLO26x, MediaPipe, ONNX Runtime (CNN, transfer öğrenme), scikit-learn, paho-mqtt 2 (ayrı depo) |
| Broker | EMQX Cloud Serverless (TLS, kimlik doğrulama) |
| CI/CD | GitHub Actions: tip denetimi, testler, web derleme, firmware derleme, APK üretimi |
