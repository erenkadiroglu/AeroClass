# Donanım ve bağlantı rehberi

> **Güncel kapsam (1.5.0): üç düğüm, yazılım FW 0.6.** Sensörler sınıfa yayılmış **üç ESP32** üzerindedir (Sol, Orta,
> Sağ). Her düğüm EMQX Cloud'a kendi kullanıcısıyla TLS üzerinden bağlanır ve yalnızca kendi ölçümlerini gönderir.
> Düğüm yazılımı (`aeroclass_sol/orta/sag.ino`) arkadaşımızın paketindedir; içinde gerçek şifreler olduğu için depoya
> eklenmez. Depodaki `firmware/esp32-sensor-node` ilk tek düğümlü tasarımdır ve artık kullanılmaz. **Kapı
> sensörü yoktur. Fan şu an kullanılmıyor**; uygun bir fan bulunursa Orta düğüme geri eklenecek. Aşağıdaki
> "Malzeme listesi" ve "Pin haritası" bölümleri ilk (tek düğümlü) tasarımdandır, yalnızca bilgi içindir.

## Üç düğümlü kurulum (1.5.0)

| Düğüm | Yeri | Sensörler | Ölçtüğü | MQTT kullanıcısı / başlık |
| --- | --- | --- | --- | --- |
| **Sol** (`sol-01`) | Pencere duvarı | BH1750, DS18B20, MC-38 ×2, INMP441, MQ-135 | Işık, **Isı** (sınıf içi termometre), Pencere 1–2, ses, hava kalitesi | `aeroclass-sol` · `…/sol-01/telemetri` |
| **Orta** (`orta-01`) | Tavan kliması yanı | DHT11, DS18B20 | Sıcaklık, nem, **Menfez** (DS18B20 klima kanalının içinde) | `aeroclass-orta` · `…/orta-01/telemetri` |
| **Sağ** (`sag-01`) | Karşı duvar | BH1750, DHT11, INMP441, MQ-135 | Işık, sıcaklık, nem, ses, hava kalitesi | `aeroclass-sag` · `…/sag-01/telemetri` |

Başlıkların kökü `aeroforge/aeroclass/d101/`; mesajların ayrıntısı: [MQTT_SOZLESMESI.md](MQTT_SOZLESMESI.md).

Montaj sırası (arkadaşımızın montaj rehberine göre): Orta → Sağ → Sol. Her düğüm USB şarj aletiyle (5 V, ≥ 2 A)
beslenir.

**Sol düğüm pinleri** (montaj rehberinden):

| Sensör | Bağlantı | ESP32 pini |
| --- | --- | --- |
| BH1750 (I²C) | SDA / SCL | D21 / D22 |
| DS18B20 (Isı, 1-Wire, 4,7 kΩ pull-up) | DATA | D4 |
| MC-38 Pencere 1 / Pencere 2 | kontağın bir teli (diğeri GND, dahili pull-up) | D18 / D19 |
| INMP441 (I²S) | SCK / WS / SD | D26 / D25 / D33 |
| MQ-135 | AO → 10 kΩ + 22 kΩ gerilim bölücü | D34 (yalnızca giriş, ADC1) |

Orta ve Sağ düğümler aynı pin düzenini kullanır (Sağ'da MQ-135 yine D34'te). **DHT11 DATA: D27** (FW 0.6).
Orta'daki DS18B20'nin pini montaj rehberindeki ilgili sekmede yazar. Menfez sensörü (su geçirmez DS18B20) kablosuyla klima kanalının içine,
hava akışına gelecek şekilde yerleştirilir; ucun metal kısmı kanal yüzeyine değmemelidir.

**Ağ:** ESP32 yalnızca 2,4 GHz Wi-Fi'ye bağlanır. Okul ağı 8883 portunu engellerse ya da giriş sayfası (captive
portal) istiyorsa düğümler bir telefonun ya da dizüstü bilgisayarın hotspot'una bağlanır (Windows Mobil Etkin Nokta:
bant **2,4 GHz** seçilmeli). EMQX Cloud internette olduğundan başka ayar gerekmez.

## Düğüm yazılımını yükleme (Arduino IDE)

1. Arduino IDE 2 › Kart Yöneticisi › **esp32 by Espressif** kurulur; kart: **ESP32 Dev Module**.
2. Kütüphane Yöneticisi'nden: PubSubClient, ArduinoJson (7.x), DHT sensor library + Adafruit Unified Sensor,
   OneWire, DallasTemperature, BH1750 (Christopher Laws).
3. Her `.ino` dosyasının başındaki `WIFI_SSID` / `WIFI_SIFRE` düğümlerin bağlanacağı ağa göre düzenlenir. EMQX adresi ve
   düğüm şifreleri dosyada hazırdır. **Bu dosyalar GitHub'a ya da herkese açık bir yere yüklenmez.**
4. Her dosya kendi kartına yüklenir (`aeroclass_sol` → Sol kartı …). Seri Monitör 115200 baud'da Wi-Fi ve MQTT
   bağlantısının kurulduğunu yazar; uygulamada **Sistem › Sensör düğümleri** listesinde düğüm "Çevrimiçi" görünür.
5. MQ-135 ilk açılışta ~3 dk ısınır; bu sürede CO₂ "ısınıyor" görünür. Uygulama "kalibre edilmeli" derse düğüm temiz
   dış havaya yakınken Seri Monitör'den `kalibre` yazılır.

## Malzeme listesi

| # | Bileşen | Görevi | Adet |
| --- | --- | --- | --- |
| 1 | ESP32 DevKit (30 pin, Wi-Fi + Bluetooth) | Ana kontrolcü, MQTT istemcisi | 1 |
| 2 | LM2596 ayarlanabilir voltaj düşürücü | 12 V → 5 V (ESP32 ve MQ-135) | 1 |
| 3 | DHT11 sensör kartı | İç ortam sıcaklık ve nem | 1 |
| 4 | DS18B20 su geçirmez sıcaklık sensörü | Dış ortam ve menfez sıcaklığı | 2 |
| 5 | INMP441 MEMS I2S mikrofon | Gürültü seviyesi (dB) | 1 |
| 6 | BH1750 (GY-302) ışık sensörü | Aydınlık (lx) | 1 |
| 7 | MC-38 kablolu manyetik kontak | Pencere ve kapı açık/kapalı | 2 |
| 8 | MQ-135 hava kalitesi modülü | CO₂ eşdeğeri tahmini | 1 |
| 9 | 12 V 4 pinli PWM kasa fanı (Arctic P12) | Havalandırma simülasyonu (aktüatör) | 1 |
| 10 | TP-Link Tapo C200 Wi-Fi kamera | Kişi sayımı için görüntü akışı | 1 |
| 11 | 12 V 2 A adaptör + dişi DC jack (klemensli) | Ana güç | 1 |
| 12 | MB-102 breadboard, jumper kablolar (M-M, F-F, F-M) | Prototip bağlantıları | — |
| 13 | 4,7 kΩ direnç | DS18B20 1-Wire pull-up | 1 |
| 14 | 10 kΩ direnç | Fan takometre pull-up, MQ-135 bölücü | 3 |
| 15 | 22 kΩ direnç | MQ-135 gerilim bölücü | 1 |
| 16 | Micro-USB data kablosu | Firmware yükleme | 1 |

## Sistem şeması

```mermaid
flowchart LR
  subgraph Sınıf
    S[Sensörler<br/>DHT11, DS18B20×2, INMP441,<br/>BH1750, MQ-135, MC-38×2] --> E[ESP32]
    E -->|PWM| F[12 V fan]
    C[Tapo C200]
  end
  E -- "Wi-Fi / MQTT (1883)" --> B[(MQTT broker)]
  C -- "RTSP" --> V[Dizüstü bilgisayar<br/>YOLO kişi sayımı]
  V -- "MQTT (1883)" --> B
  B -- "WebSocket (9001 / 8884)" --> A[AeroClass<br/>Android uygulaması]
  A -- "fan komutu" --> B
```

## Pin haritası

| Bileşen | Bileşen pini | ESP32 | Not |
| --- | --- | --- | --- |
| BH1750 | VCC / GND | 3V3 / GND | |
| | SDA / SCL | GPIO 21 / GPIO 22 | I2C |
| | ADDR | GND | Adres 0x23 |
| DHT11 | VCC / GND | **3V3** / GND | 5 V ile beslemeyin: veri hattı 5 V olur |
| | DATA | GPIO 4 | Kartta pull-up var |
| DS18B20 ×2 | Kırmızı / Siyah | 3V3 / GND | İki sensör aynı hatta (paralel) |
| | Sarı (DATA) | GPIO 19 | DATA ile 3V3 arasına **4,7 kΩ** |
| INMP441 | VDD / GND | 3V3 / GND | |
| | SCK / WS / SD | GPIO 26 / GPIO 25 / GPIO 33 | I2S |
| | L/R | GND | Sol kanal |
| MQ-135 | VCC / GND | **5 V** (LM2596) / GND | Isıtıcı 5 V ister (~150 mA) |
| | AO | GPIO 34 (bölücü üzerinden) | Aşağıya bakın; DO kullanılmaz |
| MC-38 (pencere) | 2 kablo | GPIO 32 ve GND | Dahili pull-up; kutup yok |
| MC-38 (kapı) | 2 kablo | GPIO 27 ve GND | |
| Fan | 1 Siyah (GND) | Ortak GND | |
| | 2 Sarı (+12 V) | Adaptör +12 V | |
| | 3 Yeşil (TACH) | GPIO 14 | 3V3'e **10 kΩ** pull-up |
| | 4 Mavi (PWM) | GPIO 13 | 25 kHz PWM |

### MQ-135 gerilim bölücü

MQ-135 modülü 5 V ile çalışır ve analog çıkışı 5 V'a kadar çıkabilir; ESP32 girişleri en fazla 3,3 V kabul eder.

```
MQ-135 AO ──[10 kΩ]──[10 kΩ]──┬── GPIO 34
                              │
                           [22 kΩ]
                              │
                             GND
```

Oran = (20 + 22) / 22 ≈ 1,91 → 5 V çıkış en fazla 2,62 V olur. Firmware'deki `MQ135_DIVIDER_RATIO` bu orana
göre ayarlıdır. Tek 10 kΩ kullanırsanız (oran 1,45, en fazla 3,44 V) bu değeri `(10.0f + 22.0f) / 22.0f`
yapın; ancak çok yüksek gaz derişiminde ADC doyuma ulaşır.

> GPIO 34 bilerek seçildi: ESP32'nin ADC2 kanalları Wi-Fi açıkken kullanılamaz. Analog okuma her zaman ADC1
> pinlerinden (GPIO 32–39) yapılmalıdır.

## Güç dağıtımı

```
12 V 2 A adaptör ── DC jack ──┬── Fan +12 V (pin 2)
                              └── LM2596 IN ── OUT 5,0 V ──┬── ESP32 VIN
                                                           └── MQ-135 VCC
ESP32 3V3 ── DHT11, DS18B20, INMP441, BH1750
Tüm GND'ler ortak (adaptör, LM2596, ESP32, fan, sensörler)
```

1. **LM2596'yı ESP32'ye bağlamadan önce** çıkışını multimetreyle ölçüp trimpot ile 5,0 V'a ayarlayın.
   Kutudan çıktığında 12 V'a yakın verebilir ve ESP32'yi yakar.
2. Firmware yüklerken ESP32 USB'den beslenebilir; USB ile VIN aynı anda bağlıyken LM2596 çıkışı 5,0 V olmalıdır.
3. Fan, adaptörden doğrudan 12 V alır; ESP32 yalnızca PWM sinyali gönderir. GND'ler ortak değilse PWM çalışmaz.

## Yerleşim önerileri

- **MQ-135 ısınır.** DHT11'i ondan en az 10 cm uzağa koyun; yoksa sıcaklık yüksek, nem düşük okunur.
- **Mikrofonu fandan uzak tutun.** Fan gürültüsü ölçüme karışır; mikrofonu sınıfa bakacak şekilde yerleştirin.
- **BH1750** masa hizasında ve yukarı bakmalı; doğrudan güneş veya lambanın altına koymayın.
- **DS18B20 #1** pencereden dışarı (dış ortam), **#2** fan/menfez çıkışına. Firmware sensörleri bulduğu sırayla
  atar; seri monitörde hangisinin hangisi olduğunu elle ısıtarak kontrol edin, gerekirse kabloları değiştirin.
- **MC-38**: mıknatıslı parça kanada, kablolu parça kasaya. Kapalıyken iki parça arası 1 cm'den az olmalı.
- **Kamera** sınıfın tamamını, tercihen arka köşeden ve yukarıdan görmeli.

## Bu listede olmayan ama gerekenler

| Gereken | Neden | Durum |
| --- | --- | --- |
| Dizüstü bilgisayar | Kişi sayımı (YOLO) ESP32'de çalışamaz; kamera görüntüsü bilgisayarda işlenir. Mosquitto broker da burada çalışabilir. | Gerekli |
| Multimetre | LM2596 çıkışını 5 V'a ayarlamak için | Gerekli |
| 2,4 GHz Wi-Fi ağı (telefon hotspot'u veya ayrı modem) | ESP32 5 GHz ve okul/kurum ağlarının giriş sayfalı (captive portal) veya eduroam tipi kimlik doğrulamasıyla çalışmaz | Gerekli |
| Uzatma kablosu (2 damarlı, zil teli) | 20 cm jumper'lar pencere/kapıdaki MC-38'lere ve dışarıdaki DS18B20'ye yetmez | Gerekli |
| Havya ve lehim | INMP441 ve BH1750 modülleri pin başlıkları lehimsiz gelebilir | Muhtemelen |
| İkinci breadboard | 30 pinli ESP32 tek breadboard'un iki yanını da kaplar | Önerilir |
| CP2102 / CH340 USB sürücüsü | Bilgisayarın ESP32'yi görmesi için | Bilgisayara kurulur |
| SCD40/SCD41 (NDIR CO₂) | MQ-135 gerçek CO₂ ölçmez, gazlara duyarlı bir tahmin verir. Daha doğru sonuç için isteğe bağlı | İsteğe bağlı |
| IRLZ44N MOSFET + 10 kΩ | Bazı PWM fanlar %0'da tamamen durmaz (Arctic P12 en az ~200 devir/dk). Tam durdurmak için 12 V hattı kesilir | İsteğe bağlı |

## Kalibrasyon

Düğüm yazılımı (FW 0.6) Seri Monitör'den (115200 baud) komut alır; `yardim` tüm komutları listeler.

**MQ-135**

1. Yeni sensörü ilk kullanımdan önce 24–48 saat enerjili bırakın (üretici ön ısıtma önerisi).
2. Her açılışta yaklaşık 3 dakika ısınır; bu sürede telemetride `hava.eco2_ppm` `null` gelir ve uygulama CO₂ için
   "sensör ısınıyor" gösterir.
3. Yazılım kendini otomatik kalibre eder (gördüğü en temiz hava 420 ppm kabul edilir). Elle kalibrasyon için düğüm
   temiz dış havaya yakınken (pencere önü, boş oda) Seri Monitör'e `kalibre` yazın. Değer düğümde kalıcı saklanır.
4. Uygulama "Hava kalitesi sensörü kalibre edilmeli" derse 3. adımı tekrarlayın.

**INMP441**

Telefonda bir ses ölçer uygulamasıyla aynı noktada ölçüp Seri Monitör'e `seskal <dB>` yazın (ör. `seskal 52`).
`seskal` tek başına o anki ortamı 46 dB kabul eder; `seskal sifirla` kalibrasyonu siler. Ölçüm sınıf içi
karşılaştırma için yeterlidir.
