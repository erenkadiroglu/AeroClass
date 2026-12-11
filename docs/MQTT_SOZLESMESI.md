# MQTT veri sözleşmesi (v1)

Mobil uygulama, web paneli, ESP32 sensör düğümü ve kişi sayım servisi birbirine yalnızca bu sözleşme üzerinden
bağlıdır.
Bir tarafın içi değişse de sözleşmeye uyduğu sürece diğerleri etkilenmez. Sözleşmede değişiklik yapılacaksa
üç bileşen birlikte güncellenir ve `v` alanı artırılır. Eski istemcileri bozmayan **isteğe bağlı** alan eklemeleri
(ör. `occupancy.lowLight`, `status.camera`, `status.paused`, `status.preview`, `cmd/vision`) sürümü değiştirmez.

**Sensör kapsamı (1.3.0):** ışık (BH1750), ses (INMP441), sıcaklık ve nem (DHT11), hava kalitesi (MQ-135), pencere
(MC-38), dış ortam ısısı ve menfez sıcaklığı (2 × DS18B20). Kapı sensörü ve fan yoktur; `door` ve `fan` alanları ile
`cmd/fan` başlığı sözleşmeden çıkarıldı. Eski bir yazılım bu alanları göndermeye devam etse de paket reddedilmez,
alanlar sessizce yok sayılır.

## Başlıklar

Tüm başlıklar `<önek>/<sınıf>/` kökü altındadır. Varsayılan: `aeroclass/sinif-101/`.

| Başlık | Yayımlayan | Dinleyen | QoS | Retain | Sıklık |
| --- | --- | --- | --- | --- | --- |
| `…/telemetry` | ESP32 | Uygulama | 0 | Hayır | 2 sn |
| `…/occupancy` | Kişi sayım servisi | Uygulama | 0 | Hayır | Sayı değişince hemen; değişmezse 5 sn'de bir |
| `…/status/esp32` | ESP32 (LWT) | Uygulama | 1 | **Evet** | Bağlanınca / kopunca |
| `…/status/vision` | Kişi sayım servisi (LWT) | Uygulama | 1 | **Evet** | Bağlanınca / kopunca |
| `…/cmd/vision` | Mobil uygulama / web paneli | Kişi sayım servisi | 1 | **Evet** | Kullanıcı değiştirdikçe |

Mobil uygulama ve web paneli broker'a **WebSocket** (EMQX Cloud: `wss://…:8084/mqtt`, yerel Mosquitto:
`ws://…:9001`), cihazlar **TCP** (EMQX Cloud: TLS `8883`, yerel: `1883`) ile bağlanır.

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
| `outTemp` | sayı | °C | DS18B20 #1 (dış ortam ısısı) | Hayır |
| `ductTemp` | sayı | °C | DS18B20 #2 (menfez) | Hayır |
| `window` | mantıksal | `true` = açık | MC-38 manyetik kontak | Hayır† |
| `rssi` | sayı | dBm | Wi-Fi | Hayır |
| `uptime` | sayı | sn | Firmware | Hayır |

\* Arızalı bir sensörün alanı gönderilmeyebilir veya `null` olabilir. Uygulama paketi reddetmez; son geçerli
değeri kullanır, hiç değer yoksa "—" gösterir ve "Bazı sensörlerden değer gelmiyor" uyarısı verir.

† `window` gelmezse son bilinen değer kullanılır; hiç gelmediyse pencere "—" (bilinmiyor) gösterilir ve pencereye
bağlı öneriler (ör. "havalandırma bitti, pencereyi kapatın") verilmez.

**Doğrulama:** Aralık dışındaki değerler (ör. `hum: 140`) veya yanlış tipteki alanlar paketi geçersiz kılar.
Geçersiz paketler uygulamada **Akış** ekranında "Şemaya uymuyor" olarak işaretlenir ve yok sayılır.

**Zaman:** `ts` saniye veya milisaniye olabilir. Cihaz saati ayarlı değilse (NTP yok) ya da bir günden fazla
sapıyorsa uygulama mesajın alındığı anı kullanır.

## `occupancy`

```json
{ "v": 1, "ts": 1764590000, "count": 17, "confidence": 0.82, "fps": 4.0, "source": "tapo-c200", "lowLight": false }
```

| Alan | Tip | Açıklama |
| --- | --- | --- |
| `count` | tamsayı (0–500) | Kişi sayısı (son 1,5 saniyenin medyanı; tek karelik titremeleri süzer) — **zorunlu** |
| `confidence` | 0–1 | Tespitlerin ortalama güven skoru. Karede kimse yoksa **gönderilmez**. |
| `fps` | sayı | Görüntü işleme hızı (kare/sn) |
| `source` | metin | Kamera kimliği |
| `lowLight` | mantıksal | Kamera gece görüşünde (kızılötesi) ya da ortam çok karanlık; sayım güvenilirliği düşük |

**Sıklık:** Sayı değiştiği anda gönderilir (uçtan uca ~1–1,5 sn). Sayı aynı kaldıkça 5 sn'de bir tekrar gönderilir
("servis hâlâ çalışıyor" sinyali). Böylece sayı anında güncellenir, broker trafiği de sabit 2 sn aralığa göre azalır.

Servis bu mesajı yalnızca kameradan **taze** görüntü gelirken gönderir. Kamera koptuğunda veya akış 5 sn'den uzun
donduğunda yayın durur ve `status/vision` içindeki `camera` alanı `no_signal` olur.

## `status/<düğüm>`

```json
{ "online": true, "ip": "192.168.1.42", "fw": "1.0.0" }
{ "online": true, "fw": "yolo11s-960", "camera": "ok", "paused": false, "roi": true,
  "preview": { "url": "http://192.168.1.20:8090", "token": "…" } }
```

`camera` yalnızca `status/vision` mesajında bulunur:

| Değer | Anlamı | Uygulamanın davranışı |
| --- | --- | --- |
| `connecting` | Servis yeni açıldı, kameraya bağlanıyor | Kişi sayısı "—" |
| `ok` | Görüntü geliyor | Kişi sayısı gösterilir |
| `no_signal` | Kamera kapalı, ağ koptu ya da akış dondu | Kişi sayısı "bilinmiyor"; "Kamera görüntüsü alınamıyor" uyarısı |

`status/vision` ayrıca şu isteğe bağlı alanları taşır:

| Alan | Anlamı |
| --- | --- |
| `paused` | `true`: sayım uygulamadan duraklatıldı (`cmd/vision`). Görüntü işlenmez, `occupancy` yayımlanmaz. Bir arıza değildir; uygulama uyarı üretmez, "Sayım duraklatıldı" gösterir. |
| `roi` | `true`: sayım alanı çizilmiş, yalnızca o alandaki kişiler sayılır. `false`: tüm görüntü sayılır. |
| `preview` | Yerel ağdaki canlı görüntü adresi: `url` (`http://ip:port`, yol yok) ve `token` (rastgele erişim anahtarı). Yalnızca `online: true` iken ve önizleme açıksa bulunur. Ayrıntı aşağıda. |

Servis kamera durumu her değiştiğinde bu mesajı (retained) yeniden yayımlar. Bilinmeyen bir `camera` değeri paketi
geçersiz kılmaz; uygulama onu yok sayar. `camera` alanı olmayan eski servis sürümleri de geçerlidir.

Cihaz bağlanınca `online: true` mesajını **retained** olarak yayımlar. Broker'a bağlanırken LWT (Last Will)
olarak `{"online": false}` bırakır; cihaz beklenmedik şekilde koparsa broker bu mesajı kendisi yayımlar.
Basit istemciler düz metin `online` / `offline` da gönderebilir.

### Canlı görüntü (`preview`)

Görüntünün kendisi **broker'dan ve buluttan geçmez.** Servis, çalıştığı bilgisayarda küçük bir HTTP sunucusu açar
(varsayılan port 8090). Broker'a yalnızca adres ve anahtar yazılır; telefon ya da web paneli aynı ağdaysa görüntüyü doğrudan
bilgisayardan çeker. Anahtar her servis başlangıcında yeniden üretilir (`PREVIEW_TOKEN` ile sabitlenebilir).

| Adres | Anahtar | Yanıt |
| --- | --- | --- |
| `/view?token=…` | Gerekli | Uygulamanın açtığı sayfa (akışı gösterir, koparsa yeniden bağlanır) |
| `/stream.mjpg?token=…` | Gerekli | MJPEG akışı (≤ 960×540, ~10 kare/sn), kutular ve sayım alanı çizili |
| `/snapshot.jpg?token=…` | Gerekli | Tek kare |
| `/health` | Gerekmez | `ok` |

Anahtar yoksa veya yanlışsa `403`, aynı anda 3'ten fazla izleyici varsa `503`. Görüntü yalnızca biri izlerken
üretilir; sayım duraklatılmışsa görüntü yerine "SAYIM DURAKLATILDI" yazılı siyah kare gönderilir. Uygulama
`preview` alanını doğrular (`url` yalnızca `http(s)://adres[:port]`, `token` yalnızca harf/rakam/`-`/`_`);
uymazsa alanı yok sayar, paketin geri kalanı geçerli kalır.

Uygulama ayrıca 30 saniye boyunca veri gelmeyen düğümü çevrimdışı kabul eder. Kamera `no_signal` iken kişi sayım
servisine bu kural uygulanmaz (servis bilerek sayı göndermiyordur; gerçekten çökerse LWT gelir). Kişi sayısının
kendisi 15 saniyeden eskiyse bayat sayılır ve gösterilmez. Yaş, mesajın **uygulamaya ulaştığı andan** ölçülür;
bilgisayarın saati telefonunkinden ya da tarayıcınınkinden farklı olsa da sayı yanlışlıkla bayat görünmez.

## `cmd/vision`

```json
{ "v": 1, "paused": true }
```

Kişi sayımını duraklatır (`true`) ya da sürdürür (`false`). Mobil uygulamadaki **Kişi sayımı** ekranından ya da web
panelindeki **Kişi sayımı** sayfasından / panel kartından gönderilir. Sınav, birebir görüşme gibi durumlarda görüntü işlemeyi durdurmak içindir (gizlilik).

- **Retained** gönderilir: servis o an kapalı olsa da, ya da bilgisayar yeniden başlasa da, açıldığında son tercihi
  broker'dan alır.
- Servis komutu uyguladığında `status/vision` mesajını `paused` alanıyla yeniden yayımlar; uygulama komutun
  ulaştığını bu onaydan anlar (8 sn içinde onay gelmezse kullanıcıya bildirir).
- Biçimi hatalı komut yok sayılır; servis olduğu gibi devam eder.
- Duraklatılmışken kamera bağlantısı açık kalır (sürdürülünce beklemeden başlasın diye), ama kareler işlenmez ve hiçbir
  yere gönderilmez.

## Elle deneme

Mosquitto istemci araçlarıyla:

```bash
# Tüm mesajları izle
mosquitto_sub -h localhost -t 'aeroclass/#' -v

# Sahte bir ölçüm gönder
mosquitto_pub -h localhost -t aeroclass/sinif-101/telemetry \
  -m '{"temp":24,"hum":40,"co2":1600,"noise":72,"lux":350,"window":false}'
```
