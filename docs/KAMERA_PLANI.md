# Kamera ile kişi sayımı — devreye alma ve geliştirme planı

**Kapsam:** TP-Link Tapo C200 kamerayla sınıftaki kişi sayısını güvenilir biçimde ölçmek ve sonucu AeroClass
mobil uygulamasında göstermek.

**Başlangıç durumu (10.12.2026, çalışmaya başlamadan önce):**

| Bileşen | Durum |
| --- | --- |
| Kamera (Tapo C200) | Kutusunda. Kurulum, ağ ve görüntü ayarları yapılmadı. |
| Kişi sayım servisi (`vision/person_counter.py`) | Yazıldı, ancak gerçek kamerayla **hiç çalıştırılmadı**. |
| MQTT sözleşmesi (`occupancy`, `status/vision`) | Tanımlı ([MQTT_SOZLESMESI.md](MQTT_SOZLESMESI.md)). |
| Mobil uygulama | `occupancy` mesajını zaten dinliyor. Kişi sayısı krokide, grafikte ve kapasite uyarısında kullanılıyor. |

## İlerleme

| Faz | Durum | Sorumlu |
| --- | --- | --- |
| 0 — Hazırlık | ⏳ Bekliyor | **Ekip** (izin, ağ, bilgisayar) |
| 1 — Kamera kurulumu ve RTSP doğrulama | ✅ Bağlantı doğrulandı (10.12.2026) | stream1 1920×1080 ~17 kare/sn, stream2 1280×720; en uzun boşluk ≤ 122 ms; RTSP ve ONVIF açık. Ayar listesinin kontrolü bekliyor. |
| 2 — Konumlandırma ve pilot | ⏳ Bekliyor | **Ekip**: montaj. Araç hazır: `tools.roi_picker` |
| 3 — Servisi sağlamlaştırma | ✅ Yazılım tamam (10.12.2026) | H1–H6 düzeltildi, 43 birim testi, sahte kamerayla uçtan uca test |
| 4 — Doğruluk ölçümü | ⏳ Kamera bekleniyor | Araçlar hazır: `tools.capture_samples`, `tools.evaluate` |
| 5 — Mobil uygulama | ✅ Yazılım tamam (10.12.2026) | 44 test, tip denetimi, web derlemesi, ekran kontrolü. APK derlemesi GitHub'a gönderimde. |
| 6 — Uzun test ve prova | ⏳ Kamera bekleniyor | |

Uçtan uca sahte kamera testi (FFmpeg akışı → servis → Mosquitto): kamera kopması → `no_signal` **0,3 sn** (K5),
geri gelme → sayım **3 sn** (K6), sayı değişimi → yayın **~6 sn** (K4), servis çökmesi → LWT anında. Kopukken
**hiç** sayı yayımlanmadı.

Uygulama entegrasyonunun temeli hazır. Asıl iş şu dört adımdan oluşuyor:

1. Kamerayı doğru kurmak.
2. Servisi gerçek koşullara göre sağlamlaştırmak.
3. Doğruluğu **ölçerek** kanıtlamak.
4. Uygulamaya kameraya özgü durum bilgisini eklemek.

---

## 1. Tapo C200'ü tanıyalım

### 1.1 Teknik özellikler ve proje açısından anlamı

| Özellik | Değer | Proje için anlamı |
| --- | --- | --- |
| Çözünürlük | 1080p (1920×1080), H.264 | Arka sıralardaki küçük görünen kişiler için **ana akış** (`stream1`) gerekebilir. |
| Alt akış | `stream2`, bu kamerada **1280×720** (10.12.2026 ölçümü; yazılım sürümüne göre 640×360 da olabilir) | Daha az veri, ama uzaktaki kişiler 1080p'ye göre daha küçük kalır. |
| Kare hızı | En fazla ~15 kare/sn | Sayım için 1–2 kare/sn yeterli. Fazlası işlemci israfıdır. |
| Pan / tilt | 360° yatay, 114° dikey **motorlu** | Kutudaki "360°", **tek karede** görülen alan değil, dönme aralığıdır. Lens her an odanın yalnızca bir kısmını görür. Kamera dönerse sayım bölgesi (ROI) kayar. |
| Gece görüşü | 850 nm kızılötesi, ~12 m (40 ft) | Karanlıkta görüntü siyah-beyaza döner ve model doğruluğu düşer. Gün/gece geçişinde birkaç kare bozulur. |
| Kablosuz | Yalnızca 2,4 GHz 802.11 b/g/n, Ethernet yok | ESP32 ile aynı kısıt. Giriş sayfalı (captive portal) veya eduroam tipi ağlarda çalışmaz. |
| Güç | 9 V 0,6 A DC adaptör | Montaj noktasının yakınında priz gerekir. Uzatma kablosu planlanmalı. |
| Yerleşik algılama | Kişi algılama, hareket takibi, bebek ağlaması | Yalnızca Tapo uygulamasına **bildirim** gönderir. Kişi **sayısı** veren bir arayüz yok, bu yüzden sayımı kendimiz yapıyoruz. |
| Yerel protokoller | RTSP (port 554), ONVIF (port 2020) | RTSP ile görüntü okunur. ONVIF ile kamera kayıtlı bir konuma (preset) döndürülebilir. |
| Depolama | microSD (donanım sürümüne göre 256/512 GB'a kadar) | **Kullanılmayacak** (KVKK, bkz. Bölüm 6). |
| Ses | Çift yönlü (mikrofon + hoparlör) | Gerekmiyor. Gürültüyü zaten INMP441 ölçüyor. |

> Kameranın altındaki etikette donanım sürümü (`Ver: 1.0`, `3.0` vb.) yazar. Sürümler arasında yazılım
> menüleri biraz farklıdır. Sürümü kurulum kaydına not edin.

### 1.2 RTSP adresleri

```text
rtsp://<kamera-kullanıcı>:<kamera-şifre>@<kamera-IP>:554/stream1   # 1080p ana akış
rtsp://<kamera-kullanıcı>:<kamera-şifre>@<kamera-IP>:554/stream2   # düşük çözünürlüklü alt akış
```

- Kullanıcı adı ve şifre **Tapo hesabınız değildir**. Bunlar kameraya özel oluşturulan **Kamera Hesabı**
  bilgileridir (6–32 karakter).
- Şifrede `@ : / ?` gibi karakterler URL'yi bozar. Sadece harf ve rakam kullanın ya da URL-encode edin.
- Kamera aynı anda yalnızca sınırlı sayıda akış verebilir. Tapo uygulamasında canlı izleme açıkken RTSP
  akışında gecikme veya kopma olabilir. Bu durum Faz 1'de test edilecek.

---

## 2. Hedefler ve kabul ölçütleri

Bu ölçütler [TEST_PLANI.md](TEST_PLANI.md) §5'i genişletir. Hepsi **ölçülerek** doğrulanır.

| # | Ölçüt | Hedef |
| --- | --- | --- |
| K1 | 0–10 kişi doğruluğu | Örneklerin ≥ %90'ı tam doğru, ortalama mutlak hata (MAE) ≤ 0,5 |
| K2 | 11–30 kişi doğruluğu | MAE ≤ 1,5. Örneklerin ≥ %90'ında hata ≤ ±2 |
| K3 | Boş sınıf | Yanlış pozitif yok: 10 dakika boyunca sayı = 0 |
| K4 | Tepki süresi | Gerçek değişiklik uygulamada ≤ 15 sn içinde görünür |
| K5 | Kamera kopması | Uygulama ≤ 10 sn içinde "kamera yok" gösterir. **Eski sayı canlıymış gibi gösterilmez.** |
| K6 | Kendiliğinden toparlanma | Kamera veya ağ geri geldikten sonra ≤ 30 sn içinde sayım devam eder |
| K7 | Kararlılık | 2 saat kesintisiz çalışma, bellek artışı yok |
| K8 | Gizlilik | Hiçbir kare diske, broker'a ya da buluta gitmez. Canlı görüntü yalnızca yerel ağda, anahtarla ve biri izlerken üretilir. Bu, kodla ve ağ izlemesiyle doğrulanır. |

---

## 3. Fazlar

Toplam süre yaklaşık **8–10 iş günü** (2–3 kişilik ekiple). Faz 3, Faz 1 ve 2 ile paralel yürüyebilir.

```mermaid
gantt
  dateFormat  YYYY-MM-DD
  axisFormat  %d.%m
  section Hazırlık
  Faz 0 İzinler, ağ, bilgisayar      :f0, 2026-12-14, 1d
  section Kamera
  Faz 1 Kurulum ve RTSP doğrulama    :f1, after f0, 1d
  Faz 2 Konumlandırma ve pilot       :f2, after f1, 1d
  section Yazılım
  Faz 3 Servisi sağlamlaştırma       :f3, after f0, 3d
  Faz 4 Doğruluk ölçümü ve ayar      :f4, after f2, 2d
  Faz 5 Uygulama entegrasyonu        :f5, after f3, 2d
  section Kapanış
  Faz 6 Uzun test ve sunum provası   :f6, after f4, 1d
```

### Faz 0 — Hazırlık (0,5–1 gün)

- [ ] **İzin:** Okul veya kurum yönetiminden kamera kullanım izni. Sınıfa bilgilendirme notu asılır
  (bkz. Bölüm 6).
- [ ] **Ağ kararı:** Kamera, ESP32, dizüstü bilgisayar ve telefon **aynı 2,4 GHz ağda** olmalı.
  - Tercih 1: ayrı bir modem veya router. DHCP rezervasyonuyla kameraya sabit IP verilir.
  - Tercih 2: telefon hotspot'u. Bazı telefonlarda istemciler birbirini göremez (AP isolation). Bu,
    bilgisayarın kameraya ulaşmasını engeller ve mutlaka test edilmelidir.
- [ ] **Bilgisayar:** Python 3.10+ ve VLC kurulur. `ffprobe` (FFmpeg) kurulması önerilir. Kuruluma
  [KURULUM.md](KURULUM.md) §5'teki `vision/` adımlarıyla devam edilir.
- [ ] Montaj noktası ve priz/uzatma kablosu belirlenir.

**Çıktı:** Ağ şeması (IP'ler), izin belgesi.

### Faz 1 — Kamera kurulumu ve RTSP doğrulama (0,5–1 gün)

**1. Fiziksel kurulum ve eşleştirme**

- [ ] Kamera adaptöre takılır. İlk açılışta kendini kalibre etmek için tam tur döner. Bu normaldir.
- [ ] Tapo uygulaması → **+** → Tapo C200 → 2,4 GHz ağ. Kamera adı: `aeroclass-sinif-101`.
- [ ] **Ayarlar → Cihaz Bilgisi:** IP, MAC, donanım ve yazılım sürümü kurulum kaydına yazılır.
- [ ] Router'da bu MAC için **DHCP rezervasyonu** yapılır, böylece IP değişmez.

**2. Tapo uygulaması ayar listesi**

Menü adları yazılım sürümüne göre küçük farklar gösterebilir.

| Ayar | Değer | Neden |
| --- | --- | --- |
| Gelişmiş Ayarlar → **Kamera Hesabı** | Oluştur (kullanıcı/şifre) | RTSP için zorunlu |
| **Hareket Takibi** (Motion Tracking) | **Kapalı** | Kamera kişileri takip ederek dönerse görüş alanı ve ROI kayar, sayım bozulur. |
| **Devriye** (Patrol) | **Kapalı** | Aynı neden |
| **Gizlilik Modu** | Kapalı | Açıkken lens aşağı döner ve akış durur |
| Görüntü → **Görüntü Çevirme** | Tavana montajda açık | Ters görüntü modeli yanıltır |
| Görüntü → **Lens Bozulma Düzeltmesi** (varsa) | Açık | Kenarlardaki kişilerin şekli düzelir |
| **Gece Görüşü** | Aydınlık sınıfta **Gündüz**, aksi hâlde Otomatik | Gün/gece geçişindeki kararsız kareleri önler |
| Kayıt / microSD / Tapo Care | **Kapalı** veya kart takılmaz | Görüntü saklanmamalı (KVKK) |
| Kişi / hareket algılama bildirimleri | Kapalı | Gereksiz bildirim ve bulut trafiği |
| Durum LED'i | İsteğe bağlı | Sunumda "kamera çalışıyor" göstergesi olarak açık kalabilir |
| Yazılım güncelleme | Proje boyunca **otomatik güncelleme kapalı** | Bazı güncellemeler RTSP/ONVIF davranışını değiştirebilir. Çalışan sürüm sabitlenir. |
| "Üçüncü taraf uyumluluğu" (Tapo Lab, yalnızca bazı sürümlerde) | Varsa **açık** | Yeni yazılımlarda RTSP/ONVIF erişimi bu ayara bağlı olabilir |

- [ ] Kamera istenen bakış açısına çevrilir ve **"Konumu kaydet" (preset)** ile kaydedilir. Elektrik
  kesilirse kamera yeniden kalibre olur. Döndüğü konum Faz 2'de kontrol edilir.

**3. RTSP doğrulama (kod yazmadan önce)**

```bash
# 1) Ağda kameraya ulaşılıyor mu?
ping <kamera-IP>

# 2) Akış bilgisi: çözünürlük, codec, kare hızı
ffprobe -rtsp_transport tcp "rtsp://kullanici:sifre@<kamera-IP>:554/stream1"
ffprobe -rtsp_transport tcp "rtsp://kullanici:sifre@<kamera-IP>:554/stream2"
```

- [ ] VLC → **Ağ Akışı Aç** ile iki akış da izlenir.
- [ ] Gecikme ölçülür: telefondaki kronometre kameraya gösterilir, ekrandaki fark not edilir.
- [ ] Tapo uygulamasında canlı izleme açıkken VLC'nin akışı sürüyor mu? (Eşzamanlı akış sınırı)
- [ ] Kameranın fişi çekilip takılır. Akış kaç saniyede geri geliyor? IP aynı mı kaldı?

**Çıktı:** Kurulum kaydı (IP, sürümler, akış özellikleri, gecikme), çalışan `vision/.env`.

### Faz 2 — Konumlandırma ve pilot (1 gün)

Doğruluğu en çok etkileyen tek karar, kameranın nereye konulacağıdır.

**İlkeler**

- **Yükseklik 2,3–2,8 m, aşağı doğru 25–40° eğim.** Yükseldikçe öndeki kişi arkadakini daha az kapatır.
- **Tüm oturma alanı tek karede** görünmeli. Pan/tilt yalnızca ayar için kullanılır, çalışırken kamera
  sabit durur.
- **Pencereye karşı konmamalı.** Ters ışıkta kişiler siluete döner ve doğruluk düşer.
- **Kapı ve koridor** mümkünse kadrajın dışında kalmalı. Kalamıyorsa ROI ile dışlanır.
- Montaj vidalı (kutudaki aparat) ya da sağlam bir rafa yapılır. Çarpınca açı değişmemeli.

**Pilot karşılaştırma:** İki aday konum aynı senaryoyla denenir.

| Aday | Artısı | Eksisi |
| --- | --- | --- |
| A. Ön köşe (tahta tarafı), yüksekte | Oturanlar kameraya dönük. Yüz ve gövde net olduğundan tespit daha kolay. | Yüzler görünür, gizlilik hassasiyeti artar |
| B. Arka köşe, yüksekte (mevcut [DONANIM.md](DONANIM.md) önerisi) | Yüzler görünmez | Sırtlar ve sandalye arkalıkları birbirine karışır, ön sıralar uzakta kalır |

Her konumda 0, 5, 10 ve mümkün olan en kalabalık durum için `--show` ile görsel kontrol yapılır ve sayım
farkı not edilir. Kazanan konum DONANIM.md'ye işlenir.

- [ ] Seçilen konum için **ROI** çizilir (bkz. Faz 3'teki ROI aracı) ve `.env`'e yazılır.
- [ ] Kamera fişten çekilip takılır. Kalibrasyondan sonra kayıtlı konuma dönüyor mu? Dönmüyorsa Faz 3'teki
  "ONVIF ile preset'e dön" maddesi zorunlu hâle gelir.

**Çıktı:** Seçilen konumun fotoğrafı (kamera görüntüsü değil, montaj fotoğrafı), ROI değeri.

### Faz 3 — Servisi sağlamlaştırma (2–3 gün)

Mevcut `person_counter.py` iyi bir iskelet. Ancak kodu incelerken gerçek kamerada **yanlış veriye yol
açacak** sorunlar bulundu. Satır numaraları v1.0.0'daki dosyaya aittir; **hepsi düzeltildi** (bkz. İlerleme).

**3.1 Düzeltilmesi gereken hatalar (öncelik: yüksek)**

| # | Sorun | Yer | Sonuç | Çözüm |
| --- | --- | --- | --- | --- |
| H1 | Kamera koptuğunda son kare bellekte kalıyor, ana döngü onu işlemeye devam ediyor | `LatestFrame.get()` (satır 145), `_frame` kopuşta temizlenmiyor | Kamera yokken **donmuş sayı** her 2 sn'de bir "canlı" olarak yayımlanıyor. Uygulama kamerayı çevrimiçi sanıyor. (K5'i bozar.) | Kareye zaman damgası eklenir. 5 sn'den eski kare işlenmez, yayın durur ve `status/vision` güncellenir. |
| H2 | `online: true` MQTT bağlanınca gönderiliyor, kamera durumundan bağımsız | `on_connect` (satır 165) | Kamera hiç açılmasa bile uygulamada "Kişi sayımı: çevrimiçi" görünür | Durum, **kamera + servis** olarak ayrı raporlanır (bkz. 3.3) |
| H3 | Aynı kare tekrar tekrar işleniyor | Ana döngü yeni kare olup olmadığını kontrol etmiyor | `fps` gerçeği yansıtmaz. Medyan penceresi aynı karenin kopyalarıyla dolar ve filtre etkisizleşir. | Kareye sıra numarası eklenir, yeni kare yoksa beklenir |
| H4 | Akış donduğunda `cap.read()` süresiz bekleyebilir | satır 115 ve 131 | Servis takılı kalır, yeniden bağlanmaz | FFmpeg zaman aşımı: `rtsp_transport;tcp\|timeout;5000000`, ayrıca `CAP_PROP_OPEN_TIMEOUT_MSEC` ve `CAP_PROP_READ_TIMEOUT_MSEC` |
| H5 | Hiç kişi yokken güven skoru güncellenmiyor | satır 217 | Boş sınıfta eski bir güven değeri gösterilir | Kişi yoksa güven ayrı ele alınır (ör. `null`) |
| H6 | Medyan penceresi **kare sayısına** göre (5 kare) | `SMOOTHING_WINDOW` | Kare hızı değiştikçe filtrenin süresi de değişir | Zamana dayalı pencere: son N sn'nin medyanı (`SMOOTHING_SECONDS`, 1.1.0'da 10 sn, 1.2.0'dan beri 1,5 sn) |

**3.2 Doğruluğu artıracak geliştirmeler**

- [x] **Yapılandırılabilir çözünürlük:** `IMGSZ` ayarı (640 / 960 / 1280). Aday yapılandırma `stream1` +
  `imgsz=1280` ile 1–2 kare/sn'dir. Sayım için hız değil çözünürlük önemlidir.
- [ ] **Model seçimi** (Faz 4'te, gerçek sınıf kayıtlarıyla): varsayılan `yolo11s` (örtüşen kişilerde `yolo11n`'den iyi);
  `yolo11n` / `yolo11s` / `yolo11m` Faz 4'te ölçülerek kesinleştirilir.
- [ ] **İşlem hızı (Intel CPU):** Modeli OpenVINO veya ONNX'e dışa aktarmak 2–3 kat hız sağlayabilir
  (`yolo export format=openvino`). Kazanç ölçülerek doğrulanır.
- [x] **Kare atlama:** Okuma iş parçacığı bütün kareleri çözer, model yalnızca `TARGET_FPS` hızında
  çalışır. Böylece işlemci yükü düşer.
- [x] **ROI aracı:** `vision/tools/roi_picker.py`. Kameradan tek kare alır, fareyle çokgen çizdirir ve
  `.env` için `ROI=` satırını yazdırır. Kare **kaydedilmez**.
- [ ] **ONVIF ile preset'e dönüş** (Faz 2 gerektirirse): Servis açılışta kamerayı kayıtlı konuma döndürür
  (`onvif-zeep`, port 2020).
- [x] **Karanlık algılama:** Karenin ortalama parlaklığı ya da gri tonlu (IR) mod tespit edilirse mesaja
  `lowLight: true` eklenir. Uygulama bunu "sayım güvenilirliği düşük" diye gösterir.
- [ ] (İsteğe bağlı, Faz 4 sonucuna göre) **Kafa tespiti modeli:** Kalabalık ve birbirini kapatan oturan
  gruplarda tüm vücut yerine kafa tespit eden modeller (CrowdHuman gibi verilerle eğitilmiş) daha iyi sonuç
  verebilir.

**3.3 Sözleşme eki (v1 ile geriye uyumlu, yalnızca isteğe bağlı alanlar)**

```jsonc
// aeroclass/sinif-101/status/vision  (retained, LWT değişmez)
{ "online": true, "fw": "yolo11s-1280", "camera": "ok" }          // "ok" | "no_signal" | "connecting"

// aeroclass/sinif-101/occupancy
{ "v": 1, "ts": 1765370000, "count": 17, "confidence": 0.82, "fps": 1.8,
  "source": "tapo-c200", "lowLight": false }
```

Uygulamanın zod şemaları bilinmeyen alanları yok saydığı için eski APK bozulmaz. Önce servis, sonra
uygulama güncellenebilir. Değişiklik [MQTT_SOZLESMESI.md](MQTT_SOZLESMESI.md)'ye işlenir.

**3.4 İşletim ve kalite**

- [x] Servisin otomatik başlaması: Windows'ta Görev Zamanlayıcı, Linux'ta `systemd` birimi. Örnek dosya
  `vision/` altına eklenir.
- [x] Birim testleri (`pytest`): ROI hesabı, medyan/zaman penceresi, mesaj biçimi, bayat kare mantığı.
  Kamera gerektirmezler.
- [x] CI'daki `vision` işine `pytest` eklenir (şu an yalnızca `ruff` ve sözdizimi denetimi var).
- [x] `--source video.mp4` ile kamerasız uçtan uca deneme sürdürülür.

**Çıktı:** PR, test çıktısı, güncellenmiş sözleşme dokümanı.

### Faz 4 — Doğruluk ölçümü ve ayar (2 gün)

"Çalışıyor gibi görünüyor" yerine sayılarla kanıt.

1. **Etiketli örnek seti** (yalnızca proje ekibi ve onay vermiş gönüllülerle):
   - `vision/tools/capture_samples.py` her 10 sn'de bir kare alır ve **yalnızca proje bilgisayarına,
     şifreli veya erişimi kısıtlı bir klasöre** yazar.
   - Senaryolar: 0, 1, 3, 5, 10, 15 ve mümkün olan en kalabalık durum. Ayakta / oturan, birbirini kapatan,
     kapıdan geçen, loş ışık. Hedef toplam ~200 kare.
   - Her kare için **gerçek kişi sayısı** CSV'ye elle yazılır (`dosya,gercek`). Kutu çizmeye gerek yoktur.
2. **Değerlendirme betiği** `vision/tools/evaluate.py`: Aynı kareleri
   {model} × {stream1 / stream2} × {imgsz} × {conf} kombinasyonlarında çalıştırır. MAE, "tam doğru %",
   "±1 içinde %" ve kare başına süreyi tablo olarak verir.
3. **Seçim:** K1–K3'ü sağlayan, bilgisayarda ≥ 1 kare/sn çalışan **en hafif** yapılandırma seçilir.
   `CONFIDENCE` ve ROI buna göre son hâline getirilir.
4. **Örnek kareler silinir** ve silme işlemi kayda geçirilir (Bölüm 6).

**Çıktı:** `docs/` altına doğruluk raporu (tablo ve seçilen yapılandırma). Görüntü içermez.

### Faz 5 — Mobil uygulama entegrasyonu (1–2 gün)

Kişi sayısı uygulamaya zaten akıyor. Bu fazda kameraya özgü durumlar kullanıcıya doğru anlatılır.

- [x] `domain/schema.ts`: `status` için isteğe bağlı `camera`, `occupancy` için isteğe bağlı `lowLight`
  alanları ve testleri.
- [x] **Panel / kroki:** Kamera `no_signal` ya da veri bayatsa kişi sayısı "—" olur ve krokide "Kamera
  bağlantısı yok" yazar. Eski sayı asla gösterilmez (K5).
- [x] **Akış ekranı:** Vision kutusunda servis ve kamera durumu ayrı ayrı, ayrıca kare/sn ve güven skoru.
- [x] **Uyarılar:** "Kamera görüntüsü alınamıyor" (uyarı düzeyi) ve "Işık az, kişi sayımı güvenilir değil"
  (bilgi düzeyi).
- [x] **Metrik ayrıntısı (`metric/people`):** Güven skoru, işlem hızı ve kaynak bilgisi.
- [x] **Simülasyon:** Simülatöre "kamera koptu" ve "karanlık" senaryoları eklenir. Sunum yedeği de bu
  durumları gösterebilir.
- [x] `npm run typecheck`, `npm test`, web derlemesi. **APK derlemesi (CI):** proje sonunda GitHub'a gönderilince.

**Çıktı:** PR ve yeni APK sürümü (`v1.1.0`, [CHANGELOG.md](../CHANGELOG.md)).

### Faz 6 — Uzun süreli test ve sunum provası (1 gün)

- [ ] **2 saatlik kesintisiz çalışma** (K7). Bellek ve işlemci kullanımı 10 dakikada bir not edilir.
- [ ] Hata enjeksiyonu: kameranın fişini çekme, Wi-Fi'ı kapatma, broker'ı yeniden başlatma, servisi
  öldürme. K5 ve K6 doğrulanır.
- [ ] Ağ izleme (Wireshark ya da router trafiği): Servis broker dışında bir yere veri göndermiyor (K8).
- [ ] [TEST_PLANI.md](TEST_PLANI.md) §5 tablosu doldurulur.
- [ ] [SUNUM.md](SUNUM.md) senaryosu prova edilir: "Bir kişi kalkıp çıksın, sayı ≤ 15 sn'de düşsün."

---

## 4. Mimari (güncellenmiş akış)

```mermaid
flowchart LR
  CAM[Tapo C200<br/>sabit konum, takip kapalı] -- "RTSP stream1/2 (TCP 554)" --> RD
  subgraph PC[Dizüstü bilgisayar — kişi sayım servisi]
    RD[Okuma iş parçacığı<br/>en son kare + zaman damgası] --> GATE{Kare taze mi?<br/>≤ 5 sn}
    GATE -- evet --> DET[YOLO kişi tespiti<br/>TARGET_FPS ile]
    DET --> ROI[ROI filtresi<br/>ayak noktası] --> MED[1,5 sn medyan]
    GATE -- hayır --> ST[camera: no_signal]
  end
  MED -- occupancy --> B[(MQTT broker)]
  ST -- status/vision --> B
  B -- WebSocket --> APP[AeroClass uygulaması]
```

Görüntü yalnızca RAM'de ve tek kare olarak tutulur. Broker'a ve buluta yalnızca sayı ve durum çıkar. Uygulamadaki
canlı görüntü, servisin yerel ağdaki anahtarlı sunucusundan doğrudan telefona gelir ([vision/README.md](../vision/README.md#uygulamada-canlı-görüntü)).

---

## 5. Roller

| Rol | Sorumluluk | Fazlar |
| --- | --- | --- |
| Kamera ve ağ sorumlusu | Montaj, Tapo ayarları, IP, RTSP testleri, kurulum kaydı | 0, 1, 2 |
| Görüntü işleme sorumlusu | `vision/` düzeltmeleri, araçlar, model seçimi, doğruluk raporu | 3, 4 |
| Mobil sorumlusu | Şema eki, ekranlar, uyarılar, simülasyon senaryoları, APK | 5 |
| Test ve uyum sorumlusu | Kabul ölçütleri, uzun test, KVKK belgeleri, sunum provası | 0, 4, 6 |

Küçük ekipte bir kişi birden fazla rol üstlenebilir. Önemli olan her faz çıktısının bir sahibi olması.

---

## 6. Gizlilik ve KVKK

Kamera görüntüsü kaydedilmese bile, **tanınabilir kişilerin görüntüsünü anlık işlemek de kişisel veri
işlemedir**. Sistemin çıktısı (sayı) anonimdir, ama giriş verisi anonim değildir. Bu yüzden
[MIMARI.md](MIMARI.md) ve [SUNUM.md](SUNUM.md)'deki "kişisel veri işlenmez" ifadesi **"görüntü yalnızca
bellekte anlık işlenir, saklanmaz ve paylaşılmaz; yalnızca anonim kişi sayısı üretilir"** olarak
düzeltilmelidir. Sunumda da bu şekilde anlatılmalıdır.

- [ ] Kurum veya okul yönetiminden yazılı izin. Ortamda reşit olmayanlar varsa velilerin de
  bilgilendirilmesi.
- [ ] Sınıf kapısına **bilgilendirme notu**: amaç, görüntünün saklanmadığı, canlı görüntüyü kimlerin
  izleyebildiği (yalnızca uygulamayı kullanan proje ekibi, yerel ağdan), sorumlu kişi.
- [ ] Kamerada kayıt, microSD ve bulut (Tapo Care) kapalı. Tapo hesabına yalnızca proje sorumlusu erişir.
- [ ] RTSP şifresi yalnızca `vision/.env` içinde tutulur (zaten `.gitignore`'da) ve ekip içinde güvenli
  kanaldan paylaşılır. Şifre asla commit'lenmez veya sohbet gruplarına yazılmaz.
- [ ] Faz 4 örnek kareleri: yalnızca onaylı kişiler, erişimi kısıtlı klasör, değerlendirme biter bitmez
  silme ve silme kaydı.
- [ ] `--show` önizlemesi yalnızca kurulum ve ayar sırasında kullanılır. Sunumda yansıtılacaksa
  katılımcılar önceden bilgilendirilir.
- [ ] (İsteğe bağlı) Kurulumdan sonra kameranın internete erişimi router'da kapatılabilir. Yerel RTSP
  çalışmaya devam eder, Tapo uygulamasıyla uzaktan erişim kapanır.

---

## 7. Riskler ve önlemler

| Risk | Olasılık | Etki | Önlem |
| --- | --- | --- | --- |
| Hareket takibi veya elektrik kesintisi sonrası kalibrasyon kamerayı döndürür | Orta | ROI kayar, sayım bozulur | Takip ve devriye kapalı, preset kayıtlı, servis açılışta ONVIF ile preset'e döner |
| Telefon hotspot'unda istemci izolasyonu | Orta | Bilgisayar kameraya ulaşamaz | Faz 0'da test, yedek olarak ayrı router |
| Kamera IP'si değişir | Yüksek (DHCP) | Servis bağlanamaz | DHCP rezervasyonu |
| Arka sıralar `stream2`'de çok küçük kalır | Yüksek | Sayı düşük çıkar | `stream1` + yüksek `imgsz`, Faz 4 ölçümü |
| Kişiler birbirini kapatır | Yüksek | Sayı eksik ya da oynak | Yüksek montaj, zamana dayalı medyan, gerekirse kafa tespiti modeli |
| Ters ışık (pencere) veya karanlık (IR) | Orta | Doğruluk düşer | Konum seçimi, gece görüşü ayarı, `lowLight` uyarısı |
| Tapo yazılım güncellemesi RTSP'yi bozar | Düşük–orta | Akış gelmez | Otomatik güncelleme kapalı, çalışan sürüm kayıtlı |
| Tapo uygulaması açıkken akış sınırı | Orta | RTSP kopar | Sunum sırasında Tapo uygulaması kapalı, Faz 1'de test |
| Bilgisayar işlemcisi yetersiz | Düşük–orta | Kare/sn < 1 | Kare atlama, OpenVINO/ONNX, daha küçük model |
| Kamera koptuğunda eski sayının canlı görünmesi (mevcut hata H1/H2) | **Kesin** (düzeltilmezse) | Yanlış bilgi, güven kaybı | Faz 3, öncelik 1 |
| Sunum günü kamera veya ağ sorunu | Orta | Canlı sayım yok | Simülasyon modu + "kamera koptu" senaryosu, ekran kaydı yedeği |

---

## 8. İleriye dönük (bu planın kapsamı dışında)

- Sayımın bilgisayar yerine sınıfta sürekli çalışan küçük bir cihazda yapılması (Raspberry Pi 5 + Hailo /
  Coral, NVIDIA Jetson).
- Birden fazla sınıf ve kamera: `ROOM_ID` başına bir servis örneği. Sözleşme zaten sınıf bazlı.
- Kapıda giriş-çıkış sayımı (çizgi geçişi ve takip) ile tam kadraj sayımının birleştirilmesi.
- Kişi sayısını CO₂ tahminine ve fan kontrolüne girdi olarak kullanmak (talep kontrollü havalandırma).
