# Test planı

Testler uygulama ve donanım tamamlandıktan sonra topluca yapılır. Her maddenin sonucunu işaretleyin;
başarısız olanlar için bir [hata kaydı](https://github.com/erenkadiroglu/AeroClass/issues/new/choose) açın.

## 1. Otomatik testler

```bash
cd app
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
  - [ ] Havalandırma → CO₂ düşüyor, pencere krokide açık
- [ ] Fan: Elle modda hız seçimi Akış'ta "Komut" olarak görünüyor ve fan durumu güncelleniyor
- [ ] Grafikler: üç aralık da dolu; dokunup kaydırınca değer ve saat görünüyor
- [ ] Ölçüm detay ekranı açılıyor, eşikler ve son değerler doğru
- [ ] Uyarılar: rozet sayısı artıyor, sekme açılınca sıfırlanıyor; "Temizle" çalışıyor
- [ ] Ayarlar: eşik değişikliği önerileri anında etkiliyor; "Varsayılan" geri alıyor
- [ ] Tema: Sistem / Koyu / Açık; açık temada tüm metinler okunaklı
- [ ] Uygulama kapatılıp açılınca ayarlar korunuyor
- [ ] Android'de "Animasyonları kaldır" açıkken fan ve akış animasyonları duruyor
- [ ] Ekran okuyucu (TalkBack) ile Panel'deki ölçümler anlamlı okunuyor

## 3. Uygulama (canlı mod, simülatörle)

`npm run simulate -- --url mqtt://localhost:1883` çalışırken:

- [ ] `ws://<IP>:9001` ile bağlantı; rozet "Canlı"
- [ ] Simülatör kapatılınca (Ctrl+C) Akış'ta düğümler kırmızıya dönüyor (LWT)
- [ ] Simülatör zorla öldürülünce (`kill -9`) 30 sn içinde "Sensörlerden veri gelmiyor" uyarısı
- [ ] Broker kapatılıp açılınca uygulama kendiliğinden yeniden bağlanıyor
- [ ] Yanlış broker adresinde anlaşılır hata mesajı
- [ ] `mosquitto_pub` ile bozuk JSON gönderilince Akış'ta "Şemaya uymuyor", uygulama çökmüyor
- [ ] HiveMQ (`wss://broker.hivemq.com:8884/mqtt`) ile mobil veri üzerinden bağlantı

## 4. Donanım

| Test | Yöntem | Beklenen | Sonuç |
| --- | --- | --- | --- |
| Güç | LM2596 çıkışı multimetreyle | 5,0 V ± 0,1 | |
| BH1750 | Sensörü elle kapat / fenerle aydınlat | < 10 lx / > 1000 lx | |
| DHT11 | Avuç içine al | Sıcaklık ve nem yükselir | |
| DS18B20 ×2 | Sırayla elle ısıt | Doğru alan (dış/menfez) değişir | |
| INMP441 | Sessiz oda / el çırpma, telefon ses ölçerle karşılaştır | Fark < 5 dB | |
| MQ-135 | Isınma sonrası nefes ver | CO₂ belirgin yükselir, sonra düşer | |
| MC-38 pencere/kapı | Mıknatısı ayır | Uygulamada 2 sn içinde "Açık" | |
| Fan PWM | Elle %0, %50, %100 | Devir sırasıyla artar | |
| Fan otomatik | CO₂'yi yükselt | Fan kendiliğinden hızlanır | |
| Wi-Fi kopması | Hotspot'u kapat-aç | ESP32 kendiliğinden yeniden bağlanır | |
| Uzun süre | 2 saat çalıştır | Kopma, bellek sorunu, yeniden başlama yok (`uptime` artıyor) | |

## 5. Kişi sayımı

| Senaryo | Beklenen | Sonuç |
| --- | --- | --- |
| Boş sınıf | 0 | |
| 1, 5, 10 kişi oturuyor | ± 1 | |
| Kişiler birbirini kısmen kapatıyor | Sayı ani düşüş yapmıyor (medyan) | |
| Kapıdan koridordan geçen (ROI tanımlıysa) | Sayılmıyor | |
| Işıklar kapalı / loş | Belirt (gece görüşü kızılötesi) | |
| Kamera bağlantısı kesilip geri geliyor | Servis kendiliğinden yeniden bağlanıyor | |

## 6. Kabul ölçütleri

- [ ] Sensör değişikliği uygulamada en geç 3 saniyede görünüyor
- [ ] 30 dakikalık sürekli kullanımda bağlantı kopmuyor ve uygulama akıcı
- [ ] Tüm uyarılar doğru durumda ve doğru metinle geliyor, yanlış alarm yok
- [ ] Sunum senaryosu baştan sona kesintisiz yapılabiliyor
