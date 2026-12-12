# Hızlandırılmış proje planı

**Hedef:** Donanım hazır olmadan mobil uygulamayı ve tüm yazılım bileşenlerini bitirmek; donanım geldiği gün
yalnızca bağlantı ve kalibrasyonla sistemi çalışır hale getirmek; testleri en sonda topluca yapmak ve APK ile
sunum yapmak.

**İlke:** Her bileşen yalnızca [MQTT veri sözleşmesine](MQTT_SOZLESMESI.md) bağlıdır. Sözleşme önce yazıldı;
uygulama, firmware ve kişi sayım servisi bu sözleşmeye göre birbirinden bağımsız geliştirildi.

## Aşamalar

### Aşama 1 — Temel ve sözleşme ✅

- [x] Malzeme listesinin incelenmesi, pin planı ve güç dağıtımı ([DONANIM.md](DONANIM.md))
- [x] Mimari ve teknoloji seçimleri ([MIMARI.md](MIMARI.md))
- [x] MQTT başlıkları ve mesaj biçimleri (v1)
- [x] Depo yapısı, lisans, CI iş akışları, PR ve hata şablonları

### Aşama 2 — Mobil uygulama (simülasyonla) ✅

- [x] Expo + TypeScript iskeleti, tema ve tasarım dili
- [x] Simülasyon motoru ve demo senaryoları (havasız sınıf, gürültü, teneffüs, boş sınıf…)
- [x] MQTT veri kaynağı (WebSocket, otomatik yeniden bağlanma, LWT)
- [x] Değerlendirme motoru: ortam skoru, öneriler, eşikler
- [x] **Panel:** canlı sınıf krokisi, skor, öneriler, ölçümler (fan kontrolü 1.3.0'da kapsamdan çıkarıldı)
- [x] **Grafikler:** 5 dk / 30 dk / 24 sa, eşik çizgileri, dokunarak değer okuma
- [x] **Akış:** canlı veri akış şeması, mesaj günlüğü, filtreler, şema doğrulama
- [x] **Uyarılar:** anlık geri bildirimler, geçmiş, telefon bildirimleri
- [x] **Ayarlar:** veri kaynağı, broker, eşikler, sınıf, tema
- [x] Uygulama ikonu ve açılış ekranı

### Aşama 3 — Donanıma hazır yazılımlar ✅

- [x] ESP32 firmware (tüm sensörler, fan PWM + takometre, MQTT, LWT, NTP, otomatik fan)
- [x] Kişi sayım servisi (Tapo C200 RTSP → YOLO11n → MQTT, medyan filtresi, ilgi bölgesi)
- [x] Mosquitto broker yapılandırması (Docker)
- [x] Donanım simülatörü (`npm run simulate`): canlı modu donanımsız uçtan uca denemek için

### Aşama 4 — Teslim paketi

- [x] GitHub Actions ile APK üretimi (`v*` etiketiyle otomatik sürüm)
- [x] Kurulum, sorun giderme, sunum senaryosu ve test planı dokümanları
- [ ] `v1.0.0` etiketi → APK'nın Releases sayfasına eklenmesi
- [ ] APK'nın telefona kurulması, simülasyon modunda prova

### Aşama 5 — Donanım entegrasyonu (donanım geldiği gün, ~1 gün)

[KURULUM.md](KURULUM.md) adımlarıyla:

- [ ] EMQX Cloud'a simülatörle bağlanıp telefon bağlantısını doğrula
- [ ] LM2596'yı 5 V'a ayarla, devreyi sırayla kur
- [ ] Düğüm yazılımında Wi-Fi ayarını yap, üç karta yükle, Seri Monitör'de tüm sensörleri gör
- [ ] Tapo kamera hesabını aç, kişi sayım servisini çalıştır
- [ ] Uygulamada Canlı moda geç, Sol/Orta/Sağ ve kişi sayımının çevrimiçi olduğunu gör
- [ ] MQ-135 ve mikrofon kalibrasyonu

### Aşama 6 — Test ve düzeltme (en son)

- [ ] [TEST_PLANI.md](TEST_PLANI.md) maddelerinin tamamı
- [ ] Bulunan hataların düzeltilmesi, eşiklerin gerçek ölçümlere göre ayarlanması
- [ ] `v1.0.x` sürümü ile son APK

### Aşama 7 — Sunum

- [ ] [SUNUM.md](SUNUM.md) senaryosunun provası (canlı + yedek simülasyon)
- [ ] Ekran kaydı (yedek olarak)

## Riskler ve önlemler

| Risk | Etki | Önlem |
| --- | --- | --- |
| Sunum günü ağ / broker sorunu | Canlı veri gelmez | Uygulama tek dokunuşla **Simülasyon** moduna geçer; senaryolar aynı tepkileri gösterir |
| Okul Wi-Fi'ı ESP32 ile çalışmaz | Cihaz bağlanamaz | Telefon hotspot'u (2,4 GHz) + yerel Mosquitto |
| MQ-135 gerçek CO₂ ölçmez | Mutlak değerler hatalı | "Tahmini CO₂" olarak sunulur; R0 kalibrasyonu; isteğe bağlı SCD40 |
| LM2596 yanlış ayar | ESP32 yanar | Bağlamadan önce multimetreyle 5,0 V |
| Kişi sayımında kapanma/yanlış tespit | Sayı oynar | Medyan filtresi, ilgi bölgesi, kamerayı yukarıdan konumlandırma |
| GitHub Actions APK derlemesi başarısız | APK çıkmaz | Yedek: `eas build -p android --profile preview` veya yerelde `npx expo run:android --variant release` |
| Fan %0'da durmaz | Otomatik mod etkisiz görünür | Sunumda devir göstergesi; isteğe bağlı MOSFET |
