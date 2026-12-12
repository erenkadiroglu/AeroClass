# Yol haritası: üç sensör düğümü, EMQX Cloud, 1.4.0 ve 1.5.0

Bu belge, arkadaşımızın montaj rehberindeki **üç ESP32 düğümünü** (Sol, Orta, Sağ) mobil uygulama ve web paneline
bağlamak için yapılan işleri, alınan kararları ve kabul ölçütlerini toplar. 1.4.0 üç düğümü uygulamaya ekledi;
1.5.0 uygulamayı düğümlerin gerçek yazılımına (FW 0.6) bağladı.

## 1.5.0: Düğüm yazılımına (FW 0.6) uyum

Düğümlerin yazılımı hazır geldiğinde şemasının 1.4.0'daki sözleşme v2'den tamamen farklı olduğu görüldü (başka konu
kökü, Türkçe ve iç içe alanlar, `null` = ölçüm yok, ayrı `saglik` başlığı). Uygulama bu hâliyle düğümlerden hiçbir
veri göstermeyecekti.

| # | Karar | Gerekçe |
| --- | --- | --- |
| 1 | Yazılıma dokunulmaz, **uygulama yazılımın şemasını okur** (`domain/firmware.ts`) | Yazılım test edilmiş ve sahada; tek tarafta değişiklik daha az risk |
| 2 | Sensör başlıkları `aeroforge/aeroclass/d101/<düğüm>/…`; kök Ayarlar'dan değişebilir | Yazılımdaki `MQTT_KOK/SINIF_ID` ile aynı |
| 3 | Kişi sayımı başlıkları (`aeroclass/sinif-101/…`, `v` = 1) değişmez | Kamera servisi sahada çalışıyor |
| 4 | v2 sensör başlıkları ve v1 tek düğüm kaldırılır | Hiçbir cihaz göndermiyor; iki şemayı birden taşımak hata kaynağı |
| 5 | Uygulamada yalnızca **EMQX Cloud**; HiveMQ ve diğer herkese açık deneme sunucuları ile yerel Mosquitto hazır ayarı kaldırılır | Düğümler yalnızca EMQX'e bağlanır; açık sunucularda veriyi herkes okur |
| 6 | Yazılımın sağlık tablosu, arıza listesi, kalibrasyon uyarısı, hissedilen sıcaklık, ses etkinliği ve havalandırma önerisi ekranlarda gösterilir | Yazılım bunları zaten hesaplıyor; sahada arıza bulmayı hızlandırır |
| 7 | Yazılım paketi depoya eklenmez | İçinde gerçek Wi-Fi ve EMQX şifreleri var; depo herkese açık |

| İş | Çıktı | Kabul ölçütü |
| --- | --- | --- |
| Şema çevirici | `firmware.ts`: konu çözümleme, telemetri/durum/sağlık ayrıştırma | Yazılım belgesindeki örnek mesajlarla birim testleri; bozuk alan yalnızca kendisi atılır |
| Veri hattı | `<kök>/#` aboneliği, olay/özet için yeni akış kanalı, LWT'de sağlık bilgisinin korunması | Veri hattı testleri |
| Simülasyon | Uygulama içi ve komut satırı simülatörü FW 0.6 biçiminde yayın yapar; "Sensör arızası" senaryosu | Yerel broker'da uçtan uca deneme: tüm başlıklar ve biçim yazılımla aynı |
| Ayarlar (mobil + web) | EMQX Cloud bağlantısı, sensör konu kökü alanı, eski açık sunucu ayarının taşınması | Ayar testleri; eski HiveMQ ayarı simülasyona döner |
| Ekranlar | Düğüm listesinde arıza ve FW; öneriler; ölçüm satırlarında ek bilgi | Değerlendirme testleri |
| Belgeler | MQTT sözleşmesi v3, EMQX kullanıcı/izin tablosu, kurulum, donanım (Arduino IDE adımları) | |

Yapılacaklar (donanımla):

- [ ] Düğüm `.ino` dosyalarında `WIFI_SSID` / `WIFI_SIFRE` kullanılacak ağa göre düzenlenip üç karta yüklenir.
- [ ] Uygulamanın ve kişi sayım servisinin broker adresi düğüm yazılımındaki EMQX dağıtımıyla aynı yapılır; o
      dağıtımda uygulama kullanıcısı (`aeroclass-uygulama`) yoksa açılır.
- [ ] Uygulamada üç düğüm "Çevrimiçi", **Akış** ekranında `…/telemetri` mesajları "geçerli" görünür.
- [x] Düğümler sınıfın boş olup olmadığını `…/sinif/doluluk` başlığından okuyor ("lambalar kapatılabilir" önerisi).
      Kişi sayım servisi bu başlığa da yazıyor (boş / ders / bilinmiyor); sınıf PC'si programı (`aeroclass_pc.py`)
      çalışıyorsa kendiliğinden geri çekiliyor. Bkz. MQTT_SOZLESMESI.md › `sinif/doluluk`.
- [ ] Sahada: sınıf boşken ve ışıklar açıkken 30 sn sonra düğümlerden birinin "lambalar kapatılabilir" dediği görülür.

## 1. Alınan kararlar (1.4.0)

| # | Konu | Karar |
| --- | --- | --- |
| 1 | Fan | Şimdilik **yok**. Uygun bir fan bulunursa sözleşmeye geri eklenir (bkz. §8). Orta düğümde fan kodu çalışmamalı. |
| 2 | Broker | Her şey **EMQX Cloud Serverless** üzerinden. Yerel Mosquitto yalnızca yedek/geliştirme seçeneği. |
| 3 | Düğüm sayısı | **3 ESP32** (Sol, Orta, Sağ), aynı sınıfta. Uygulama tek ESP32 varsaymaz. |
| 4 | Pencere | **2 pencere kontağı** (MC-38 ×2): Pencere 1 ve Pencere 2 ayrı ayrı gösterilir. |
| 5 | Isı | DS18B20 dijital termometre, **sınıfın içindeki** sıcaklığı ölçer (±0,5 °C). |
| 6 | Menfez | DS18B20, **tavan klimasının hava kanalına** yerleştirilir; klimanın ısıttığını/soğuttuğunu gösterir. |
| 7 | Kimlik | Her düğümün EMQX'te ayrı kullanıcısı ve şifresi var: `aeroclass-sol`, `aeroclass-orta`, `aeroclass-sag`. |
| 8 | Ağ | Okul Wi-Fi'ı uygun değilse (eduroam, giriş sayfası, 8883 kapalı) ekibin hotspot'u kullanılır. |
| 9 | Çalıştırma | Kişi sayım servisi ve web paneli sınıftaki bilgisayarda çalışır; mobil ve web verileri EMQX Cloud'dan okur. |

## 2. Mimari

```mermaid
flowchart LR
  subgraph Sınıf
    SOL[ESP32 Sol<br/>BH1750 · DS18B20 Isı<br/>MC-38 ×2 · INMP441 · MQ-135]
    ORTA[ESP32 Orta<br/>DHT11 · DS18B20 Menfez]
    SAG[ESP32 Sağ<br/>BH1750 · DHT11<br/>INMP441 · MQ-135]
    CAM[Tapo C200] -- RTSP --> PC[Sınıftaki bilgisayar<br/>YOLO kişi sayımı]
  end
  SOL & ORTA & SAG -- "MQTT + TLS 8883" --> EMQX[(EMQX Cloud)]
  PC -- "MQTT + TLS 8883<br/>yalnızca sayı" --> EMQX
  EMQX -- "WSS 8084" --> MOB[Mobil uygulama]
  EMQX -- "WSS 8084" --> WEB[Web paneli]
  PC -. "canlı görüntü<br/>yalnızca yerel ağ" .-> MOB & WEB
```

Uygulama her düğümün verisini ayrı tutar ve **sınıf değerini** şu kurallarla hesaplar (son 30 sn'de veri göndermeyen
düğüm hesaba katılmaz, diğerleriyle devam edilir):

| Ölçüm | Kaynak düğümler | Sınıf değeri |
| --- | --- | --- |
| Sıcaklık, nem (DHT11) | Orta, Sağ | Ortalama |
| Isı (DS18B20) | Sol | Ortalama (tek sensör) |
| Menfez (DS18B20) | Orta | Ortalama (tek sensör) |
| Işık (BH1750) | Sol, Sağ | Ortalama |
| Ses (INMP441) | Sol, Sağ | **En yüksek** (gürültülü bölge kaçmasın) |
| Hava kalitesi (MQ-135) | Sol, Sağ | **En kötü** (ısınan sensör hariç) |
| Pencere (MC-38 ×2) | Sol | Pencere 1, Pencere 2; biri açıksa "açık" |

Kural yalnızca alan adına bakar; bir sensör başka düğüme taşınırsa uygulamada değişiklik gerekmez.

## 3. Veri sözleşmesi

1.4.0'da tasarlanan sözleşme v2 (`aeroclass/sinif-101/telemetry/<düğüm>`) 1.5.0'da düğüm yazılımının kendi şemasıyla
değiştirildi. Güncel hâli: [MQTT_SOZLESMESI.md](MQTT_SOZLESMESI.md) (v3).

## 4. İş paketleri (1.4.0)

| İP | İş | Çıktı | Kabul ölçütü |
| --- | --- | --- | --- |
| 1 | Sözleşme v2 ve ortak veri katmanı | `domain/nodes.ts`: düğüm adı çözümleme, birleştirme; şema `roomTemp`, `windows` | Birim testleri: ortalama/en yüksek/en kötü, bayat düğüm dışlama, ısınan MQ-135, eski tek başlık |
| 2 | Bağlantı ve düğüm durumu (mobil + web) | `telemetry/+` aboneliği; düğüm başına çevrimiçi durumu, son veri, sinyal, çalışma süresi; "Sağ düğümden veri gelmiyor" uyarısı | Bir düğüm kapanınca yalnızca o düğüm çevrimdışı görünür, ölçümler diğerleriyle sürer |
| 3 | Sınıf krokisi | Kapı/fan yok; Pencere 1–2 açık/kapalı; Sol/Orta/Sağ düğümleri sensörleriyle; kamera ve düğümlerde yeşil/gri durum noktası; menfezde klima durumu | Her nesnenin durumu renk + simge + metinle okunur (renk körlüğüne uygun) |
| 4 | Kamera görüntüsü | Görüntü üstündeki büyük siyah kutu yerine küçük, yarı saydam bilgi etiketi; **tam ekran**: mobilde yatay, web'de tarayıcı tam ekranı | Tam ekrandan çıkınca dikey/normal düzene dönülür; görüntü yine yalnızca yerel ağdan gelir |
| 5 | Grafikler ve analiz | Aralık istatistikleri (en düşük/ortalama/en yüksek, eşik dışı süre, eğilim); düğüm karşılaştırma grafiği; iki ölçümü üst üste çizme (ör. kişi × CO₂, menfez × ısı); web'de CSV dışa aktarma | 5 dk / 30 dk / 24 sa aralıklarının hepsinde çalışır |
| 6 | Simülasyon | Üç düğümlü simülasyon (sınıf klimalı, iki pencere); yeni senaryolar: "Sağ düğüm koptu", "Klima çalışırken pencere açık" | Donanımsız sunumda tüm ekranlar dolu görünür |
| 7 | Klima analizi | Menfez ile ısı farkından klima durumu: ısıtıyor / soğutuyor / kapalı; öneriler (klima açıkken pencere açık, boş sınıfta klima, sınıf sıcakken ısıtma sürüyor) | Değerlendirme testleri |
| 8 | Belgeler ve teslim | MQTT sözleşmesi v2, EMQX yetki tablosu, DONANIM pin tabloları, düğüm entegrasyon notu; testler, PR, APK | `typecheck`, tüm testler ve web derlemesi geçer; APK derlenir |

## 5. Düğüm yazılımı

Düğümler arkadaşımızın yazılımını (FW 0.6) çalıştırır; başlıklar, JSON, LWT, NTP, 10 sn aralık ve sensör sağlık
denetimi yazılımda hazırdır. Yükleme adımları: [DONANIM.md](DONANIM.md#düğüm-yazılımını-yükleme-arduino-ide).

Doğrulama: EMQX konsolu › **Monitor › Clients** ekranında üç düğüm bağlı görünmeli; uygulamada **Akış** ekranında
`aeroforge/aeroclass/d101/sol-01/telemetri` gibi başlıklar "geçerli" olarak işaretlenmeli.

## 6. EMQX yetkilendirme

Kullanıcılar ve izin tablosu: [EMQX_CLOUD.md](EMQX_CLOUD.md#2-kullanıcılar-her-cihaza-ayrı).

## 7. Riskler ve önlemler

| Risk | Etki | Önlem |
| --- | --- | --- |
| EMQX ücretsiz kotası (~1 GB/ay, harcama limiti 0) | Kota dolunca bağlantı kesilir | 10 sn aralık; kullanım grafiğini haftalık kontrol |
| Okul Wi-Fi'ı (eduroam, giriş sayfası, 8883 kapalı) | Düğümler bağlanamaz | Hotspot; `Test-NetConnection <Address> -Port 8883` ile önceden deneme |
| MQ-135 tahmini CO₂ verir, iki sensör farklı okur | Sol/Sağ farkı | İlk kullanımda 24–48 sa ısıtma; temiz havada ayrı ayrı kalibrasyon |
| DHT11 MQ-135'in ısısından etkilenir (Sağ düğüm) | Sıcaklık 1–3 °C yüksek | DHT11'i MQ-135'ten en az 10 cm uzağa al; uygulama DHT11–DS18B20 farkını uyarır |
| Menfez sensörü kanalda gevşer | Yanlış klima durumu | Kablo bağıyla sabitle; uygulamada menfez grafiği ile kontrol |

## 8. Sonraki adımlar (kapsam dışı)

- **Fan:** Fan bulunursa Orta düğüme `fan` (yüzde) ve `cmd/fan` geri eklenir; uygulamada kontrol kartı açılır.
- **Kalıcı geçmiş:** 24 saatten uzun analiz için EMQX veri entegrasyonu ya da bilgisayarda küçük bir kayıt servisi.
