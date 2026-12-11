# Yol haritası: üç sensör düğümü, EMQX Cloud ve 1.4.0

Bu belge, arkadaşımızın montaj rehberindeki **üç ESP32 düğümünü** (Sol, Orta, Sağ) mobil uygulama ve web paneline
bağlamak için yapılacak işleri, alınan kararları ve kabul ölçütlerini toplar. Hedef sürüm: **1.4.0** (mobil ve web).

## 1. Alınan kararlar

| # | Konu | Karar |
| --- | --- | --- |
| 1 | Fan | Şimdilik **yok**. Uygun bir fan bulunursa sözleşmeye geri eklenir (bkz. §8). Orta düğümde fan kodu çalışmamalı. |
| 2 | Broker | Her şey **EMQX Cloud Serverless** üzerinden. Yerel Mosquitto yalnızca yedek/geliştirme seçeneği. |
| 3 | Düğüm sayısı | **3 ESP32** (Sol, Orta, Sağ), aynı sınıfta. Uygulama tek ESP32 varsaymaz. |
| 4 | Pencere | **2 pencere kontağı** (MC-38 ×2): Pencere 1 ve Pencere 2 ayrı ayrı gösterilir. |
| 5 | Isı | DS18B20 dijital termometre, **sınıfın içindeki** sıcaklığı ölçer (±0,5 °C). |
| 6 | Menfez | DS18B20, **tavan klimasının hava kanalına** yerleştirilir; klimanın ısıttığını/soğuttuğunu gösterir. |
| 7 | Kimlik | Her düğümün EMQX'te ayrı kullanıcısı ve şifresi var: `aeroclass-sol`, `aeroclass-orta`, `aeroclass-sag`. |
| 8 | Ağ | Okul Wi-Fi'ı uygun değilse (eduroam, giriş sayfası, 8883 kapalı) ekibin hotspot'u kullanılır. |
| 9 | Çalıştırma | Kişi sayım servisi ve web paneli sınıftaki bilgisayarda çalışır; mobil ve web verileri EMQX Cloud'dan okur. |

## 2. Mimari

```mermaid
flowchart LR
  subgraph Sınıf
    SOL[ESP32 Sol<br/>BH1750 · DS18B20 Isı<br/>MC-38 ×2 · INMP441 · MQ-135]
    ORTA[ESP32 Orta<br/>DHT11 · DS18B20 Menfez]
    SAG[ESP32 Sağ<br/>BH1750 · DHT11<br/>INMP441 · MQ-135]
    CAM[Tapo C200] -- RTSP --> PC[Sınıftaki bilgisayar<br/>YOLO kişi sayımı]
  end
  SOL & ORTA & SAG -- "MQTT + TLS 8883" --> EMQX[(EMQX Cloud)]
  PC -- "MQTT + TLS 8883<br/>yalnızca sayı" --> EMQX
  EMQX -- "WSS 8084" --> MOB[Mobil uygulama]
  EMQX -- "WSS 8084" --> WEB[Web paneli]
  PC -. "canlı görüntü<br/>yalnızca yerel ağ" .-> MOB & WEB
```

Uygulama her düğümün verisini ayrı tutar ve **sınıf değerini** şu kurallarla hesaplar (son 30 sn'de veri göndermeyen
düğüm hesaba katılmaz, diğerleriyle devam edilir):

| Ölçüm | Kaynak düğümler | Sınıf değeri |
| --- | --- | --- |
| Sıcaklık, nem (DHT11) | Orta, Sağ | Ortalama |
| Isı (DS18B20) | Sol | Ortalama (tek sensör) |
| Menfez (DS18B20) | Orta | Ortalama (tek sensör) |
| Işık (BH1750) | Sol, Sağ | Ortalama |
| Ses (INMP441) | Sol, Sağ | **En yüksek** (gürültülü bölge kaçmasın) |
| Hava kalitesi (MQ-135) | Sol, Sağ | **En kötü** (ısınan sensör hariç) |
| Pencere (MC-38 ×2) | Sol | Pencere 1, Pencere 2; biri açıksa "açık" |

Kural yalnızca alan adına bakar; bir sensör başka düğüme taşınırsa uygulamada değişiklik gerekmez.

## 3. Veri sözleşmesi v2 (özet)

Ayrıntı: [MQTT_SOZLESMESI.md](MQTT_SOZLESMESI.md). Kök: `aeroclass/sinif-101/`.

| Başlık | Yayımlayan | QoS | Retain |
| --- | --- | --- | --- |
| `telemetry/sol`, `telemetry/orta`, `telemetry/sag` | İlgili ESP32 | 0 | Hayır |
| `status/sol`, `status/orta`, `status/sag` | İlgili ESP32 (+ LWT) | 1 | **Evet** |
| `occupancy`, `status/vision`, `cmd/vision` | Değişmedi | | |

Her düğüm yalnızca kendi sensörlerini gönderir, 10 sn'de bir (pencere değişince hemen):

```json
// telemetry/sol
{ "v": 2, "node": "sol", "lux": 412, "roomTemp": 22.8, "windows": [false, true], "noise": 48.2, "noisePeak": 61, "co2": 640, "warmup": false, "rssi": -61, "uptime": 3600 }
// telemetry/orta
{ "v": 2, "node": "orta", "temp": 23.0, "hum": 41, "ductTemp": 31.5, "rssi": -58, "uptime": 3600 }
// telemetry/sag
{ "v": 2, "node": "sag", "lux": 388, "temp": 22.6, "hum": 42, "noise": 46.0, "noisePeak": 58, "co2": 610, "warmup": false, "rssi": -64, "uptime": 3600 }
```

Geriye uyum: eski tek başlık `telemetry` ve `status/esp32` çalışmaya devam eder ("ESP32" adlı tek düğüm olarak).
Düğüm adı başlıktan okunur; başlıkta yoksa `node` ya da `device` alanından (`sol-01`, `aeroclass-sag` gibi) çıkarılır.

## 4. İş paketleri

| İP | İş | Çıktı | Kabul ölçütü |
| --- | --- | --- | --- |
| 1 | Sözleşme v2 ve ortak veri katmanı | `domain/nodes.ts`: düğüm adı çözümleme, birleştirme; şema `roomTemp`, `windows` | Birim testleri: ortalama/en yüksek/en kötü, bayat düğüm dışlama, ısınan MQ-135, eski tek başlık |
| 2 | Bağlantı ve düğüm durumu (mobil + web) | `telemetry/+` aboneliği; düğüm başına çevrimiçi durumu, son veri, sinyal, çalışma süresi; "Sağ düğümden veri gelmiyor" uyarısı | Bir düğüm kapanınca yalnızca o düğüm çevrimdışı görünür, ölçümler diğerleriyle sürer |
| 3 | Sınıf krokisi | Kapı/fan yok; Pencere 1–2 açık/kapalı; Sol/Orta/Sağ düğümleri sensörleriyle; kamera ve düğümlerde yeşil/gri durum noktası; menfezde klima durumu | Her nesnenin durumu renk + simge + metinle okunur (renk körlüğüne uygun) |
| 4 | Kamera görüntüsü | Görüntü üstündeki büyük siyah kutu yerine küçük, yarı saydam bilgi etiketi; **tam ekran**: mobilde yatay, web'de tarayıcı tam ekranı | Tam ekrandan çıkınca dikey/normal düzene dönülür; görüntü yine yalnızca yerel ağdan gelir |
| 5 | Grafikler ve analiz | Aralık istatistikleri (en düşük/ortalama/en yüksek, eşik dışı süre, eğilim); düğüm karşılaştırma grafiği; iki ölçümü üst üste çizme (ör. kişi × CO₂, menfez × ısı); web'de CSV dışa aktarma | 5 dk / 30 dk / 24 sa aralıklarının hepsinde çalışır |
| 6 | Simülasyon | Üç düğümlü simülasyon (sınıf klimalı, iki pencere); yeni senaryolar: "Sağ düğüm koptu", "Klima çalışırken pencere açık" | Donanımsız sunumda tüm ekranlar dolu görünür |
| 7 | Klima analizi | Menfez ile ısı farkından klima durumu: ısıtıyor / soğutuyor / kapalı; öneriler (klima açıkken pencere açık, boş sınıfta klima, sınıf sıcakken ısıtma sürüyor) | Değerlendirme testleri |
| 8 | Belgeler ve teslim | MQTT sözleşmesi v2, EMQX yetki tablosu, DONANIM pin tabloları, düğüm entegrasyon notu; testler, PR, APK | `typecheck`, tüm testler ve web derlemesi geçer; APK derlenir |

## 5. ESP32 tarafı için kontrol listesi (arkadaşımız)

1. Kullanıcı adları tam olarak `aeroclass-sol`, `aeroclass-orta`, `aeroclass-sag` (Türkçe karakter yok).
2. Bağlantı: `<Address>:8883`, TLS, konsoldaki CA sertifikası, **kullanıcı adı/şifre** (Access Control → Authentication).
   EMQX'in **API anahtarı** yönetim (REST) içindir; cihaz bağlantısında kullanılmaz.
3. **Client ID her düğümde farklı** olmalı (örn. `aeroclass-sol-<MAC>`). Aynı Client ID ile bağlanan düğümler
   birbirini sürekli düşürür.
4. Başlıklar ve JSON §3'teki gibi. Alan adları büyük/küçük harfe duyarlıdır.
5. `status/<düğüm>`: bağlanınca `{"online":true,"fw":"…"}` retained; LWT olarak `{"online":false}` retained.
6. Gönderim aralığı **10 sn**; pencere kontağı değişince hemen. (2 sn aralık EMQX ücretsiz kotasını aşar.)
7. PubSubClient kullanılıyorsa `setBufferSize(512)` veya üstü; aksi halde uzun JSON sessizce gönderilmez.
8. TLS öncesi NTP ile saat ayarı (`configTime`); `ts` alanı isteğe bağlıdır.
9. Fan kodu kapalı; `cmd/fan` dinlenmez.
10. Şifreler kod dosyasında değil ayrı bir `secrets.h` dosyasında; bu dosya paylaşılmaz, repoya girmez.

Doğrulama: EMQX konsolu → **Monitor → Clients** ekranında üç düğüm bağlı görünmeli; uygulamada **Akış** ekranında
`telemetry/sol` gibi başlıklar "geçerli" olarak işaretlenmeli.

## 6. EMQX yetkilendirme (her şey çalıştıktan sonra)

| Kullanıcı | Yayımlayabilir | Abone olabilir |
| --- | --- | --- |
| `aeroclass-sol` / `-orta` / `-sag` | `aeroclass/sinif-101/telemetry/<kendi>`, `aeroclass/sinif-101/status/<kendi>` | — |
| `vision` | `aeroclass/sinif-101/occupancy`, `aeroclass/sinif-101/status/vision` | `aeroclass/sinif-101/cmd/vision` |
| `app` (mobil ve web) | `aeroclass/sinif-101/cmd/vision` | `aeroclass/sinif-101/#` |

Son kural: tüm kullanıcılar için `#` → **deny**. `esp32` kullanıcısı geçiş bitene kadar (simülatör için) kalabilir.

## 7. Riskler ve önlemler

| Risk | Etki | Önlem |
| --- | --- | --- |
| EMQX ücretsiz kotası (~1 GB/ay, harcama limiti 0) | Kota dolunca bağlantı kesilir | 10 sn aralık; kullanım grafiğini haftalık kontrol |
| Okul Wi-Fi'ı (eduroam, giriş sayfası, 8883 kapalı) | Düğümler bağlanamaz | Hotspot; `Test-NetConnection <Address> -Port 8883` ile önceden deneme |
| MQ-135 tahmini CO₂ verir, iki sensör farklı okur | Sol/Sağ farkı | İlk kullanımda 24–48 sa ısıtma; temiz havada ayrı ayrı kalibrasyon |
| DHT11 MQ-135'in ısısından etkilenir (Sağ düğüm) | Sıcaklık 1–3 °C yüksek | DHT11'i MQ-135'ten en az 10 cm uzağa al; uygulama DHT11–DS18B20 farkını uyarır |
| Menfez sensörü kanalda gevşer | Yanlış klima durumu | Kablo bağıyla sabitle; uygulamada menfez grafiği ile kontrol |

## 8. Sonraki adımlar (kapsam dışı)

- **Fan:** Fan bulunursa Orta düğüme `fan` (yüzde) ve `cmd/fan` geri eklenir; uygulamada kontrol kartı açılır.
- **Kalıcı geçmiş:** 24 saatten uzun analiz için EMQX veri entegrasyonu ya da bilgisayarda küçük bir kayıt servisi.
