# MQTT veri sözleşmesi (v2)

Mobil uygulama, web paneli, üç ESP32 sensör düğümü ve kişi sayım servisi birbirine yalnızca bu sözleşme üzerinden
bağlıdır. Bir tarafın içi değişse de sözleşmeye uyduğu sürece diğerleri etkilenmez. Sözleşmede değişiklik yapılacaksa
bileşenler birlikte güncellenir ve `v` alanı artırılır. Eski istemcileri bozmayan **isteğe bağlı** alan eklemeleri
sürümü değiştirmez.

**v2'de değişen (1.4.0):** Tek ESP32 yerine sınıfa yayılmış **üç düğüm** (Sol, Orta, Sağ) var. Her düğüm yalnızca
kendi sensörlerini kendi başlığına gönderir; uygulama ve panel bunları birleştirir. Pencere sensörü iki tane
(`windows: [P1, P2]`). Dış ortam ısısı (`outTemp`) kaldırıldı; yerine sınıfın içindeki termometre **Isı**
(`roomTemp`) geldi. **Menfez** (`ductTemp`) tavan klimasının kanalındaki sıcaklıktır. Kapı sensörü yok; fan şimdilik
yok (uygun bir fan bulunursa `cmd/fan` ile geri eklenecek). Eski v1 tek düğüm (`telemetry`, `status/esp32`) hâlâ
kabul edilir.

## Düğümler ve sensörler

| Düğüm | Başlık adı | EMQX kullanıcısı | Sensörler | Gönderdiği alanlar |
| --- | --- | --- | --- | --- |
| **Sol** (pencere duvarı) | `sol` | `aeroclass-sol` | BH1750, DS18B20 (ısı), MC-38 ×2, INMP441, MQ-135 | `lux`, `roomTemp`, `windows`, `noise`, `noisePeak`, `co2`, `warmup` |
| **Orta** (tavan kliması) | `orta` | `aeroclass-orta` | DHT11, DS18B20 (menfez, klima kanalında) | `temp`, `hum`, `ductTemp` |
| **Sağ** (karşı duvar) | `sag` | `aeroclass-sag` | BH1750, DHT11, INMP441, MQ-135 | `lux`, `temp`, `hum`, `noise`, `noisePeak`, `co2`, `warmup` |

Başlık adında Türkçe karakter kullanılmaz (`sag`, `sağ` değil). Uygulama yine de `SAĞ`, `aeroclass-sag`, `sag-01`
gibi adları tanır (önek ve büyük/küçük harf farkı yok sayılır).

## Başlıklar

Tüm başlıklar `<önek>/<sınıf>/` kökü altındadır. Varsayılan: `aeroclass/sinif-101/`.

| Başlık | Yayımlayan | Dinleyen | QoS | Retain | Sıklık |
| --- | --- | --- | --- | --- | --- |
| `…/telemetry/sol` · `…/telemetry/orta` · `…/telemetry/sag` | İlgili ESP32 | Uygulama, panel | 0 | Hayır | **10 sn** |
| `…/status/sol` · `…/status/orta` · `…/status/sag` | İlgili ESP32 (LWT) | Uygulama, panel | 1 | **Evet** | Bağlanınca / kopunca |
| `…/occupancy` | Kişi sayım servisi | Uygulama, panel | 0 | Hayır | Sayı değişince hemen; değişmezse 5 sn'de bir |
| `…/status/vision` | Kişi sayım servisi (LWT) | Uygulama, panel | 1 | **Evet** | Bağlanınca / kopunca |
| `…/cmd/vision` | Mobil uygulama / web paneli | Kişi sayım servisi | 1 | **Evet** | Kullanıcı değiştirdikçe |
| `…/telemetry` · `…/status/esp32` | Eski tek düğüm (v1) | Uygulama, panel | — | — | Geriye uyumluluk |

Uygulama `…/telemetry/+` ve `…/status/+` başlıklarına abone olur. **10 saniye** EMQX Cloud Serverless'ın ücretsiz
kotası (≈ 1 GB/ay) için seçildi: 3 düğüm × ~200 bayt × 8 640 mesaj/gün ≈ 160 MB/ay, abonelerle birlikte kota içinde kalır.

Mobil uygulama ve web paneli broker'a **WebSocket** (EMQX Cloud: `wss://…:8084/mqtt`, yerel Mosquitto:
`ws://…:9001`), cihazlar **TCP + TLS** (EMQX Cloud: `8883`, yerel: `1883`) ile bağlanır.

## `telemetry/<düğüm>`

```json
{ "v": 2, "node": "sol", "ts": 1764590000, "lux": 420, "roomTemp": 22.6, "windows": [false, true],
  "noise": 52.3, "noisePeak": 61.0, "co2": 812, "warmup": false, "rssi": -61, "uptime": 3600 }

{ "v": 2, "node": "orta", "ts": 1764590000, "temp": 23.4, "hum": 41, "ductTemp": 34.8, "rssi": -58, "uptime": 3600 }

{ "v": 2, "node": "sag", "ts": 1764590000, "lux": 395, "temp": 23.1, "hum": 43, "noise": 49.8,
  "noisePeak": 57.2, "co2": 790, "warmup": false, "rssi": -66, "uptime": 3600 }
```

| Alan | Tip | Birim | Kaynak | Düğüm |
| --- | --- | --- | --- | --- |
| `v` | tamsayı | — | Sözleşme sürümü (`2`) | Hepsi |
| `node` | metin | — | `sol` / `orta` / `sag` (başlıktan da anlaşılır) | Hepsi |
| `device` | metin | — | Cihaz kimliği (ör. `aeroclass-sol`) | Hepsi, isteğe bağlı |
| `ts` | sayı | sn veya ms (epoch) | NTP saati | Hepsi |
| `temp` | sayı | °C | DHT11 | Orta, Sağ |
| `hum` | sayı | % | DHT11 | Orta, Sağ |
| `roomTemp` | sayı | °C | DS18B20 — sınıfın içindeki termometre (**Isı**) | Sol |
| `ductTemp` | sayı | °C | DS18B20 — tavan kliması kanalı (**Menfez**) | Orta |
| `co2` | sayı | ppm (tahmini) | MQ-135 | Sol, Sağ |
| `warmup` | mantıksal | — | MQ-135 ısınıyor mu | Sol, Sağ |
| `noise` | sayı | dB (Leq) | INMP441 | Sol, Sağ |
| `noisePeak` | sayı | dB | INMP441 | Sol, Sağ |
| `lux` | sayı | lx | BH1750 | Sol, Sağ |
| `windows` | mantıksal dizisi | `true` = açık | MC-38 ×2: `[Pencere 1, Pencere 2]` | Sol |
| `rssi` | sayı | dBm | Wi-Fi | Hepsi |
| `uptime` | sayı | sn | Firmware | Hepsi |

Pencere için `windows: [true, false]` önerilir; `window1` / `window2` ya da tek `window` da kabul edilir.

Her alan isteğe bağlıdır: arızalı bir sensörün alanı gönderilmeyebilir veya `null` olabilir. Uygulama paketi reddetmez;
o düğümün son geçerli değerini kullanır, hiç değer yoksa "—" gösterir. Bilinmeyen alanlar (ör. eski `door`, `fan`,
`outTemp`) sessizce yok sayılır.

### Birleştirme

Uygulama ve panel her düğümün son paketini ayrı tutar ve **son 30 saniyede veri gönderen** düğümleri birleştirir:

| Ölçüm | Kural | Neden |
| --- | --- | --- |
| Sıcaklık, nem, ışık, ısı, menfez | Ortalama | Sınıfın genel durumu |
| Ses, tepe ses | En yüksek | Gürültülü köşe sınıfı rahatsız eder |
| CO₂ | En yüksek (ısınmakta olan sensör hariç) | En havasız bölge esas alınır |
| Pencereler | Düğüm sırasıyla birleştirilir; biri açıksa "açık" | |

Ölçüm ekranlarında her düğümün değeri ayrıca görülür (Grafikler → **Düğümler**).

**Klima durumu:** menfez − sınıf (ısı, yoksa sıcaklık) farkı ≥ 4 °C ise *ısıtıyor*, ≤ −4 °C ise *soğutuyor*, arada
*kapalı* kabul edilir.

**Doğrulama:** Aralık dışındaki değerler (ör. `hum: 140`) veya yanlış tipteki alanlar paketi geçersiz kılar.
Geçersiz paketler **Veri akışı** ekranında "Şemaya uymuyor" olarak işaretlenir ve yok sayılır.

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
{ "online": true, "ip": "192.168.1.42", "fw": "2.0.0" }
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
{ "v": 2, "paused": true }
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

Mosquitto istemci araçlarıyla (yerel broker):

```bash
# Tüm mesajları izle
mosquitto_sub -h localhost -t 'aeroclass/#' -v

# Sol düğümden sahte bir ölçüm gönder (Pencere 2 açık)
mosquitto_pub -h localhost -t aeroclass/sinif-101/telemetry/sol \
  -m '{"v":2,"node":"sol","lux":350,"roomTemp":22.5,"windows":[false,true],"noise":58,"co2":1600}'
```

EMQX Cloud'a bağlanırken `-p 8883 --cafile emqxsl-ca.crt -u <kullanıcı> -P <şifre>` eklenir. Şifreler belgeye ve
depoya yazılmaz. Proje içindeki simülatör üç düğümü ve kamerayı birlikte taklit eder:
`npm run simulate -- --url mqtts://…:8883 --interval 10` (mobil klasöründe).
