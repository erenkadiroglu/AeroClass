# Sunum senaryosu (7–8 dakika)

## Hazırlık (sunumdan önce)

- [ ] Telefon şarjlı, ekran parlaklığı yüksek, **Rahatsız etme** kapalı (bildirimler görünsün)
- [ ] Telefon ekranı projeksiyona yansıtılıyor (Android: Ekran yansıtma / scrcpy ile bilgisayara)
- [ ] Broker, ESP32 ve kişi sayım servisi çalışıyor; uygulama **Canlı** modda, Akış ekranında iki düğüm yeşil
- [ ] Yedek: canlı sistem çalışmazsa **Ayarlar → Simülasyon**'a geçmek 2 saniye sürer
- [ ] Pencere sensörü (MC-38) elle açılıp kapatılabilecek konumda
- [ ] Web paneli öğretmen bilgisayarında açık (aynı broker'a bağlı); istenirse **Sınıf ekranı** projeksiyonda

## Akış

### 1. Problem (45 sn)

"Sınıflarda CO₂ birkaç ders içinde 1500 ppm'i geçiyor; bu seviyede dikkat ve öğrenme performansı belirgin
şekilde düşüyor. Gürültü ve yetersiz ışık da benzer etki yapıyor. Ama bunları kimse görmüyor ve fark
edildiğinde geç kalınmış oluyor."

### 2. Çözüm ve mimari (1 dk)

[MIMARI.md](MIMARI.md) şemasını gösterin: sensörler → ESP32 → MQTT → uygulama; kamera → kişi sayımı → MQTT.
Vurgulanacaklar:

- Bileşenler yalnızca bir veri sözleşmesiyle haberleşir.
- Kamera görüntüsü yalnızca bellekte anlık işlenir; kaydedilmez, paylaşılmaz. Dışarıya yalnızca anonim kişi sayısı
  çıkar (gizlilik; kurum izniyle ve sınıfta bilgilendirme notuyla kullanılır).
- Uygulama sadece veri göstermez; ne yapılması gerektiğini söyler.

### 3. Canlı demo — Panel (2 dk)

1. **Panel**: Sınıf krokisi. Oturan kişiler kamera sayımından geliyor. Ortam skoru ve öneriler.
2. **Pencereyi açın** (MC-38'deki mıknatısı ayırın): krokide pencere açılır, öneri değişir.
3. Krokiyi **sola kaydırın**: sınıfın canlı görüntüsü, kişiler kutu içinde (görüntü yalnızca yerel ağda).
4. Kameranın önünden **bir kişi çıksın**: kişi sayısı ve dolu sıra sayısı anında azalır; web panelinde de.
5. **Ellerinizi çırpın / konuşun**: gürültü yükselir, ölçüm satırında durum değişir.
6. **MQ-135'e nefes verin** ya da çakmak gazı (yakmadan): CO₂ yükselir → "Sınıf havasız, hemen
   havalandırın" önerisi ve telefon bildirimi. Pencere açıksa öneri "açık tutun" olur.
7. **Kişi sayımı → anahtarı kapatın** (gizlilik): sayı "Sayım duraklatıldı" olur, web panelinde de aynı anda;
   uyarı üretilmez. Tekrar açın.

### 4. Akış sekmesi (1 dk)

"Arka planda ne oluyor?" sorusunun cevabı:

- Veri akış şemasında her mesaj bir nokta olarak sensörden uygulamaya akar; sayımı duraklatma komutu ters yönde gider.
- Mesaj günlüğünde gerçek MQTT mesajlarına dokunup içeriğini gösterin.
- Saniyedeki mesaj sayısı, toplam veri, bağlantı süresi.

### 5. Grafikler ve uyarılar (1 dk)

- 5 dk / 30 dk / 24 sa görünümleri; yeşil bant **iyi aralığı**, kesikli çizgiler Kötü / Kritik sınırlarını gösterir;
  grafiğe dokunup kaydırarak değer okuma. Altında "İyi aralık dışında" geçen sürenin oranı.
- Analiz kartlarında **"Nasıl hesaplandı?"** açılarak yöntem gösterilebilir (formül, eşik, veri kaynağı).
- Raporlar: günlük karne ve ders raporu **PDF** olarak paylaşılır (mobil) / yazdırılır (web).
- Uyarılar sekmesinde geçmiş: aynı uyarı 10 dakikada bir tekrarlanır, anlık sıçramalar uyarı üretmez.

### 6. Kapanış (45 sn)

- Ayarlar: sınırlar kurum ihtiyacına göre değiştirilebilir; birden fazla sınıf için sınıf kimliği.
- Geliştirme olanakları: NDIR CO₂ sensörü, birden çok sınıfın tek ekranda izlenmesi, ders programıyla
  ilişkilendirme, havalandırma sistemine röle ile bağlanma.

## Muhtemel sorular

| Soru | Cevap |
| --- | --- |
| MQ-135 gerçekten CO₂ mü ölçüyor? | Hayır; gazlara duyarlı bir dirençtir ve CO₂ eşdeğeri **tahmin** eder. Kalibrasyonla eğilimi doğru gösterir. Mutlak doğruluk için NDIR sensör (SCD40) önerilir. |
| Neden MQTT? | Sürekli akan küçük mesajlar için hafif, düşük gecikmeli, IoT standardı; cihaz kopmasını LWT ile bildirir. |
| Kamera görüntüsü nereye gidiyor? | Hiçbir yere; bilgisayarın belleğinde anlık işlenir, yalnızca sayı yayımlanır. Görüntü işlemek yine de kişisel veri işlemedir; kurum izni alındı ve sınıfta bilgilendirme notu var. |
| Kamera koparsa ne olur? | Servis 1 sn içinde "görüntü yok" bildirir; uygulama kişi sayısını "bilinmiyor" gösterir, eski sayıyı göstermez. Kamera gelince birkaç saniyede sayım devam eder. |
| Karanlıkta sayım? | Kamera gece görüşüne geçer, doğruluk düşer; uygulama "Işık az, kişi sayısı güvenilir olmayabilir" uyarısı verir. |
| Neden ESP32'de kişi sayımı yapılmadı? | Gerçek zamanlı nesne tespiti için yeterli işlem gücü ve bellek yok. |
| İnternet giderse? | Bulut broker (EMQX Cloud) kullanıldığında sistem durur; aynı kod yerel Mosquitto ile internetsiz de çalışır, yalnızca adres değişir. |
| Neden bulut broker? | Uygulama okul dışından da (mobil veriyle) çalışır. Bağlantı TLS ile şifreli, her cihazın ayrı kullanıcısı var. EMQX Cloud'un ücretsiz planı bu ölçeğe yeter (aylık kotanın ~%17'si). |
| Bulutta kişisel veri var mı? | Hayır. Buluta yalnızca sensör ölçümleri ve anonim kişi sayısı gider; kamera görüntüsü sınıftaki bilgisayardan çıkmaz. |
| Uygulama kapalıyken uyarı gelir mi? | Uygulama açık veya arka plandayken gelir. Tamamen kapalıyken bildirim için sunucu tarafı (push) gerekir; ileride eklenebilir. |
| Eşikler neye göre? | ASHRAE 62.1/55 (hava, konfor), WHO (gürültü), EN 12464-1 (aydınlatma). |
