# MQTT veri sözleşmesi (v3)

Mobil uygulama, web paneli, üç ESP32 sensör düğümü ve kişi sayım servisi birbirine yalnızca MQTT mesajlarıyla
bağlıdır. Sözleşmenin iki parçası vardır:

| Parça | Kim yazdı | Konu kökü (varsayılan) | Sürüm |
| --- | --- | --- | --- |
| **Sensör düğümleri** (Sol, Orta, Sağ) | Düğüm yazılımı (`aeroclass_sol/orta/sag.ino`) | `aeroforge/aeroclass/d101/` | **FW 0.6** |
| **Kişi sayımı** (kamera + YOLO) | Bu depo, `vision/` | `aeroclass/sinif-101/` | `v` = 1 |
| **Kamera analizi** (durum, ifade, yorgunluk) | Makine Öğrenmesi projesi, `aeroclass-ml` deposu (`canli/aeroclass.py`) | `aeroclass/sinif-101/` | `v` = 1 |
| **Sınıf durumu** (klima, sıcaklık sensörü, genel durum) | Makine Öğrenmesi projesi, `aeroclass-ml` deposu (`sinif_durumu/`) | `aeroclass/sinif-101/` | `v` = 1 |

**v3'te değişen (1.5.0):** Düğümlerin gerçek yazılımı kendi şemasıyla (Türkçe alan adları, iç içe nesneler, `null` =
ölçüm yok) yayın yapıyor. Yazılıma dokunmak yerine uygulama bu şemayı okur (`mobile/src/domain/firmware.ts`). Eski
v2 sensör başlıkları (`…/telemetry/sol` vb.) ve v1 tek düğüm (`…/telemetry`, `status/esp32`) kaldırıldı. Kişi sayımı
mesajları değişmedi.

Düğüm yazılımı ve kendi şema belgesi (`MQTT_SEMA.md`) arkadaşımızın paketindedir. Pakette gerçek Wi-Fi ve EMQX
şifreleri olduğu için **depoya eklenmez**. Bu belge, uygulamanın o şemadan neyi nasıl kullandığını anlatır.

## Düğümler ve sensörler

| Düğüm | Konu adı | EMQX kullanıcısı | Sensörler | Uygulamada |
| --- | --- | --- | --- | --- |
| **Sol** (pencere duvarı) | `sol-01` | `aeroclass-sol` | MQ-135, DS18B20 (ısı), BH1750, INMP441, MC-38 ×2 | CO₂, Isı, ışık, ses, Pencere 1–2 |
| **Orta** (tavan kliması) | `orta-01` | `aeroclass-orta` | DHT11, DS18B20 (menfez, klima kanalında) | Sıcaklık, nem, Menfez, havalandırma önerisi |
| **Sağ** (karşı duvar) | `sag-01` | `aeroclass-sag` | MQ-135, DHT11, BH1750, INMP441 | CO₂, sıcaklık, nem, ışık, ses |

Konu adında Türkçe karakter yoktur (`sag-01`). Uygulama `sag`, `SAĞ`, `aeroclass-sag` gibi yazımları da tanır.

## Başlıklar

| Başlık | Yayımlayan | Retain | Sıklık | Uygulamada |
| --- | --- | --- | --- | --- |
| `<kök>/<düğüm>/telemetri` | Düğüm | Hayır | Değer değişince + **10 sn**'de bir | Ölçümler (düğümün tam durumu) |
| `<kök>/<düğüm>/durum` | Düğüm (LWT) | **Evet** | Bağlanınca / kopunca | Çevrimiçi / çevrimdışı, FW, IP |
| `<kök>/<düğüm>/saglik` | Düğüm | **Evet** | Sensör durumu değişince | Arızalı sensör ve nedeni |
| `<kök>/<düğüm>/olay` · `ozet` | Düğüm | Hayır | Olay anında / dakikada bir | Yalnızca **Veri akışı** ekranı |
| `aeroclass/sinif-101/occupancy` | Kişi sayım servisi | Hayır | Sayı değişince; değilse 5 sn'de bir | Kişi sayısı |
| `aeroclass/sinif-101/status/vision` | Kişi sayım servisi (LWT) | **Evet** | Bağlanınca / kopunca | Kamera ve servis durumu |
| `aeroclass/sinif-101/cmd/vision` | Mobil uygulama / web paneli | **Evet** | Kullanıcı değiştirdikçe | Sayımı duraklat / sürdür |
| `<kök>/sinif/doluluk` | Kişi sayım servisi **ya da** sınıf PC'si (`aeroclass_pc.py`) | **Evet** | Durum değişince + dakikada bir | Kullanılmaz (düğümler okur) |
| `aeroclass/sinif-101/report/day` · `lessons` · `week` | Kayıt servisi | **Evet** | 5 dk'da bir + ders bitince | **Analiz › Raporlar** |
| `aeroclass/sinif-101/status/recorder` | Kayıt servisi (LWT) | **Evet** | Rapor yayımlandıkça / kopunca | Kayıt servisi durumu |
| `aeroclass/sinif-101/analysis` | Kamera analizi programı | Hayır | 2 sn'de bir | **Kamera analizi** ekranı |
| `aeroclass/sinif-101/status/analysis` | Kamera analizi programı (LWT) | **Evet** | Bağlanınca / kopunca | Program durumu, canlı görüntü adresi |
| `aeroclass/sinif-101/roomstate` | Sınıf durumu modelleri | Hayır | 30 sn'de bir | **Analiz** ekranı, "Makine öğrenmesi: sınıf durumu" kartı |
| `aeroclass/sinif-101/status/roomstate` | Sınıf durumu modelleri (LWT) | **Evet** | Bağlanınca / kopunca | Kartın görünürlüğü, servis durumu |

Uygulama `<kök>/#` ile düğümlere, ayrıca kişi sayımının iki başlığına, kayıt servisinin `report/+` ve
`status/recorder` başlıklarına, kamera analizinin ve sınıf durumunun ikişer başlığına abone olur. Kökün altındaki diğer başlıklar (sınıf
bilgisayarının yayımladığı `sinif/…`, `kamera-01/…`, `pc-01/durum` ve `…/komut`) yok sayılır.

Kök, sınıf kimliği ve önek **Ayarlar › EMQX Cloud bağlantısı** bölümünden değiştirilebilir (mobil ve web aynı).
Mobil uygulama ve web paneli broker'a **WebSocket** (`wss://…:8084/mqtt`), düğümler ve kişi sayım servisi
**TCP + TLS** (`8883`) ile bağlanır.

## `telemetri`

Her mesaj düğümün **tam durumudur**. `null` "ölçüm yok" demektir (sensör arızalı ya da MQ-135 ısınıyor). Uygulama
önceki değeri taşımaz; o düğümün o ölçümü boş kalır ve sınıf değeri diğer düğümlerden hesaplanır.

```json
{"ts":1797012908,"sira":35,"sinif":"d101","dugum":"sol-01","rol":"sol","gonderim":"kalp",
 "dis_sicaklik_c":22.6,"isik_lux":320,
 "ses":{"db_spl_tahmini":50,"etkinlik":"ders"},
 "hava":{"eco2_ppm":812,"isinma_tamam":true,"kalibrasyon_gerekli":false,"kirlilik_orani":1.9},
 "pencere_1_acik":false,"pencere_2_acik":true,
 "uyarilar":[],"arizalar":[],"rssi":-58,"calisma_s":252}
```

Uygulamanın okuduğu alanlar (diğerleri yok sayılır):

| Yazılımdaki alan | Uygulamada | Düğüm | Not |
| --- | --- | --- | --- |
| `ic.sicaklik_c`, `ic.nem_yuzde` | Sıcaklık, nem | Orta, Sağ | DHT11 |
| `dis_sicaklik_c` | **Isı** | Sol | DS18B20, sınıfın içindeki termometre (adı yazılımda "dış" kalmıştır) |
| `menfez_sicaklik_c` | **Menfez** | Orta | DS18B20, tavan kliması kanalı |
| `hava.eco2_ppm` | CO₂ (tahmini) | Sol, Sağ | MQ-135; ısınırken `null` |
| `hava.isinma_tamam` | Isınma durumu | Sol, Sağ | `false` iken "sensör ısınıyor" |
| `hava.kalibrasyon_gerekli` | "Kalibre edilmeli" uyarısı | Sol, Sağ | |
| `hava.kirlilik_orani` | Saklanır | Sol, Sağ | |
| `ses.db_spl_tahmini`, `ses.etkinlik` | Ses (dB), sınıf etkinliği | Sol, Sağ | INMP441 |
| `isik_lux` | Işık | Sol, Sağ | BH1750 |
| `pencere_1_acik`, `pencere_2_acik` | Pencere 1, Pencere 2 | Sol | MC-38 |
| `konfor.hissedilen_c` | Hissedilen sıcaklık | Orta, Sağ | |
| `sinif_durumu.havalandirma` | Pencere önerisi | Orta | `gerek_yok`, `pencere_acin`, `kisa_sure_acin`, `havalandiriliyor`, `kapiyi_da_acin`, `kapatilabilir`, `veri_yok` |
| `arizalar` | Arızalı sensörler | Hepsi | `saglik` gelmediyse kullanılır |
| `rssi`, `calisma_s` | Wi-Fi sinyali, çalışma süresi | Hepsi | `rssi: 0` = bağlı değil, gösterilmez |
| `ts` | Ölçüm zamanı | Hepsi | `0` = saat ayarsız; alındığı an kullanılır |

`sinif_durumu.eco2_ppm` gibi Orta düğümün sınıf özetindeki değerler başka düğümlerin kopyasıdır; ölçüm olarak
sayılmaz.

**Doğrulama:** Bir alan yanlış tipte ya da imkânsız aralıktaysa (ör. `ic.sicaklik_c: 300`) yalnızca o alan atılır;
mesajın geri kalanı kullanılır. JSON nesnesi olmayan mesaj **Veri akışı** ekranında "Şemaya uymuyor" görünür.

### Birleştirme

Uygulama ve panel her düğümün son mesajını ayrı tutar ve **son 30 saniyede veri gönderen** düğümleri birleştirir:

| Ölçüm | Kural | Neden |
| --- | --- | --- |
| Sıcaklık, nem, ışık, ısı, menfez, hissedilen | Ortalama | Sınıfın genel durumu |
| Ses | En yüksek (etkinlik de o düğümden) | Gürültülü köşe sınıfı rahatsız eder |
| CO₂ | En yüksek (ısınmakta olan sensör hariç) | En havasız bölge esas alınır |
| Pencereler | Düğüm sırasıyla; biri açıksa "açık" | |
| Kalibrasyon uyarısı | Herhangi bir düğüm isterse | |

Ölçüm ekranlarında her düğümün değeri ayrıca görülür (Grafikler › **Düğümler**).

**Klima durumu:** menfez − sınıf (ısı, yoksa sıcaklık) farkı ≥ 3 °C ise *ısıtıyor*, ≤ −3 °C ise *soğutuyor*, arada
*kapalı* kabul edilir.

## `durum` ve `saglik`

```json
{"durum":"cevrimici","rol":"sol","fw":"0.6.0","ip":"192.168.137.41","baglanti":"bulut"}
{"durum":"cevrimdisi"}
{"ts":1797012908,"dugum":"sol-01","sensorler":{"mq135":"ok","ds18b20":"ok","bh1750":"bulunamadi","inmp441":"ok"}}
```

`durum` retained'dir; düğüm koparsa broker LWT olarak `{"durum":"cevrimdisi"}` yayımlar. `baglanti: "yerel"`
düğümün sınıf bilgisayarındaki yedek broker'a bağlandığını gösterir (düğüm listesinde "yerel broker").

`saglik` her sensör için `ok` ya da bir arıza kodu taşır. Uygulama arızalı sensörü düğüm listesinde ve
"<Düğüm> düğümde sensör arızası" önerisinde gösterir:

| Kod | Gösterilen | Kod | Gösterilen |
| --- | --- | --- | --- |
| `bulunamadi` | bulunamadı | `aralik_disi` | imkânsız değer |
| `okunamiyor` | okunamıyor | `donmus` | değer donmuş |
| `adc_tavanda` | sinyal tavanda | `sinyal_yok` | sinyal yok |
| `adc_tabanda` | sinyal yok (0 V) | | |

Uygulama ayrıca 30 saniye boyunca veri gelmeyen düğümü çevrimdışı kabul eder.

**MQ-135 kalibrasyonu:** `kalibrasyon_gerekli: true` gelirse uygulama "Hava kalitesi sensörü kalibre edilmeli"
önerisini gösterir. Kalibrasyon düğümde yapılır: düğüm temiz dış havaya yakınken Arduino Seri Monitör'den
`kalibre` yazılır (ya da yazılımın `…/komut` başlığına `{"islem":"mq135_kalibre"}`). Ayar düğümde kalıcı saklanır.

## `occupancy`

```json
{ "v": 1, "ts": 1764590000, "count": 17, "confidence": 0.82, "fps": 4.0, "source": "tapo-c200", "lowLight": false, "capacity": 30 }
```

| Alan | Tip | Açıklama |
| --- | --- | --- |
| `count` | tamsayı (0–500) | Kişi sayısı (son 1,5 saniyenin medyanı; tek karelik titremeleri süzer) — **zorunlu** |
| `confidence` | 0–1 | Tespitlerin ortalama güven skoru. Karede kimse yoksa **gönderilmez**. |
| `fps` | sayı | Görüntü işleme hızı (kare/sn) |
| `source` | metin | Kamera kimliği |
| `lowLight` | mantıksal | Kamera gece görüşünde (kızılötesi) ya da ortam çok karanlık; sayım güvenilirliği düşük |
| `capacity` | tamsayı (1–500), isteğe bağlı | Sınıf kapasitesi; servisin `.env` dosyasındaki `ROOM_CAPACITY`. Uygulamalarda gösterilmez ve ayarlanmaz, yalnızca "Kapasite aşıldı" uyarısında kullanılır. Gelmezse 30 varsayılır. |

**Sıklık:** Sayı değiştiği anda gönderilir (uçtan uca ~1–1,5 sn). Sayı aynı kaldıkça 5 sn'de bir tekrar gönderilir
("servis hâlâ çalışıyor" sinyali). Böylece sayı anında güncellenir, broker trafiği de sabit 2 sn aralığa göre azalır.

Servis bu mesajı yalnızca kameradan **taze** görüntü gelirken gönderir. Kamera koptuğunda veya akış 5 sn'den uzun
donduğunda yayın durur ve `status/vision` içindeki `camera` alanı `no_signal` olur.

## `sinif/doluluk` (düğümler için)

Düğüm yazılımı (FW 0.6) sınıfın boş olup olmadığını bu başlıktan okur: `durum` `"bos"` ve ortam ışığı 500 lx'in
üstündeyse düğüm "lambalar kapatılabilir" önerisini verir. Düğümler yalnızca `durum` alanına bakar ve değeri
**5 dakika** taze sayar. Biçim düğüm yazılımının `MQTT_SEMA.md` belgesindekiyle aynıdır:

```json
{ "ts": 1797013000, "durum": "ders", "oylar": { "kamera": "dolu" }, "kisi_sayisi": 23, "kaynak": "kamera-servisi" }
```

| Alan | Açıklama |
| --- | --- |
| `durum` | `bos` · `ders` · `teneffus` · `bilinmiyor`. Kişi sayım servisi `teneffus` göndermez. |
| `oylar.kamera` | `dolu` / `bos`. Sınıf PC'si programı ayrıca `ses` ve `co2` oyu ekler. |
| `kisi_sayisi` | Son kişi sayısı. `bilinmiyor` iken gönderilmez. |
| `kaynak` | `kamera-servisi`: mesaj bu depodaki kişi sayım servisinden. Düğümler okumaz. |

Kişi sayım servisinin kararı:

- Kamerada en az bir kişi → `ders` (hemen).
- **30 sn** kesintisiz 0 kişi → `bos`. Arada biri görünürse süre baştan başlar; oturan birini birkaç kare kaçırmak
  ışık önerisini tetiklemez. Servis yeni açıldığında ilk karar bu 30 sn dolunca verilir.
- Kamera görüntü vermiyor ya da sayım uygulamadan duraklatıldı → `bilinmiyor` (hemen).
- Servis düzgün kapanırken son kararın yerine `bilinmiyor` yazar; broker'da eski bir `bos` kalmaz. Servis çökerse
  (elektrik kesintisi) son karar retained kalır; düğüm yeniden bağlanırsa onu 5 dk taze sayabilir.
- Durum değişince hemen, kişi sayısı değişince en sık 10 sn'de bir, değişmezse dakikada bir yayımlanır.

**İki yayıncı:** Arkadaşın düğüm paketindeki sınıf PC'si programı (`aeroclass_pc.py`, E12 doluluk füzyonu) da bu
başlığa yazar. Kişi sayım servisi başlığı dinler; son 3 dakikada `kaynak` alanı kendisinin olmayan bir mesaj görürse
o başlığa yazmayı bırakır ve günlüğe bir uyarı yazar. İki program aynı anda kararı birbirinin üstüne yazmaz.
Yayını tamamen kapatmak için `vision/.env` içinde `SENSOR_ROOT=0`.

Uygulama ve web paneli bu başlığı okumaz; kişi sayısını `occupancy`'den alır.

## `status/vision`

```json
{ "online": true, "fw": "yolo11s-960", "camera": "ok", "paused": false, "roi": true,
  "preview": { "url": "http://192.168.1.20:8090", "token": "…" } }
```

`camera` alanının değerleri:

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

Kamera `no_signal` iken kişi sayım servisine 30 saniye kuralı uygulanmaz (servis bilerek sayı göndermiyordur; gerçekten çökerse LWT gelir). Kişi sayısının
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

## `report/…` ve `status/recorder` (kayıt servisi)

Kayıt servisi kişi sayım servisiyle birlikte sınıf bilgisayarında çalışır (`vision/aeroclass_vision/recorder.py`).
Düğümlerin telemetrisini ve kişi sayısını dinler, **dakikalık ortalamaları SQLite veritabanına** yazar
(`vision/data/aeroclass.db`; görüntü değil, yalnızca sayılar) ve raporları bu veritabanından hesaplayıp retained
yayımlar. Dakikalık birleştirme uygulamadaki ile aynıdır (CO₂ ve gürültü en yüksek düğüm, diğerleri ortalama).
Tüm zamanlar **epoch ms**'dir.

| Başlık | İçerik |
| --- | --- |
| `report/day` | Bugünün karnesi: `minutes`, `metrics` (her ölçüm için `avg`/`min`/`max`/`in_range_pct`), `occupancy`, `ventilation`, `energy`, `score`, `grade` (`{letter,label}`, A ≥ 85 · B ≥ 70 · C ≥ 55 · D ≥ 40 · F), `lessons` (kısa), `violations`, `highlights` |
| `report/lessons` | Bugünün dersleri (en çok 10): her biri karnedeki alanlar + `start`, `end`, `duration_min`, `violations`, `highlights`, `ongoing` |
| `report/week` | Son 7 gün (`days[]`: `date`, `minutes`, `score`, `grade`, `co2_in_range_pct`, `lessons`, `kwh`, `people_max`) ve doluluk çizelgesi (`schedule`: hafta günü × saat ortalama kişi, `busiest`) |
| `status/recorder` | `{"online":true,"fw":"kayit-1.0","minutes":2850,"since":…,"generated":…}`; LWT `{"online":false}` |

```json
{ "v": 1, "generated": 1797000000000, "date": "2026-12-11", "day_start": 1796936400000, "minutes": 570,
  "score": 91.5, "grade": { "letter": "A", "label": "Çok iyi" },
  "violations": [{ "metric": "co2", "label": "Hava kalitesi (CO₂)", "unit": "ppm", "start": …, "end": …,
                   "minutes": 29, "peak": 1353, "peak_t": …, "severity": "serious" }],
  "highlights": ["CO₂ ortalama 875 ppm, en yüksek 1.635 ppm; eşik altında geçen süre %66.", "…"] }
```

- **Ders tespiti:** en az 3 kişinin 15 dakikadan uzun bulunduğu aralık (5 dakikaya kadar boşluklar birleştirilir).
  Kamera yoksa düğümlerin ses etkinliği (`ders`/`hareketli`) kullanılır.
- **Eşik ihlali:** en az 2 dakika süren aşım. Işık yalnızca sınıfta biri varken değerlendirilir.
- Rapor 5 dakikada bir, ders bitince ve servis kapanırken yeniden yayımlanır. Gün boyunca kayıt yoksa `report/day`
  yalnızca `date`, `day_start` ve `minutes: 0` içerir.
- Uygulama alanları esnek okur: bilinmeyen alan yok sayılır, bozuk alan raporun geri kalanını bozmaz.

## `analysis` ve `status/analysis` (kamera analizi)

Makine Öğrenmesi projesinin canlı programı (`aeroclass-ml` deposu) aynı kamerayı izler: kişileri YOLO26 ile bulur,
yüzleri okuyup altı ifadeyi (CNN, transfer öğrenme), yorgunluğu (yüz noktaları + SVM/RF) ve dikkat durumunu
tahmin eder. `--aeroclass <vision/.env>` ile başlatılınca kişi sayım servisinin broker ayarlarını kullanır ve iki
saniyede bir **yalnızca sınıfın özetini** yazar. Kişi bazlı sonuç, görüntü ya da yüz gönderilmez. Uygulamada
**Panel › Kamera analizi** satırından ve **Kişi sayımı** ekranından açılan **Kamera analizi** ekranında gösterilir.

```json
{ "v": 1, "ts": 1797013000, "people": 3, "faces": 2, "measured": 2,
  "states": { "focused": 0.5, "distracted": 0.5, "sleepy": 0.0 },
  "expressions": { "happy": 0.36, "neutral": 0.45, "surprised": 0.07, "sad": 0.03, "angry": 0.03, "disgusted": 0.05 },
  "fatigue": 0.21, "learning": { "people": 1, "seconds": 40 }, "fps": 29.8 }
```

| Alan | Açıklama |
| --- | --- |
| `people` | Kameradaki kişi (son 2 sn'nin medyanı) — **zorunlu** |
| `faces` | Yüzü okunabilen kişi (yaklaşık 4–5 m'den yakın, yüz en az 48 piksel) — **zorunlu** |
| `measured` | Durumu ölçülebilen kişi (yaklaşık 15 sn yüz ölçümü gerekir) — **zorunlu** |
| `states` | `measured` kişilerdeki oranlar: odaklanmış, dikkati dağınık, uykulu. Toplamı 1. Kimse ölçülmüyorsa gönderilmez. |
| `expressions` | Yüzü okunan kişilerin ifade olasılıklarının ortalaması: mutlu, nötr, şaşkın (korkmuş dahil), üzgün, kızgın, iğrenmiş. Toplamı 1. |
| `fatigue` | Ortalama yorgunluk olasılığı (0–1). Kişinin ilk dakikadaki normali öğrenilmeden gönderilmez. |
| `learning` | Normali öğrenilen kişi sayısı ve en kısa kalan süre (sn); bu sürede uykululuk söylenmez |
| `lowLight` | Işığın göz kırpmalarını seçmeye yetmediği kişi sayısı |
| `reason` | Tek kişi ölçülürken kararın nedeni: `phone`, `looking_away`, `movement`, `eyes` |
| `fps` | İşlenen kare hızı |

Biçimi bozuk isteğe bağlı bir alan yalnızca kendisi yok sayılır. 10 saniyeden eski özet gösterilmez.

`status/analysis` retained'dir; program kapanınca (ya da LWT ile) `{"online": false}` olur:

```json
{ "online": true, "fw": "aeroclass-ml-1", "models": { "people": "yolo26x", "expression": "clip_vit_l_kdef_kucuk + …" },
  "preview": { "url": "http://192.168.137.1:8091", "token": "…" } }
```

`preview`, kişi sayımındaki canlı görüntüyle aynı yoldur: görüntü broker'dan geçmez, telefon aynı ağdaysa
bilgisayardan (`/view?token=…`, `/stream.mjpg?token=…`, varsayılan port **8091**) çeker. Görüntüde her kişinin köşeleri
durumunun renginde çizilir, altında durumu, ifadesi ve yorgunluğu yazar. Anahtar her açılışta yeniden üretilir.

## `roomstate` ve `status/roomstate` (sınıf durumu)

Makine Öğrenmesi projesinde Hüseyin'in üç modeli: klima açık mı (Extra Trees), sıcaklık sensörü sağlam mı (One-Class
SVM), sınıfın genel durumu ne (K-means). `aeroclass-ml` programı `--aeroclass <vision/.env>` ile başlayınca çalışır:
düğümlerin `telemetri` mesajlarını, kişi sayısını (`occupancy` ya da `analysis`) ve dış havayı (Open-Meteo) dinler,
son 70 dakikayı 10 dakikalık ortalamalara çevirir. Geçmişi kayıt servisinin veritabanından yalnızca okuyarak tamamlar.

| Modelin girdisi | Kaynak |
| --- | --- |
| Ana sıcaklık | Sol DS18B20 (`dis_sicaklik_c`: adı "dış" olsa da sınıfın içini ölçer) |
| Yedek sıcaklık | Orta ve Sağ DHT11 (ikisi de varsa ortalama) |
| Nem | Orta DHT11, yoksa Sağ |
| Dış sıcaklık ve nem | Open-Meteo; konum `vision/.env` içindeki `SINIF_KONUM` (0,1 dereceye yuvarlanıp gönderilir) |

```json
{ "v": 1, "ts": 1797013000, "ready": true, "at": 1797012600, "inHours": true, "people": 25, "temp": 21.4, "hum": 46,
  "outTemp": 6.2, "sensor": { "ok": true }, "ac": { "state": "on", "p": 0.94 }, "room": "full_cool" }
```

| Alan | Açıklama |
| --- | --- |
| `ready` | Yeterli ölçüm var mı — **zorunlu**. `false` ise yalnızca `missing` ve `steps` gelir. |
| `missing` | Eksik girdiler: `temp`, `hum`, `backup`, `people`, `weather` |
| `steps` | Ana sıcaklığın dolu 10 dakikalık adımı (`have`) ve gereken (`need` = 7) |
| `at`, `inHours` | Sonucun ait olduğu an; modellerin eğitildiği saatlerde mi (hafta içi 08.00–18.00) |
| `sensor` | `ok`; değilse `fault`: `jump` (ani sıçrama), `stuck` (sınıf ısınıp soğurken 1 saat aynı değer), `mismatch` (yedekle uyumsuz) |
| `ac` | `state`: `on`, `off`, `uncertain` (olasılık 0,35–0,65); `p`: açık olma olasılığı |
| `room` | `full_warming`, `full_mild`, `full_cool`, `empty_mild`, `empty_cool`, `empty_cold`, `empty_cooling` |

Sensör arızalıyken `ac` ve `room` gönderilmez: ikisi de o sıcaklığa dayanır. Üç dakikadan eski sonuç gösterilmez.
Bu klima tahmini, uygulamanın menfez sıcaklığından hesapladığı klima durumundan bağımsızdır; ortam skorunu ve önerileri
etkilemez. `status/roomstate` retained'dir: `{"online": true, "fw": "aeroclass-ml-1"}`, kapanınca `{"online": false}`.

**Ortam senaryosu (sunum).** Sınıfta sensör sonucu yokken bilgisayardaki panelde bir senaryo açıksa aynı başlıktan o anın
sonucu gider. Uygulama bunu `scenario` alanından anlar ve "Senaryo" etiketiyle gösterir; ölçüm gibi göstermez.
Gerçek sensör sonucu varsa senaryo gönderilmez. Panel kapandıktan en çok 2 dakika sonra senaryo yayını durur.

```json
{ "v": 1, "ts": 1797013000, "ready": true, "scenario": { "name": "Dolu sınıf, klima çalışıyor", "time": "14:00", "live": true },
  "people": 4, "temp": 25.4, "hum": 45, "outTemp": 18.2, "sensor": { "ok": true }, "ac": { "state": "on", "p": 0.9 }, "room": "full_mild" }
```

| Alan | Açıklama |
| --- | --- |
| `scenario` | `name`, `time` (senaryonun saati), `live`: kişi sayısı canlı kameradan mı |
| `co2`, `sensorPeople` | Senaryodaki CO₂ (ppm); sensörlerden tahmin edilen kişi sayısı |
| `extra` | Ekip modellerinin sonuçları: en çok 6 `[ad, değer]` çifti |

Senaryoda yalnızca çalışan modellerin alanları bulunur; `sensor`, `ac` ve `room` olmayabilir.

## Elle deneme

Mosquitto istemci araçlarıyla EMQX Cloud'a bağlanılır (`emqxsl-ca.crt` EMQX konsolundan indirilir). Şifreler belgeye
ve depoya yazılmaz:

```bash
# Tüm mesajları izle
mosquitto_sub -h <adres>.emqxsl.com -p 8883 --cafile emqxsl-ca.crt -u <kullanıcı> -P <şifre> \
  -t 'aeroforge/aeroclass/d101/#' -t 'aeroclass/#' -v
```

Proje içindeki simülatör üç düğümü (FW 0.6 şemasıyla) ve kamerayı birlikte taklit eder (mobil klasöründe):

```bash
npm run simulate -- --url mqtts://<adres>.emqxsl.com:8883 --username <kullanıcı> --password <şifre> --root aeroforge/aeroclass/deneme
```

Gerçek düğümler çalışırken simülatörü aynı köke yayınlatmayın; `--root` ile ayrı bir kök verip uygulamada
**Sensör konu kökü** alanını aynı değere çevirin. `--scenario sensor-fault` gibi senaryolar da seçilebilir.
