# Test planı

Testler uygulama ve donanım tamamlandıktan sonra topluca yapılır. Her maddenin sonucunu işaretleyin;
başarısız olanlar için bir [hata kaydı](https://github.com/erenkadiroglu/AeroClass/issues/new/choose) açın.

## 1. Otomatik testler

```bash
cd mobile
npm run typecheck
npm test
```

- [ ] Tip denetimi hatasız
- [ ] Birim testleri geçiyor (sözleşme doğrulama, değerlendirme kuralları, simülasyon motoru)
- [ ] GitHub Actions'ta CI iş akışı yeşil (uygulama, firmware derleme, servis lint)

## 2. Uygulama (simülasyon modu)

- [ ] APK temiz bir telefona kuruluyor, ikon ve açılış ekranı doğru
- [ ] İlk açılışta bildirim izni isteniyor
- [ ] Panel 2 saniyede bir güncelleniyor; kroki, skor, öneriler ve ölçümler tutarlı
- [ ] Her demo senaryosu beklenen öneriyi üretiyor:
  - [ ] Havasız sınıf → "Sınıf havasız, hemen havalandırın" (kritik) + bildirim
  - [ ] Gürültülü sınıf → "Sınıf şu anda çok gürültülü"
  - [ ] Boş sınıf → "Sınıf boş, ışıklar açık olabilir"
  - [ ] Havalandırma → CO₂ düşüyor, pencere krokide açık; sınıf soğuyunca "pencereyi kapatın" önerisi
  - [ ] Kamera koptu → kişi sayısı "Kamera yok", krokide "Kişi sayısı bilinmiyor"
- [ ] Ana sayfada kroki ile kamera arasında yana kaydırarak geçiliyor
- [ ] Kişi sayımı ekranında sayım duraklatılınca Akış'ta "Komut" görünüyor ve kişi sayısı "Durdu" oluyor; uyarı gelmiyor
- [ ] Grafikler: üç aralık da dolu; dokunup kaydırınca değer ve saat görünüyor
- [ ] Ölçüm detay ekranı açılıyor, hedef, sınırlar ve son değerler doğru; veri yoksa nedeni yazıyor
- [ ] Uyarılar: rozet sayısı artıyor, sekme açılınca sıfırlanıyor; "Temizle" çalışıyor
- [ ] Ayarlar: eşik değişikliği önerileri anında etkiliyor; "Varsayılan" geri alıyor
- [ ] Tema: ilk açılışta aydınlık; Aydınlık / Koyu / Sistem arasında geçiş; her iki temada tüm metinler okunaklı
- [ ] Uygulama kapatılıp açılınca ayarlar korunuyor
- [ ] Android'de "Animasyonları kaldır" açıkken kroki ve akış animasyonları duruyor
- [ ] Ekran okuyucu (TalkBack) ile Panel'deki ölçümler anlamlı okunuyor

## 3. Uygulama (canlı mod, simülatörle)

`npm run simulate -- --url mqtts://<adres>.emqxsl.com:8883 --username … --password … --root aeroforge/aeroclass/deneme`
çalışırken (uygulamada **Sensör konu kökü** aynı değerde):

- [ ] EMQX adresiyle bağlantı; rozet "Canlı", Sol/Orta/Sağ "Çevrimiçi"
- [ ] Simülatör kapatılınca (Ctrl+C) Akış'ta düğümler kırmızıya dönüyor (LWT)
- [ ] Simülatör zorla öldürülünce (`kill -9`) 30 sn içinde "Sensörlerden veri gelmiyor" uyarısı
- [ ] Broker kapatılıp açılınca uygulama kendiliğinden yeniden bağlanıyor
- [ ] Yanlış broker adresinde anlaşılır hata mesajı
- [ ] `mosquitto_pub` ile bozuk JSON gönderilince Akış'ta "Şemaya uymuyor", uygulama çökmüyor
- [ ] Mobil veri üzerinden de bağlantı kuruluyor
- [ ] `--scenario sensor-fault` ile Sol düğümde "Arıza: BH1750 ışık (bulunamadı)" ve öneri görünüyor
- [ ] Eski sürümde HiveMQ adresi kayıtlıyken güncelleme sonrası uygulama simülasyonda açılıyor, Ayarlar'da EMQX şablonu duruyor

## 3a. Web paneli

`cd web && npm run dev` ile, simülasyon ve canlı modda:

- [ ] İlk açılışta aydınlık tema; Ayarlar › Görünüm ve kenar çubuğundaki düğmeyle koyu temaya geçiş
- [ ] Panel, Kişi sayımı, Grafikler, Veri akışı, Uyarılar, Ayarlar, Sınıf ekranı açılıyor; tarayıcı konsolunda hata yok
- [ ] Telefon ve web aynı broker'a bağlıyken aynı değerleri gösteriyor
- [ ] Web'den sayım duraklatılınca telefonda da "Sayım duraklatıldı" görünüyor (ve tersi)
- [ ] Sayım duraklatıldığında web'de "Kişi sayımı çalışmıyor" uyarısı çıkmıyor
- [ ] Kamera sekmesi / Canlı görüntüyü aç: aynı ağda görüntü geliyor; sekme arka plana alınınca akış kesiliyor
- [ ] EMQX adresi `ws://` veya 8083 portuyla yazılınca Ayarlar'da uyarı çıkıyor
- [ ] Dar ekranda (telefon tarayıcısı) yatay kaydırma olmadan okunuyor

## 4. Donanım

| Test | Yöntem | Beklenen | Sonuç |
| --- | --- | --- | --- |
| Güç | LM2596 çıkışı multimetreyle | 5,0 V ± 0,1 | |
| BH1750 | Sensörü elle kapat / fenerle aydınlat | < 10 lx / > 1000 lx | |
| DHT11 | Avuç içine al | Sıcaklık ve nem yükselir | |
| INMP441 | Sessiz oda / el çırpma, telefon ses ölçerle karşılaştır | Fark < 5 dB | |
| DS18B20 (Sol) / DS18B20 (Orta) | Sırayla elle ısıt | Sol'da **Sınıf termometresi**, Orta'da **Klima menfezi** değişir | |
| MC-38 ×2 (Sol) | Mıknatısı sırayla uzaklaştır | Krokide yalnızca P1, sonra yalnızca P2 açık görünür | |
| Üç düğüm | Bir düğümün fişini çek | 30 sn içinde o düğüm "Bağlantı yok", uyarı çıkar; diğer ölçümler sürer | |
| MQ-135 | Isınma sonrası nefes ver | CO₂ belirgin yükselir, sonra düşer | |
| MC-38 pencere | Mıknatısı ayır | Uygulamada ve panelde 2 sn içinde "Açık" | |
| Wi-Fi kopması | Hotspot'u kapat-aç | ESP32 kendiliğinden yeniden bağlanır | |
| Uzun süre | 2 saat çalıştır | Kopma, bellek sorunu, yeniden başlama yok (`uptime` artıyor) | |

## 5. Kişi sayımı

Ölçütler ve ölçüm yöntemi: [KAMERA_PLANI.md §2](KAMERA_PLANI.md#2-hedefler-ve-kabul-ölçütleri). Sayısal doğruluk
(K1–K3) `python -m tools.evaluate` ile ölçülür; rapor `docs/DOGRULUK_RAPORU.md`.

| Senaryo | Beklenen | Sonuç |
| --- | --- | --- |
| Boş sınıf, 10 dk (K3) | Sürekli 0 | |
| 1, 5, 10 kişi oturuyor (K1) | Tam doğru ≥ %90 | |
| 11–30 kişi (K2) | MAE ≤ 1,5 | |
| Kişiler birbirini kısmen kapatıyor | Sayı tek karelik hatalarla zıplamıyor (1,5 sn medyan); gerçek değişiklik ~1–2 sn içinde görünüyor | |
| Kapıdan koridordan geçen (ROI tanımlıysa) | Sayılmıyor | |
| Bir kişi kalkıp çıkıyor (K4) | Uygulamada ≤ 15 sn'de azalıyor | |
| Kameranın fişi çekiliyor (K5) | Uygulamada ≤ 10 sn'de "Kamera görüntüsü yok"; eski sayı **gösterilmiyor** | |
| Fiş geri takılıyor (K6) | ≤ 30 sn'de sayım devam ediyor (kameranın açılışı hariç) | |
| Sayım servisi kapatılıyor (Ctrl+C / görev yöneticisi) | Uygulamada "Kişi sayımı çalışmıyor" | |
| Işıklar kapalı / loş | `lowLight` → "Işık az, kişi sayısı güvenilir olmayabilir" | |
| 2 saat kesintisiz (K7) | Kopma yok, bellek artışı yok | |
| Ağ izleme (K8) | Servis broker dışında bir yere veri göndermiyor | |

Yazılım tarafında otomatik doğrulanan kısım (10.12.2026, sahte kamera akışıyla): kamera kopması → `no_signal`
**0,3 sn**; geri gelme → sayım **3 sn**; sayı değişimi → yayın **~6 sn**; servis SIGKILL → LWT anında.

## 6. Kabul ölçütleri

- [ ] Sensör değişikliği uygulamada en geç 3 saniyede görünüyor
- [ ] 30 dakikalık sürekli kullanımda bağlantı kopmuyor ve uygulama akıcı
- [ ] Tüm uyarılar doğru durumda ve doğru metinle geliyor, yanlış alarm yok
- [ ] Sunum senaryosu baştan sona kesintisiz yapılabiliyor
