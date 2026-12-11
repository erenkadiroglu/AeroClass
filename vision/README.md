# AeroClass — kişi sayım servisi

Tapo C200 kameranın RTSP akışını okur, YOLO11 ile kişileri sayar ve sonucu MQTT ile yayımlar.
Görüntüler yalnızca bellekte anlık işlenir; diske yazılmaz ve hiçbir yere gönderilmez. Yalnızca kişi sayısı iletilir.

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

## Yayımlanan mesajlar

```text
aeroclass/sinif-101/occupancy       {"v":1,"ts":…,"count":17,"confidence":0.82,"fps":2.0,"source":"tapo-c200","lowLight":false}
aeroclass/sinif-101/status/vision   {"online":true,"fw":"yolo11s-960","camera":"ok","paused":false,"roi":true}   (retained; LWT: {"online":false})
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

## Nasıl çalışır

```mermaid
flowchart LR
  CAM[Tapo C200] -- RTSP/TCP --> RD[Okuma iş parçacığı<br/>en son kare + zaman damgası]
  RD --> G{Kare ≤ 5 sn taze mi?}
  G -- evet --> D[YOLO, saniyede 2 kare] --> R[ROI: ayak noktası] --> M[Son 10 sn medyanı] --> Q[(MQTT)]
  G -- hayır --> S[camera: no_signal] --> Q
```

| Modül | Görev |
| --- | --- |
| `aeroclass_vision/capture.py` | Akışı okur, yalnızca son kareyi tutar; zaman aşımları ve yeniden bağlanma |
| `aeroclass_vision/detector.py` | YOLO kişi tespiti + ROI süzgeci (servis ve değerlendirme aynı kodu kullanır) |
| `aeroclass_vision/counting.py` | Saf mantık: ROI, zaman penceresi, ışık analizi, mesaj biçimleri |
| `aeroclass_vision/mqtt_link.py` | MQTT, retained durum, LWT |
| `aeroclass_vision/service.py` | Ana döngü, kamera durumu, önizleme |
| `tools/` | Kamera testi, broker testi, ROI çizimi, örnek toplama, doğruluk ölçümü |

## Ayarlar

Tüm ayarlar `.env.example` içinde açıklanmıştır. En önemlileri:

| Ayar | Varsayılan | Not |
| --- | --- | --- |
| `MQTT_HOST` / `MQTT_PORT` / `MQTT_TLS` / `MQTT_CA_FILE` | `localhost` / `1883` / `auto` / boş | EMQX Cloud: konsoldaki adres, `8883`, CA dosyası; bkz. [docs/EMQX_CLOUD.md](../docs/EMQX_CLOUD.md) |
| `RTSP_URL` | — | `/stream1` (1920×1080) veya `/stream2` (bu kamerada 1280×720) |
| `MODEL` / `IMGSZ` | `yolo11s.pt` / `960` | Çok zayıf bilgisayarda `yolo11n.pt`; uzaktaki kişiler küçük kalıyorsa `IMGSZ=1280` |
| `TARGET_FPS` | `2` | Sayım için yeterli; işlemciyi yormaz |
| `SMOOTHING_SECONDS` | `10` | Medyan penceresi; sayı oynaksa artırın |
| `ROI` | boş | `tools.roi_picker` ile çizin |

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
