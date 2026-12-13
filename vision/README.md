# AeroClass — kişi sayım servisi

Tapo C200 kameranın RTSP akışını okur, YOLO11 ile kişileri sayar ve sonucu MQTT ile yayımlar.
Görüntüler yalnızca bellekte anlık işlenir; diske yazılmaz, broker'a ve buluta gönderilmez. MQTT'ye yalnızca kişi
sayısı ve durum gider. Uygulamadaki canlı görüntü yalnızca yerel ağda, anahtarla ve biri izlerken üretilir
([aşağıda](#uygulamada-canlı-görüntü)).

Devreye alma planı: [docs/KAMERA_PLANI.md](../docs/KAMERA_PLANI.md) · Sözleşme: [docs/MQTT_SOZLESMESI.md](../docs/MQTT_SOZLESMESI.md)

## Kurulum

Python 3.10 veya üstü gerekir.

```bash
cd vision
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env               # Windows: copy .env.example .env  →  RTSP_URL ve MQTT_HOST'u düzenleyin
```

## Kullanım sırası

| Adım | Komut | Ne işe yarar |
| --- | --- | --- |
| 1. Kamerayı test et | `python -m tools.check_camera --both` | Ağ, portlar, akış, çözünürlük, kare hızı, donma, gece görüşü. Sorunu Türkçe açıklar. |
| 2. Önizleme | `python person_counter.py --show --no-mqtt` | Tespitleri pencerede görün (broker gerekmez). `q` ile çıkış. |
| 3. Bölge çiz | `python -m tools.roi_picker --write` | Sınıfın oturma alanını fareyle çizin; koridor sayılmaz. |
| 4. Broker'ı test et | `python -m tools.check_mqtt` | Adres, port, şifreli bağlantı (TLS), oturum ve mesaj gidiş-dönüşünü adım adım dener (kamera gerekmez). |
| 5. Çalıştır | `python person_counter.py` | Sayıları MQTT'ye yayımlar. |
| 6. Doğruluğu ölç | `python -m tools.capture_samples --onay …` → `python -m tools.evaluate` | Faz 4: model/çözünürlük seçimi. **Görüntü kaydeder, onay gerekir.** |

Kamera olmadan deneme: `python person_counter.py --source sinif.mp4 --show --no-mqtt`

Sürekli çalıştırma: Windows'ta `scripts\baslat-windows.bat` (çökerse yeniden başlatır), Linux'ta
`scripts/aeroclass-vision.service` (systemd).

Bilgisayar açılınca kendiliğinden başlasın: `scripts\otomatik-baslat-ac.bat` dosyasına çift tıklayın (Başlangıç
klasörüne kısayol koyar, yönetici izni gerekmez). Geri almak için `scripts\otomatik-baslat-kapat.bat`. Servis
oturum açılınca başlar; bilgisayarın **uyku moduna geçmemesi** gerekir (Ayarlar › Sistem › Güç › Uyku: Hiçbir zaman).

## Yayımlanan mesajlar

```text
aeroclass/sinif-101/occupancy       {"v":1,"ts":…,"count":17,"confidence":0.82,"fps":4.0,"source":"tapo-c200","lowLight":false}
                                    (sayı değişince hemen; değişmezse 5 sn'de bir)
aeroclass/sinif-101/status/vision   {"online":true,"fw":"yolo11s-960","camera":"ok","paused":false,"roi":true,
                                     "preview":{"url":"http://192.168.1.20:8090","token":"…"}}   (retained; LWT: {"online":false})
aeroforge/aeroclass/d101/sinif/doluluk
                                    {"ts":…,"durum":"ders","oylar":{"kamera":"dolu"},"kisi_sayisi":17,"kaynak":"kamera-servisi"}
                                    (retained; sensör düğümleri için; durum değişince + dakikada bir)
```

Dinlenen komut:

```text
aeroclass/sinif-101/cmd/vision      {"v":1,"paused":true}      (retained; uygulamadaki "Kamera ile kişi sayımı" anahtarı)
```

- `camera`: `connecting` (ilk bağlantı) · `ok` · `no_signal` (kamera kapalı, ağ koptu, akış donmuş).
  `ok` değilken **sayı yayımlanmaz**; uygulama eski sayıyı canlıymış gibi göstermez.
- `lowLight`: kamera gece görüşüne (siyah-beyaz) geçti ya da ortam çok karanlık. Sayım güvenilirliği düşer.
- `confidence`: karede kimse yoksa gönderilmez.
- `paused`: sayım uygulamadan duraklatıldı; kareler işlenmez, sayı yayımlanmaz. Önizleme penceresi de görüntü yerine
  "SAYIM DURAKLATILDI" yazısı gösterir. Tercih broker'da saklanır, servis yeniden başlasa da korunur.
- `roi`: sayım alanı çizilmiş mi (`ROI` ayarı).
- `preview`: uygulamadaki canlı görüntünün yerel adresi ve erişim anahtarı (aşağıda).
- `sinif/doluluk`: sensör düğümleri (FW 0.6) sınıfın boş olup olmadığını buradan okur ve boş, aydınlık sınıfta
  "lambalar kapatılabilir" der. `ders` = kamerada biri var; `bos` = 30 sn kesintisiz 0 kişi; `bilinmiyor` = görüntü
  yok ya da sayım duraklatıldı. Düğüm paketindeki sınıf PC'si programı (`aeroclass_pc.py`) aynı başlığa yazıyorsa
  servis geri çekilir ve günlüğe bir uyarı yazar. Ayrıntı: [MQTT sözleşmesi](../docs/MQTT_SOZLESMESI.md).

## Veritabanı ve raporlar (kayıt servisi)

Kişi sayım servisi çalışırken **kayıt servisi** de kendiliğinden başlar. Düğümlerin ölçümlerini ve kişi sayısını
dinler, dakikalık ortalamaları `data/aeroclass.db` (SQLite) dosyasına yazar ve raporları yayımlar:

```text
aeroclass/sinif-101/report/day       günlük karne (A–F), ölçüm özetleri, ihlaller, öne çıkanlar   (retained, 5 dk'da bir)
aeroclass/sinif-101/report/lessons   bugünün dersleri (başı/sonu otomatik bulunur)               (retained)
aeroclass/sinif-101/report/week      son 7 gün + doluluk çizelgesi                              (retained)
aeroclass/sinif-101/status/recorder  {"online":true,"minutes":…}                                 (retained; LWT)
```

Veritabanında **görüntü yoktur**, yalnızca sayılar vardır. Ham mesajlar 14 gün, dakikalık veriler süresiz tutulur.
Kayıt servisi hata verirse kişi sayımı etkilenmez (yalnızca günlüğe yazılır).

Kamerasız da çalıştırılabilir, ve rapor/CSV komut satırından alınabilir:

```bash
python -m aeroclass_vision.recorder                       # yalnızca kayıt servisi
python -m aeroclass_vision.recorder rapor                 # bugünün karnesi (terminale)
python -m aeroclass_vision.recorder rapor --tarih 2026-12-11
python -m aeroclass_vision.recorder csv --gun 7 --cikti olcumler.csv   # Excel'de açılır
```

`RECORD_DB` ayarı dosyanın yerini belirler; `RECORD_DB=0` kaydı kapatır.

## Uygulamada canlı görüntü

Servis, çalıştığı bilgisayarda küçük bir görüntü sunucusu açar (`PREVIEW_PORT`, varsayılan 8090). Uygulamada
**Ayarlar › Kamera ve kişi sayımı › Canlı görüntüyü aç** dendiğinde telefon görüntüyü doğrudan bu bilgisayardan
çeker; tespit kutuları, sayım alanı ve sayı görüntünün üstüne çizilidir.

- Görüntü broker'dan ve buluttan **geçmez**. EMQX'e yalnızca adres ve anahtar yazılır (TLS ile şifreli).
- Telefon ile bilgisayar **aynı Wi-Fi'de** olmalı. Mobil veride görüntü açılmaz (sayı yine gelir).
- Anahtarsız istek reddedilir (403). Anahtar her başlangıçta değişir. En fazla 3 kişi aynı anda izler.
- Görüntü yalnızca biri izlerken üretilir; sayım duraklatılınca görüntü de durur.
- İlk çalıştırmada **Windows Güvenlik Duvarı** "Python" için izin sorar: **Özel ağlar** işaretli, Ortak ağlar
  işaretsiz olarak izin verin. Yanlışlıkla reddettiyseniz: Denetim Masası › Windows Defender Güvenlik Duvarı ›
  Bir uygulamaya izin ver › python.exe › Özel.
- İsteğe bağlı: `PREVIEW_BLUR_FACES=1` kişilerin baş bölgesini bulanıklaştırır. Kapatmak için `PREVIEW_PORT=0`.
- Terminalde `Önizleme: http://192.168.…:8090` satırı görünür; anahtar güvenlik için yazdırılmaz. Bilgisayarın
  tarayıcısından denemek isterseniz `.env`'de `PREVIEW_TOKEN=` satırına kendi anahtarınızı (en az 8 harf/rakam) yazıp
  `http://localhost:8090/view?token=<anahtar>` adresini açın.

## Nasıl çalışır

```mermaid
flowchart LR
  CAM[Tapo C200] -- RTSP/TCP --> RD[Okuma iş parçacığı<br/>en son kare + zaman damgası]
  RD --> G{Kare ≤ 5 sn taze mi?}
  G -- evet --> D[YOLO, saniyede 4 kare] --> R[ROI: ayak noktası] --> M[Son 1,5 sn medyanı] --> C{Sayı değişti mi<br/>ya da 5 sn geçti mi?} --> Q[(MQTT)]
  D -. biri izlerken .-> P[Yerel görüntü sunucusu<br/>:8090, anahtarlı] -. aynı Wi-Fi .-> APP[Telefon]
  G -- hayır --> S[camera: no_signal] --> Q
```

| Modül | Görev |
| --- | --- |
| `aeroclass_vision/capture.py` | Akışı okur, yalnızca son kareyi tutar; zaman aşımları ve yeniden bağlanma |
| `aeroclass_vision/detector.py` | YOLO kişi tespiti + ROI süzgeci (servis ve değerlendirme aynı kodu kullanır) |
| `aeroclass_vision/counting.py` | Saf mantık: ROI, zaman penceresi, ışık analizi, mesaj biçimleri |
| `aeroclass_vision/mqtt_link.py` | MQTT, retained durum, LWT |
| `aeroclass_vision/service.py` | Ana döngü, kamera durumu, önizleme penceresi |
| `aeroclass_vision/render.py` | Tespitleri, sayım alanını ve bilgileri kareye çizer (pencere ve canlı görüntü ortak) |
| `aeroclass_vision/stream.py` | Uygulama için yerel, anahtarlı MJPEG görüntü sunucusu |
| `tools/` | Kamera testi, broker testi, ROI çizimi, örnek toplama, doğruluk ölçümü |

## Ayarlar

Tüm ayarlar `.env.example` içinde açıklanmıştır. En önemlileri:

| Ayar | Varsayılan | Not |
| --- | --- | --- |
| `MQTT_HOST` / `MQTT_PORT` / `MQTT_TLS` / `MQTT_CA_FILE` | `localhost` / `1883` / `auto` / boş | EMQX Cloud: konsoldaki adres, `8883`, CA dosyası; bkz. [docs/EMQX_CLOUD.md](../docs/EMQX_CLOUD.md) |
| `RTSP_URL` | — | `/stream1` (1920×1080) veya `/stream2` (bu kamerada 1280×720) |
| `MODEL` / `IMGSZ` | `yolo11s.pt` / `960` | Çok zayıf bilgisayarda `yolo11n.pt`; uzaktaki kişiler küçük kalıyorsa `IMGSZ=1280` |
| `TARGET_FPS` | `4` | Sayı ~1 sn içinde güncellenir. Terminaldeki hız bunun altında kalıyorsa `2` |
| `SMOOTHING_SECONDS` | `1.5` | Medyan penceresi; sayı oynaksa `2`–`3` yapın (büyüdükçe tepki yavaşlar) |
| `PUBLISH_INTERVAL` | `5` | Sayı değişince hemen gönderilir; değişmezse bu aralıkla tekrarlanır |
| `PREVIEW_PORT` | `8090` | Uygulamadaki canlı görüntü; `0` = kapalı |
| `ROI` | boş | `tools.roi_picker` ile çizin |
| `SENSOR_ROOT` | `aeroforge/aeroclass/d101` | Düğümlere sınıf durumu (`<kök>/sinif/doluluk`); `0` = kapalı |
| `RECORD_DB` | `data/aeroclass.db` | Kayıt servisinin veritabanı; `0` = kayıt kapalı |

## Geliştirme

```bash
pip install -r requirements-dev.txt
python -m pytest -q        # testler kamera ve YOLO gerektirmez
ruff check . && ruff format --check .
```

## Sorun giderme

| Belirti | Olası neden / çözüm |
| --- | --- |
| `RTSP portu 554: zaman aşımı` | IP yanlış ya da bilgisayar kamerayla aynı ağda değil. Telefon hotspot'u cihazları birbirinden ayırıyor olabilir. |
| `Akış açılamadı` | Kamera Hesabı kullanıcı adı/şifresi yanlış (Tapo hesabı değil), şifrede özel karakter var, adres `/stream1` ile bitmiyor. |
| Sık sık `GÖRÜNTÜ YOK` | Wi-Fi sinyali zayıf; Tapo uygulamasında canlı izleme açık; `check_camera` "en uzun boşluk" değerine bakın. |
| Arka sıradakiler sayılmıyor | `stream1` + `IMGSZ=1280`; kamerayı yükseltin; Faz 4 ölçümü. |
| Koridordan geçenler sayılıyor | `python -m tools.roi_picker --write` |
| Kamera kendi kendine dönüyor | Tapo uygulamasında **Hareket Takibi** ve **Devriye** kapatılmalı. |
| `lowLight: true` | Işıkları açın veya Tapo'da gece görüşünü **Gündüz** moduna alın. |
| Uygulamada canlı görüntü açılmıyor | Telefon bilgisayarla aynı Wi-Fi'de mi? Windows Güvenlik Duvarı python.exe'ye **Özel ağ** izni verdi mi? Okul/misafir ağları cihazları birbirinden ayırabilir (istemci yalıtımı); o zaman telefonun hotspot'una ikisini de bağlayın. |
| `Önizleme başlatılamadı (port 8090 …)` | Port başka bir programda; `.env`'de `PREVIEW_PORT=8091` yapın. |
| Önizlemedeki adres yanlış ağ kartının IP'si | VPN / sanal makine bağdaştırıcısı; `.env`'de `PREVIEW_URL=http://<bilgisayarın Wi-Fi IP'si>:8090` yazın (`ipconfig`). |
