# Değişiklik günlüğü

Sürümler [Anlamsal Sürümleme](https://semver.org/lang/tr/) kurallarına uyar.

## [Yayımlanmadı]

## [1.13.0] — 2026-12-29

Makine Öğrenmesi projesinin öneri bölümü (Emine'nin bölümü) uygulamaya eklendi (mobil). Üç bölüm tek öneride birleşir:
kameradan ölçülen odak, klima ve sensör durumu, CO₂ ve sıcaklık tahmini.

### Eklendi

- **Öneriler:** hava, pencere ve ara için kural yerine model önerisi. "Neden?" sayıları açar; simülasyonda "Uygula" düğmesi
  öneriyi yerine getirir. Başlığın altında ders süresi ve tahmin edilen ara zamanı yazar.
- **Analiz ekranı:** CO₂ tahmini (LSTM), sıcaklık tahmini (Random Forest), ara zamanı, ders kalitesi, havanın düzelme
  süresi ve sonraki ders kartları.
- **Simülasyonda gerçek kamera:** Ayarlar'da EMQX bilgileri girilmişse ortam simülasyondayken de kamera analizi programı
  dinlenir; canlı görüntü, durum ve ifadeler görünür. Uygulama bu bağlantıdan hiçbir şey yayımlamaz.
- Simülasyonda klima, sıcaklık sensörü ve genel durum modelleri uygulamanın içinde çalışır.

### Bilinmesi gerekenler

- Kamera programı bağlı değilse odak üretilmez: kamera ekranı boş kalır, ara zamanı ders süresinden hesaplanır ve gerekçede
  "Odak ölçülmüyor" yazar.
- Canlı modda tahminler yalnızca gerçek dersliklerle eğitilen modellerden gelir. Simülasyon modundaki CO₂ modeli gerçek
  dersliklerle eğitilip simülasyon verisiyle uyarlandı; sıcaklık, klima ve genel durum modelleri simülasyon verisiyle
  eğitildi. Bu sonuçlar gerçek sınıf için başarı ölçüsü değildir.

### Düzeltildi

- **Uyarılar ekranı (mobil ve web):** ekran ilk değerlendirmeden önce açılınca geliştirme modunda çıkan "getSnapshot" uyarısı
  giderildi.

## [1.12.0] — 2026-12-28

Sunumda insanlar canlı kameradan, sınıfın ortamı hazırlanmış senaryodan gelir; uygulama ikisini birlikte gösterir (mobil).

### Eklendi

- **Analiz ekranı:** sınıf durumu kartı, bilgisayardaki panelde açık olan senaryonun o anki sonucunu gösterir. Üstünde
  "Senaryo" etiketi, adı ve saati yazar; yalnızca senaryoda çalışan modeller görünür.
- **Kamera analizi ekranı:** canlı görüntünün altında ortam senaryosunun tek satırlık özeti.
- `roomstate` mesajında isteğe bağlı `scenario`, `co2`, `sensorPeople`, `extra` alanları. Sınıfta gerçek sensör sonucu varsa
  senaryo gönderilmez; panel kapanınca senaryo telefondan kalkar.

### Düzeltildi

- Hiç sensör ölçümü yokken "Ani değişimler" kartı "sensörler tutarlı ölçüyor" demiyor; veri bekleyenler arasında duruyor.

## [1.11.0] — 2026-12-28

Makine Öğrenmesi projesinin sınıf durumu modelleri (Hüseyin'in bölümü) uygulamaya bağlandı (mobil).

### Eklendi

- **Analiz ekranında "Makine öğrenmesi: sınıf durumu" kartı:** klima açık mı (olasılığıyla), sıcaklık sensörü sağlam mı
  (değilse nedeni), sınıfın genel durumu ("Dolu, serin gün" gibi). Yeterli ölçüm yoksa neyin eksik olduğu yazar;
  servis hiç bağlanmadıysa kart görünmez.
- Yeni başlıklar `aeroclass/<sınıf>/roomstate` ve `status/roomstate` (sözleşmede "Sınıf durumu").
- `vision/.env`: dış hava için isteğe bağlı `SINIF_KONUM`.

### Düzeltildi

- EMQX yetki tablosunda `vision` kullanıcısının kayıt servisi için gereken izinleri eksikti (raporlar, düğüm ölçümleri).

## [1.10.0] — 2026-12-28

Makine Öğrenmesi projesinin kamera analizi uygulamaya bağlandı (mobil; web paneli veri katmanını paylaşır).

### Eklendi

- **Kamera analizi ekranı:** kamera görüntüsü, istatistikler ve yüz ifadeleri aynı anda, kaydırmadan tek ekranda.
  Üstte canlı görüntü (her kişinin köşeleri durumunun renginde, altında durumu ve ifadesi), altında sınıfın durumu
  (odaklanmış, dikkati dağınık, uykulu), kişi, yüzü okunan, ortalama yorgunluk, durum dağılımı ve altı yüz ifadesi;
  bilgisayardaki ML panelinin sağ sütunuyla aynı bilgiler ve metinler. Yatay tam ekranda görüntü ve sayılar yan yana.
  Panel ekranında tek satırlık özet, Kişi sayımı ekranında bağlantı.
- **Canlı görüntü** kişi sayımındaki gibi yalnızca yerel ağdan ve erişim anahtarıyla, yalnızca ekran açıkken.
- Yeni başlıklar `aeroclass/<sınıf>/analysis` ve `status/analysis` (sözleşmede "Kamera analizi"). Veri akışı
  ekranında "Kamera analizi · sınıfın özeti" olarak görünür.

## [1.9.0] — 2026-12-13

Anlaşılırlık sürümü: her ekran, sunumda açıklama gerektirmeden okunabilsin diye (mobil, web ve kayıt servisi 1.5.2).

### Eklendi

- **"Nasıl hesaplandı?"**: her analiz kartında dokununca açılan yöntem açıklaması; ilk cümle sade Türkçe, yanında
  hedef ("Hedef: saatte en az 5 kez", "Sınır: 1.000 ppm").
- **Hedef aralıklar** değerlerin yanında: panel kutucukları, ölçüm detayı ve Sınıf ekranı ("Hedef: 20–26 °C").
- **Grafiklerde yeşil "iyi aralık" bandı**; "İyi aralık dışında" oranı artık tam bu bantla hesaplanır.
- **"—" yerine neden**: "Sol düğüm çevrimdışı", "MQ-135 ısınıyor (~3 dk)", "BH1750 arızalı" gibi.
- **Veri tazeliği**: bağlantı rozeti "Canlı · son veri 3 sn önce" yazar, 30 sn'den eski veride uyarı rengine
  döner; simülasyonda belirgin "Simülasyon · örnek veri" rozeti.
- **Kişi sayımı ekranında grafik** doğrudan görünür (5 dk / 30 dk / 24 sa), ayrı düğmeye gerek yok.
- **Mobilde PDF**: günlük karne ve ders raporu PDF olarak paylaşılır (WhatsApp, e-posta, Drive). Web yazdırma
  sayfası da aynı PDF düzenini kullanır.
- Bekleyen analizler tek satırda toplanır ("N analiz için veri bekleniyor", dokununca neden listesi).

### Değişti

- **Tek durum sözlüğü:** İyi · Dikkat · Kötü · Kritik (eskiden Uyarı/Ciddi karışıyordu). "Eşik" yerine "sınır".
- **Ölçüm adları:** Isı → Sınıf termometresi, Menfez → Klima menfezi, Aydınlık → Işık; her ölçümün sensörü ve
  düğümü yazılı ("MQ-135 · Sol ve Sağ düğüm"). CSV başlıkları da yeni adlarla.
- **Sınıf ekranı (projeksiyon):** daha büyük değerler, her kutucukta durum etiketi ve hedef, önerilerde açıklama.
- Panelde skorun yanındaki ikinci durum etiketi kaldırıldı (skor "Dikkat" derken başlığın "Kötü" demesi
  karışıklık yaratıyordu). Sayfa alt başlıkları bir cümleyle ne gösterildiğini söyler; küçük başlık yazıları
  büyüdü, koyu bantta kontrast arttı.
- Webde mesaj günlüğü kendi içinde kayar, sayfayı uzatmaz.

### Düzeltildi

- Skor yöntem metninde CO₂ ağırlığı %40 yazıyordu; doğrusu %35.
- Geç gelen ölçüm noktası grafiğin ve "Son değerler" listesinin sonuna ekleniyordu; artık zaman sırasına girer.
- Mobil grafik notu CO₂ ve gürültüde "ortalama" diyordu; bu ikisinde düğümlerin en yükseği kullanılır.
- "1 dk içinde sonra", "0 dk'da normale döndü", "−0,0" gibi yazım hataları.

## [1.8.1] — 2026-12-13

### Değişti

- **Klima algılama eşiği 4 °C'den 3 °C'ye indi** (uygulama, web ve kayıt servisi 1.5.1). Menfez sınıftan en az
  3 °C sıcaksa klima "ısıtıyor", 3 °C soğuksa "soğutuyor" sayılır. Canlıda klima çalışırken "Kapalı" görünüyordu;
  3 °C, kapalı klimadaki sensör payının (±0,5 °C × 2, tavanda toplanan sıcak hava) üstünde, kısılmış inverter
  klimanın farkının altında kalır.
- **Klima verimliliği kartı** artık menfez ve sınıf sıcaklığını ve aradaki farkı yazar; sıcaklıklardan biri son
  3 dakikadır gelmiyorsa "Kapalı" yerine "veri bekleniyor" gösterir.

## [1.8.0] — 2026-12-13

Analiz ve Raporlar ekranlarının yeni görünümü (mobil ve web birlikte). Ortak tasarım dili: az renk, çizgi yerine
boşluk ve ton farkı, ekranda tek birincil eylem (mürekkep rengi), büyük rakamlar ve başlıklar Saira Condensed.

### Değişti

- **Anlık analiz:** üstte koyu "gece bandı": ortam skoru ve son 10 dakikadaki gidişatı, skoru neyin düşürdüğünü
  gösteren yığılmış çubuk (ciddi bir sorun skoru sınırladıysa o pay da ayrı gösterilir), anlık CO₂ / kişi /
  sıcaklık ve yapılacak tek şey (en önemli öneri). Bölümler arasında çiplerle süzme.
- **Kartlar:** durum renkli şerit yerine yumuşak rozet (İyi / Dikkat / Uyarı / Kritik), büyük değer, sade açıklama.
  CO₂ tahmini kartında son 30 dakikanın grafiği, bugünkü hızla eşiğe kadar kesikli tahmin çizgisi ve uyarı eşiği;
  havalandırma kartında pencere açılınca ve sonra CO₂ çubukları.
- **Raporlar:** büyük harf notlu günlük karne (dünkü skora göre değişim, ders sayısı, CO₂ uygun süre, en kalabalık
  an, israf), "Günün akışı" zaman çizelgesi (dersler notlarıyla, CO₂ ve gürültü aşımları ayrı şeritlerde), not
  kutulu ders listesi (webde tablo), sütun grafikli son 7 gün (A sınırı çizgisiyle), 6 tonluk doluluk çizelgesi
  ve renk ölçeği, eşik ihlalleri listesi. Webde "Yazdır / PDF" birincil düğme.
- **Genel:** pill biçimli sekme düğmesi, webde koyu kenar menüsü, çizgisiz kartlar, birincil düğmeler mürekkep
  renginde, ekran başlıkları ve büyük rakamlar Saira Condensed. Koyu tema da aynı dili izler.

### Eklendi

- Ortak katmanda ekran yardımcıları (birim testli): `scoreHero` (skor paneli), kart grafik verisi (`chart`,
  `compare`), `dayTimeline` (günün akışı), `longDate`, `scoreChange`, `heatStep`.

## [1.7.0] — 2026-12-13

Toplanan verilerin işlenmesi: anlık analizler, veritabanı ve raporlar. Yeni özellikler hem mobil uygulamada hem web
panelinde vardır (ortak `mobile/src/domain` katmanı).

### Eklendi

- **Analiz sekmesi** (mobil alt menü, web kenar çubuğu). "Anlık analiz" bölümü ölçümlerden şunları hesaplar:
  - _Tahmin:_ CO₂'nin uyarı/kritik eşiğe kaç dakikada ulaşacağı (son 10 dk'nın eğimi), sıcaklığın hedef aralığa
    varış süresi, mevcut kalabalıkla CO₂'nin nereye gideceği. CO₂ 20 dk içinde eşiğe varacaksa yeni bir öneri
    çıkar ("CO₂ yakında eşiği aşacak").
  - _Havalandırma ve enerji:_ pencere açılınca CO₂'nin ne kadar ve ne hızla düştüğü, hava değişim hızı (ACH,
    iz gazı azalma yöntemi; hedef ≥ 5/sa), boş sınıfta çalışan klima/yanan ışık ve pencere açıkken klima (dk ve
    yaklaşık kWh), klima verimliliği (menfez–oda farkı ve odanın ısınma hızı), gün ışığı önerisi.
  - _Doluluk:_ kişi başı CO₂ artışı (pencere kapalıyken ölçülen, modelle karşılaştırılır).
  - _Veri kalitesi:_ anomali tespiti (ani sıçrama / kalıcı kayma), Sol↔Sağ ve Orta↔Sağ düğüm karşılaştırması
    (sabit fark varsa kalibrasyon uyarısı), düğüm güvenilirliği (kesinti sayısı, en uzun kesinti, sinyal gücü).
  - _Skor:_ ortam skorunun ölçüm başına kırılımı (puanı en çok ne düşürüyor) ve son 24 saatin skor grafiği.
  - _Önerilerin sonucu:_ her önerinin uygulanıp uygulanmadığı ve işe yarayıp yaramadığı (ör. "pencere açıldı,
    CO₂ 10 dk'da %28 düştü").
- **Kayıt servisi ve veritabanı** (kişi sayım servisi 1.5.0): sınıf bilgisayarında ölçümler ve kişi sayısı
  dakikalık olarak SQLite'a yazılır (`vision/data/aeroclass.db`, görüntü yok). Servis kamera servisiyle birlikte
  başlar; ayrıca `python -m aeroclass_vision.recorder` ile tek başına çalışır, `rapor` ve `csv` komutları vardır.
- **Raporlar** (Analiz › Raporlar): günlük karne (A–F not, skor, öne çıkanlar), ders başı/sonu tespiti ve ders
  raporu, eşik ihlali günlüğü, son 7 gün, haftalık doluluk çizelgesi (hafta günü × saat). Kayıt servisi raporları
  `report/day`, `report/lessons`, `report/week` başlıklarına retained yayımlar; durumu `status/recorder`'dadır.
  Simülasyon kipinde ekranda "örnek rapor" gösterilir.
- **Rapor paylaşma:** mobilde karne ve ders raporu paylaşma menüsüyle (WhatsApp, e-posta…) metin olarak gönderilir;
  webde panoya kopyalanır, `.txt` indirilir ya da yazdırılır ("PDF olarak kaydet"). Web adresi
  `#/analiz/raporlar` doğrudan Raporlar'ı açar.

## [1.6.0] — 2026-12-13

### Değişti

- **Kapasite artık sunucuda ayarlanıyor:** Sınıf kapasitesi uygulamada ve web panelde gösterilmez ve Ayarlar ›
  Eşikler'den kaldırıldı. Panelde "Kişi" kutucuğu yalnızca mevcut sayıyı gösterir (`24`, eskiden `24/30`); kişi
  sayımı sayfasındaki "/ 30 kişi" ve doluluk çubuğu, grafikteki kapasite çizgisi kaldırıldı. Kapasiteyi kişi sayım
  servisi `.env` dosyasındaki `ROOM_CAPACITY` (varsayılan 30) ile belirler ve her `occupancy` mesajında
  `capacity` alanıyla gönderir; uygulamalar bunu yalnızca "Kapasite aşıldı" uyarısında kullanır. Alan isteğe
  bağlıdır: eski servis sürümünde 30 varsayılır.
- **Veri akışı günlüğünde sensör adları:** Mesajlar "Sensör" yerine düğüm ve sensörlerle adlandırılır, ör.
  "Sol düğüm · ölçüm — DS18B20 ısı · BH1750 ışık · MC-38 pencere · INMP441 ses · MQ-135 hava", "Orta düğüm ·
  sensör sağlığı", "Kamera · kişi sayımı — 24 kişi (YOLO)". Süzgeçteki "Sensör" düğmesinin adı "Ölçümler" oldu.

### Eklendi

- **Telefona aktar (QR):** Web paneli Ayarlar'da canlı moddayken bir QR kod gösterir. Telefon kamerasıyla
  okutulunca mobil uygulamanın Ayarlar ekranı aynı broker adresi, kullanıcı adı ve konu kökleriyle dolu açılır;
  şifre QR'a konmaz, telefonda girilir. Böylece mobil ve web aynı verileri gösterir.
- Kişi sayım servisi 1.4.0: `ROOM_CAPACITY` ayarı (0 = gönderme).

## [1.5.0] — 2026-12-12

Sensör düğümlerinin gerçek yazılımına (FW 0.6) uyum. Kişi sayımının uygulamaya giden mesajları değişmedi; servis
ayrıca düğümlere sınıf durumunu gönderir.

### Değişti

- **Veri sözleşmesi v3:** Uygulama ve web paneli üç ESP32'nin yazılımının kendi şemasını okur:
  `aeroforge/aeroclass/d101/{sol-01,orta-01,sag-01}/{telemetri,durum,saglik,olay,ozet}`. Türkçe ve iç içe alanlar
  (`ic.sicaklik_c`, `hava.eco2_ppm`, `pencere_1_acik` …) uygulamanın veri modeline çevrilir; `null` "ölçüm yok"
  demektir, bozuk bir alan mesajın geri kalanını geçersiz kılmaz. Saat ayarsız (`ts: 0`) ve bağlantısız (`rssi: 0`)
  değerler yok sayılır.
- **Yalnızca EMQX Cloud:** Ayarlar'daki HiveMQ ve yerel Mosquitto hazır ayarları kaldırıldı; bölüm adı "EMQX Cloud
  bağlantısı". Varsayılan adres bir şablondur (`wss://ADRES:8084/mqtt`). Eski ayarda herkese açık bir deneme sunucusu
  kayıtlıysa uygulama simülasyona döner ve EMQX adresinin yazılmasını ister.
- Yeni ayar: **Sensör konu kökü** (varsayılan `aeroforge/aeroclass/d101`). Kişi sayımı öneki ve sınıf kimliği ayrı
  kalır.
- Simülasyon ve komut satırı simülatörü (`npm run simulate`) yazılımla aynı biçimde yayın yapar; simülatörde
  `--url` zorunlu, `--root` ile ayrı bir kök seçilebilir.

### Eklendi

- **Kişi sayım servisi 1.3.0 → düğümlere sınıf durumu:** Servis `aeroforge/aeroclass/d101/sinif/doluluk` başlığına
  (retained) `ders` / `bos` / `bilinmiyor` yazar; düğümler boş ve aydınlık sınıfta "lambalar kapatılabilir" der.
  `bos` için 30 sn kesintisiz 0 kişi gerekir; kamera görüntü vermezse ya da sayım duraklatılırsa `bilinmiyor`.
  Düğüm paketindeki sınıf PC'si programı aynı başlığa yazıyorsa servis geri çekilir. Yeni ayar `SENSOR_ROOT`
  (`0` = kapalı). EMQX'te `vision` kullanıcısına bu başlık için yayın ve abonelik izni gerekir.
- **Sensör arızası:** Yazılımın sağlık tablosu (`saglik`) ve arıza listesi düğüm listesinde ("Arıza: BH1750 ışık
  (bulunamadı)") ve "Sol düğümde sensör arızası" önerisinde gösterilir.
- **MQ-135 kalibrasyonu:** Yazılım kalibrasyon isterse "Hava kalitesi sensörü kalibre edilmeli" önerisi (Seri
  Monitör'den `kalibre` komutu).
- Ölçüm satırlarında **hissedilen sıcaklık**, **ses etkinliği** (sessiz / ders işleniyor / hareketli) ve CO₂ için
  ısınma/kalibrasyon durumu; pencere çipinde Orta düğümün **havalandırma önerisi**.
- Düğüm listesinde yazılım sürümü ve yedek (yerel) broker'a bağlı düğüm bilgisi.
- Veri akışında **Olay / özet** kanalı (`olay`, `ozet` mesajları).
- Simülasyon senaryosu **Sensör arızası** (Sol BH1750 bulunamadı).

### Kaldırıldı

- Sözleşme v2 sensör başlıkları (`aeroclass/sinif-101/telemetry/<düğüm>`, `status/<düğüm>`) ve v1 tek düğüm
  (`telemetry`, `status/esp32`). Depodaki `firmware/esp32-sensor-node` artık kullanılmıyor.

### Düzeltildi

- Kişi sayımı mesajlarındaki sürüm alanı her yerde `v: 1`: uygulama duraklatma komutunu `v: 2` ile gönderiyor,
  servis ve belgeler `1` diyordu. Alan okunmadığı için davranış değişmedi; Ayarlar › Hakkında artık "Kişi sayımı v1"
  gösterir.

## [1.4.0] — 2026-12-11

### Eklendi

- **Üç sensör düğümü** (Sol, Orta, Sağ): veri sözleşmesi **v2**. Her ESP32 kendi başlığına (`telemetry/sol|orta|sag`,
  `status/sol|orta|sag`) yalnızca kendi sensörlerini gönderir; mobil ve web son 30 sn'de veri veren düğümleri
  birleştirir (sıcaklık/nem/ışık/ısı/menfez ortalama, ses ve CO₂ en yüksek). Eski tek düğüm (`telemetry`,
  `status/esp32`) hâlâ kabul edilir.
- **İki pencere sensörü** (`windows: [P1, P2]`; `window1`/`window2` ve eski `window` da kabul edilir). Öneriler hangi
  pencerenin açık olduğunu söyler.
- **Isı** (`roomTemp`, sınıf içi DS18B20) ve **Menfez** (`ductTemp`, tavan kliması kanalı) ayrı ölçümler. Menfez − sınıf
  farkından klimanın ısıttığı / soğuttuğu / kapalı olduğu çıkarılır. Yeni öneriler: klima çalışırken pencere açık, boş
  sınıfta klima açık, iki sıcaklık sensörü arasında büyük fark, bir düğümden veri gelmiyor.
- **Yeni sınıf krokisi** (mobil ve web): Pencere 1 ve Pencere 2 ayrı, tavan kliması ve menfez, üç düğüm (durum noktası
  ve son değerler), kamera simgesinde durum noktası (canlıysa yeşil); altında renk + metinli durum şeridi. Kapı ve fan
  kaldırıldı.
- **Sensör düğümleri listesi**: her düğümün durumu, sensörleri, son veri zamanı, Wi-Fi sinyali ve çalışma süresi.
- **Grafiklerde analiz**: her grafikte en düşük / ortalama / en yüksek, eğilim (yükseliyor / düşüyor / sabit), değişim
  hızı (birim / 10 dk), eşik dışında geçen süre ve aşım sayısı; **Düğümler** düğmesiyle Sol/Orta/Sağ ayrı çizgiler;
  **karşılaştırmalı analiz** (kişi × CO₂, menfez × ısı, kişi × gürültü, DHT11 × DS18B20) iki eksenli grafik ve
  korelasyon özeti. Web'de **CSV indir** (dakikalık ortalamalar, Excel uyumlu).
- **Tam ekran canlı görüntü**: mobilde görüntünün sağ altındaki düğmeyle yatay tam ekran (durum çubuğu gizli,
  dokununca denetimler); web'de fare üstüne gelince beliren düğme, çift tıklama ya da F tuşu ile tam ekran.
- Veri akışı şeması üç düğümü ayrı ayrı gösterir.

### Değişti

- Kamera görüntüsündeki büyük siyah bilgi kutusu yerine sağ altta küçük, yarı saydam etiket ("12 kisi 4.0 fps");
  ayrıntılı kutu yalnızca bilgisayardaki `--show` penceresinde kalır.
- Dış ortam ısısı (`outTemp`) ve "dışarısı soğuk" mantığı kaldırıldı. Fan şimdilik yok (uygun fan bulunursa geri
  eklenecek).
- Simülasyon ve simülatör betiği üç düğümü (her biri kendi bağlantısı ve LWT'siyle), termostatlı klimayı, iki pencereyi
  ve "Sağ düğüm koptu" / "Klima açıkken pencere açık" senaryolarını taklit eder; varsayılan gönderim aralığı 10 sn.
- Panel ölçüm ızgarası 8 ölçüm için 4 sütun.

### Düzeltildi

- Aynı saniyede gelen düğüm paketleri grafiğe ayrı nokta olarak eklenip zikzak çiziyordu; artık tek nokta sayılır.

## [1.3.0] — 2026-12-11

### Eklendi

- **Web paneli** (`web/`, geliştiren Emine KOCA): öğretmen bilgisayarı ve projeksiyon için masaüstü arayüz. Panel,
  kişi sayımı, grafikler, ölçüm detayı, veri akışı, uyarılar, ayarlar ve projeksiyon için sınıf ekranı. Mobil
  uygulamanın 1.2.0 özellikleriyle uyumlu: kroki ↔ canlı kamera sekmesi, sayımı duraklatma/sürdürme (telefonla
  eşzamanlı), uçtan uca kamera teşhisi, "canlı / 12 sn önce" göstergesi, EMQX Cloud ön ayarı ve broker adresi
  denetimi. Canlı görüntü yalnızca yerel ağdan alınır; sekme arka plandayken kapanır, https'te karışık içerik
  algılanıp yeni sekmede açma önerilir.
- **Ortak veri hattı** (`mobile/src/services/pipeline.ts`): ayrıştırma, değerlendirme, uyarı ve cihaz zaman aşımı
  kuralları mobil ve web için tek yerde; web paneli bunları kopyalamadan `../mobile/src` içinden derler.
- Pencereye göre yeni öneriler: CO₂ kritikken pencere açıksa "açık tutun", havalandırma bitip sınıf soğuyunca
  "pencereyi kapatın", boş sınıfta pencere açık kalmışsa hatırlatma.
- Ana sayfada **Işık** durum kutucuğu; CI'da web derleme işi.

### Değişti

- **Depo yapısı Mobil / Web olarak ikiye ayrıldı:** mobil uygulama `app/` yerine `mobile/` klasöründe; web paneli
  `web/` klasöründe. Komutlar `cd mobile` ile çalıştırılır.
- **Sensör kapsamı:** pencere, ısı (dış ortam), ışık, ses, sıcaklık ve nem, hava kalitesi ve menfez sıcaklığı.
  **Kapı sensörü ve fan yok.** Veri sözleşmesinden `door`, `fan` alanları ve `cmd/fan` başlığı çıkarıldı; eski firmware bu
  alanları gönderse de paket reddedilmez, alanlar yok sayılır. `window` isteğe bağlı oldu (gelmezse "—").
- Fan denetimi, kapı/fan kutucukları ve krokideki fan/kapı durumu kaldırıldı; simülasyon yalnızca pencereyle
  havalandırır.
- **Varsayılan tema aydınlık** (mobil ve web). Daha önce "Sistem" seçili kalmış kurulumlar aydınlığa geçer; koyu
  tema Ayarlar › Görünüm'den seçilebilir. Aydınlık palet yenilendi (daha açık zemin, kart gölgeleri, küçük yazılarda
  WCAG AA kontrastı).
- Simülatör betiği (`npm run simulate`) `cmd/vision` ile sayımı duraklatmayı destekler.

### Düzeltildi

- Web paneli (1.0.0 tabanlı) kişi sayımı duraklatıldığında ya da kamera koptuğunda eski sayıyı donmuş halde
  gösteriyor ve yanlışlıkla "Kişi sayımı çalışmıyor" uyarısı veriyordu; artık mobil ile aynı `useOccupancy` kuralını
  kullanır.
- Web panelinde bilgisayar saati farklıyken kişi sayısının "bayat" görünmesi.

## [1.2.0] — 2026-12-11

### Eklendi

- **Uygulamada canlı kamera görüntüsü** (Kamera ve kişi sayımı › Canlı görüntüyü aç): tespit kutuları, sayım
  alanı ve sayı çizili. Görüntü broker'dan ve buluttan **geçmez**; kişi sayım servisi yerel ağda anahtarlı bir
  MJPEG sunucusu açar (`PREVIEW_PORT`, varsayılan 8090), telefon aynı Wi-Fi'deyse doğrudan oradan izler. Broker'a
  yalnızca adres ve her başlangıçta değişen anahtar yazılır (`status/vision` → `preview`, isteğe bağlı alan; sözleşme
  v1 ile uyumlu). Anahtarsız istek reddedilir, en fazla 3 izleyici, görüntü yalnızca biri izlerken üretilir, sayım
  duraklatılınca durur. İsteğe bağlı baş bölgesi bulanıklaştırma (`PREVIEW_BLUR_FACES`).
- **Panelde kroki ↔ kamera**: sınıf krokisi sola kaydırılınca (ya da altındaki "Kamera" sekmesine dokununca) canlı
  görüntüye geçilir. Görüntü yalnızca o sayfa ekrandayken açılır; geri kaydırınca, başka sekmeye geçince ya da
  uygulama arka plana alınınca bağlantı kapanır.
- **"Canlı" göstergesi**: panelde ve kişi sayımı ekranında sayının ne kadar yeni olduğu ("canlı" / "12 sn önce").
- Windows'ta servisin bilgisayar açılınca kendiliğinden başlaması: `vision/scripts/otomatik-baslat-ac.bat`
  (geri almak için `otomatik-baslat-kapat.bat`).

### Değişti

- **Kişi sayısı anında güncellenir** (önce ~5–10 sn): işlem hızı 4 kare/sn, medyan penceresi 10 sn yerine 1,5 sn,
  sayı değiştiği anda yayımlanır; değişmezse 5 sn'de bir tekrar gönderilir. Broker trafiği sabit 2 sn aralığa göre azalır.
- Kişi sayım servisinde çizim kodu `render.py`'ye ayrıldı; bilgisayardaki önizleme penceresi ve telefondaki görüntü
  aynı çizimi kullanır.

### Düzeltildi

- Bilgisayarın saati telefonunkinden farklıysa kişi sayısı yanlışlıkla "bayat" görünebiliyordu; yaş artık mesajın
  telefona ulaştığı andan ölçülür.

## [1.1.0] — 2026-12-11

### Eklendi

- **EMQX Cloud (bulut broker) desteği**: kişi sayım servisi ve ESP32 için şifreli bağlantı (TLS, `MQTT_TLS`,
  `MQTT_CA_FILE` / `MQTT_CA_CERT`), anlaşılır Türkçe bağlantı hataları, `tools.check_mqtt` bağlantı testi
  (adres → port → TLS → oturum → mesaj gidiş-dönüş). Uygulamada "EMQX Cloud" hazır ayarı ve hatalı broker adresi
  için kaydetmeden önce uyarılar. Kurulum: [docs/EMQX_CLOUD.md](docs/EMQX_CLOUD.md).
- **Uygulamada "Kişi sayımı" ekranı** (Ayarlar › Kamera ve kişi sayımı; paneldeki Kişi kutusu ve kişi sayısı
  ayrıntısından da açılır): anlık sayı ve doluluk, sayımı açıp kapatan anahtar, broker → servis → kamera → veri
  zincirini adım adım gösteren bağlantı teşhisi (ilk kırık halkada ne yapılacağı yazar), model, hız, güven, ışık ve
  sayım alanı bilgisi, gizlilik açıklaması.
- **Sayımı uygulamadan duraklatma**: yeni `cmd/vision` komutu (retained) ve `status/vision` içinde `paused`, `roi`
  alanları. Servis duraklatılınca kare işlemez, sayı göndermez; tercih yeniden başlatmada korunur. Duraklatma bir
  arıza sayılmaz, uyarı üretmez.
- Kişi sayım servisi: kamera durumu (`status/vision` → `camera`: `connecting` / `ok` / `no_signal`) ve
  `occupancy.lowLight` (gece görüşü / karanlık). MQTT sözleşmesi v1 ile geriye uyumlu.
- Kişi sayım servisi araçları: `tools.check_camera` (Türkçe teşhisli kamera testi), `tools.roi_picker`
  (fareyle sayım bölgesi), `tools.capture_samples` ve `tools.evaluate` (doğruluk ölçümü ve rapor).
- `IMGSZ`, `TARGET_FPS`, `SMOOTHING_SECONDS`, `STALE_AFTER`, zaman aşımı ayarları; Windows başlatıcı ve systemd birimi.
- Uygulama: kamera görüntüsü yokken krokide "Kişi sayısı bilinmiyor", "Kamera görüntüsü alınamıyor", "Kişi sayımı
  çalışmıyor" ve "Işık az" önerileri; Akış ekranında kamera ve servis durumu ayrı; kişi sayısı ayrıntısında güven,
  hız, ışık ve kaynak bilgisi.
- Simülasyon: "Kamera koptu" ve "Karanlık sınıf" senaryoları.
- Kişi sayım servisi birim testleri (73) ve CI'da çalıştırılması.
- Kamera devreye alma planı ([docs/KAMERA_PLANI.md](docs/KAMERA_PLANI.md)).

### Değişti

- Kişi sayım servisi tek dosyadan `aeroclass_vision` paketine bölündü; `person_counter.py` giriş noktası olarak kaldı.
- Varsayılan model `yolo11s.pt`: üst üste binen kişileri ayırmada `yolo11n`'den belirgin şekilde iyi
  (sentetik örtüşme testinde 48 sahnenin 37'si / 27'si), çıkarım ~1,7 kat uzun.
- Kişi sayımı varsayılan çözünürlüğü `IMGSZ=960`, varsayılan akış `stream1`; işlem hızı 2 kare/sn (sayım için
  yeterli, işlemciyi yormaz); medyan kare sayısına değil 10 saniyeye dayanır.
- Önizleme kameranın kendi hızında akar (sayım ayrı iş parçacığında); pencere ekrana sığar, yazılar sağ altta.

### Düzeltildi

- Kamera koptuğunda servis son kareyi saymaya devam ediyor ve donmuş sayıyı canlı gibi yayımlıyordu.
- Kamera hiç açılmasa bile kişi sayım düğümü "çevrimiçi" görünüyordu.
- Aynı kare tekrar tekrar işleniyor, işlem hızı yanlış raporlanıyor ve medyan filtresi etkisizleşiyordu.
- Akış donduğunda okuma süresiz bekleyebiliyordu (bağlantı/okuma zaman aşımları eklendi).
- Kimse yokken güven skoru eski değerde kalıyordu.
- Beyaz duvarlı renkli sahne yanlışlıkla kızılötesi / "az ışık" sayılıyordu; `lowLight` artık titremiyor.
- Uygulama kişi sayısını 60 sn boyunca eski değerle kullanıyor, sonra sınıfı boş çiziyordu; artık 15 sn sonra
  ve kamera yokken "bilinmiyor" kabul edilir, "Sınıf boş" ve "Kapasite aşıldı" önerileri eski sayıyla tetiklenmez.
- Dokümanlarda "kişisel veri işlenmez" ifadesi KVKK'ya uygun biçimde düzeltildi.

### Bilinen sınırlamalar

- ESP32 yazılımındaki şifreli bağlantı (`MQTT_TLS 1`) henüz derlenip cihazda denenmedi.

## [1.0.0] — 2026-12-01

### Eklendi

- Mobil uygulama: Panel (canlı sınıf krokisi, ortam skoru, öneriler, ölçümler, fan kontrolü), Grafikler,
  Akış (veri akış şeması ve MQTT mesaj günlüğü), Uyarılar ve Ayarlar ekranları
- Simülasyon modu ve demo senaryoları
- MQTT veri sözleşmesi v1 ve şema doğrulama
- Değerlendirme motoru, yerel bildirimler
- ESP32 sensör düğümü firmware'i
- Tapo C200 + YOLO kişi sayım servisi
- Mosquitto broker yapılandırması ve donanım simülatörü
- CI ve APK üretim iş akışları, dokümantasyon
