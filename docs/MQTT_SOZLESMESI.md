# MQTT veri sözleşmesi (v1)

Uygulama, ESP32 sensör düğümü ve kişi sayım servisi birbirine yalnızca bu sözleşme üzerinden bağlıdır.
Bir tarafın içi değişse de sözleşmeye uyduğu sürece diğerleri etkilenmez. Sözleşmede değişiklik yapılacaksa
üç bileşen birlikte güncellenir ve `v` alanı artırılır.

## Başlıklar

Tüm başlıklar `<önek>/<sınıf>/` kökü altındadır. Varsayılan: `aeroclass/sinif-101/`.

| Başlık | Yayımlayan | Dinleyen | QoS | Retain | Sıklık |
| --- | --- | --- | --- | --- | --- |
| `…/telemetry` | ESP32 | Uygulama | 0 | Hayır | 2 sn |
| `…/occupancy` | Kişi sayım servisi | Uygulama | 0 | Hayır | 2 sn |
| `…/status/esp32` | ESP32 (LWT) | Uygulama | 1 | **Evet** | Bağlanınca / kopunca |
| `…/status/vision` | Kişi sayım servisi (LWT) | Uygulama | 1 | **Evet** | Bağlanınca / kopunca |
| `…/cmd/fan` | Uygulama | ESP32 | 1 | Hayır | Kullanıcı değiştirdikçe |

Telefon broker'a **WebSocket** (`ws://…:9001` veya `wss://…:8884/mqtt`), cihazlar **TCP** (`1883`) ile bağlanır.

## `telemetry`

```json
{
  "v": 1,
  "device": "esp32-01",
  "ts": 1764590000,
  "temp": 23.4,
  "hum": 41,
  "co2": 812,
  "warmup": false,
  "noise": 52.3,
  "noisePeak": 61.0,
  "lux": 420,
  "outTemp": 8.1,
  "ductTemp": 19.8,
  "window": false,
  "door": true,
  "fan": { "mode": "auto", "duty": 40, "rpm": 820 },
  "rssi": -61,
  "uptime": 3600
}
```

| Alan | Tip | Birim | Kaynak | Zorunlu |
| --- | --- | --- | --- | --- |
| `v` | tamsayı | — | Sözleşme sürümü | Hayır |
| `device` | metin | — | Cihaz kimliği | Hayır |
| `ts` | sayı | sn veya ms (epoch) | NTP saati | Hayır |
| `temp` | sayı | °C | DHT11 | Hayır* |
| `hum` | sayı | % | DHT11 | Hayır* |
| `co2` | sayı | ppm (tahmini) | MQ-135 | Hayır* |
| `warmup` | mantıksal | — | MQ-135 ısınıyor mu | Hayır |
| `noise` | sayı | dB (Leq, 2 sn) | INMP441 | Hayır* |
| `noisePeak` | sayı | dB | INMP441 | Hayır |
| `lux` | sayı | lx | BH1750 | Hayır* |
| `outTemp` | sayı | °C | DS18B20 #1 (dış ortam) | Hayır |
| `ductTemp` | sayı | °C | DS18B20 #2 (menfez) | Hayır |
| `window` | mantıksal | `true` = açık | MC-38 #1 | **Evet** |
| `door` | mantıksal | `true` = açık | MC-38 #2 | **Evet** |
| `fan.mode` | `"auto"` / `"manual"` | — | Firmware | Hayır |
| `fan.duty` | sayı | % (0–100) | PWM görev oranı | Hayır |
| `fan.rpm` | sayı | devir/dk | Fan takometresi | Hayır |
| `rssi` | sayı | dBm | Wi-Fi | Hayır |
| `uptime` | sayı | sn | Firmware | Hayır |

\* Arızalı bir sensörün alanı gönderilmeyebilir veya `null` olabilir. Uygulama paketi reddetmez; son geçerli
değeri kullanır, hiç değer yoksa "—" gösterir ve "Bazı sensörlerden değer gelmiyor" uyarısı verir.

**Doğrulama:** Aralık dışındaki değerler (ör. `hum: 140`) veya yanlış tipteki alanlar paketi geçersiz kılar.
Geçersiz paketler uygulamada **Akış** ekranında "Şemaya uymuyor" olarak işaretlenir ve yok sayılır.

**Zaman:** `ts` saniye veya milisaniye olabilir. Cihaz saati ayarlı değilse (NTP yok) ya da bir günden fazla
sapıyorsa uygulama mesajın alındığı anı kullanır.

## `occupancy`

```json
{ "v": 1, "ts": 1764590000, "count": 17, "confidence": 0.82, "fps": 9.6, "source": "tapo-c200" }
```

| Alan | Tip | Açıklama |
| --- | --- | --- |
| `count` | tamsayı (0–500) | Kişi sayısı (son birkaç karenin medyanı) — **zorunlu** |
| `confidence` | 0–1 | Tespitlerin ortalama güven skoru |
| `fps` | sayı | Görüntü işleme hızı |
| `source` | metin | Kamera kimliği |

## `status/<düğüm>`

```json
{ "online": true, "ip": "192.168.1.42", "fw": "1.0.0" }
```

Cihaz bağlanınca `online: true` mesajını **retained** olarak yayımlar. Broker'a bağlanırken LWT (Last Will)
olarak `{"online": false}` bırakır; cihaz beklenmedik şekilde koparsa broker bu mesajı kendisi yayımlar.
Basit istemciler düz metin `online` / `offline` da gönderebilir.

Uygulama ayrıca 30 saniye boyunca veri gelmeyen düğümü çevrimdışı kabul eder.

## `cmd/fan`

```json
{ "v": 1, "mode": "manual", "duty": 75 }
```

| Alan | Değerler | Açıklama |
| --- | --- | --- |
| `mode` | `auto`, `manual` | `auto`: ESP32 fan hızını CO₂'ye göre ayarlar (700 ppm → %0, 1400 ppm → %100) |
| `duty` | 0–100 (tamsayı) | Yalnızca `manual` modda kullanılır |

ESP32 komutu uyguladıktan sonra yeni durumu bir sonraki `telemetry` paketindeki `fan` alanıyla bildirir;
uygulama ekranı bu geri bildirime göre günceller (komutun gerçekten uygulandığı böylece doğrulanır).

## Elle deneme

Mosquitto istemci araçlarıyla:

```bash
# Tüm mesajları izle
mosquitto_sub -h localhost -t 'aeroclass/#' -v

# Sahte bir ölçüm gönder
mosquitto_pub -h localhost -t aeroclass/sinif-101/telemetry \
  -m '{"temp":24,"hum":40,"co2":1600,"noise":72,"lux":350,"window":false,"door":false}'
```
