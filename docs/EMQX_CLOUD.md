# EMQX Cloud ile bulut broker kurulumu

AeroClass'ın parçaları (üç ESP32 sensör düğümü — Sol, Orta, Sağ —, kamera ile kişi sayım servisi, mobil uygulama ve
web paneli) aynı MQTT broker'ı üzerinden haberleşir. Proje **tamamen EMQX Cloud üzerinde** çalışır: mobil ve web,
verileri EMQX'ten okur; ESP32'ler verileri EMQX'e yazar. Bu belge broker olarak **EMQX Cloud Serverless** (ücretsiz plan) kurulumunu anlatır.
Yerel Mosquitto ile kurulum için bkz. [KURULUM.md](KURULUM.md).

```mermaid
flowchart LR
  SOL[ESP32 Sol] -- "MQTT + TLS<br/>8883" --> EMQX[(EMQX Cloud<br/>Serverless)]
  ORTA[ESP32 Orta] -- "8883" --> EMQX
  SAG[ESP32 Sağ] -- "8883" --> EMQX
  VIS[Kişi sayım servisi<br/>sınıftaki bilgisayar] -- "MQTT + TLS<br/>8883" --> EMQX
  EMQX -- "WebSocket + TLS<br/>8084" --> APP[AeroClass<br/>uygulaması]
  EMQX -- "WebSocket + TLS<br/>8084" --> WEB[Web paneli]
```

## Neden EMQX Cloud?

| | EMQX Cloud (ücretsiz) | Yerel Mosquitto | Herkese açık deneme broker'ları |
| --- | --- | --- | --- |
| Ücret | 0 $ (aylık kota içinde) | Ücretsiz, açık kaynak | Ücretsiz |
| Erişim | Her yerden (mobil veri dahil) | Yalnızca aynı ağ | Her yerden |
| Güvenlik | Şifreli (TLS) + kullanıcı adı/şifre zorunlu | Yerel ağla sınırlı | Herkes her şeyi okur |
| Kullanım şartı | Üretimde kullanılabilir, %99,9 çalışma taahhüdü | — | Yalnızca öğrenme/deneme; üretim yasak |
| İnternet giderse | Sistem durur | Çalışmaya devam eder | Sistem durur |

**Ücretsiz kota** (EMQX fiyat sayfası, Aralık 2026): ayda 1 milyon oturum dakikası, 1 GB veri, 1 milyon kural
işlemi. AeroClass için tahmini kullanım: 3 ESP32 + servis + 2 istemci 7/24 bağlı ≈ ayda 260.000 oturum dakikası
(kotanın ~%26'sı). Veri: 3 düğüm 10 sn'de bir ~200 bayt ≈ ayda 160 MB yayın; EMQX hem gelen hem giden trafiği sayar,
iki istemci açıkken toplam ≈ 500–600 MB. Bu yüzden ESP32'lerin gönderim aralığı **10 sn** olmalı (2 sn'de bir
gönderirlerse kota ilk haftada dolar). Uygulama ve panel yalnızca açıkken bağlı kalır.

**Gizlilik:** Buluta yalnızca sensör ölçümleri ve **anonim kişi sayısı** gider. Kamera görüntüsü sınıftaki
bilgisayarda işlenir, buluta gönderilmez. Uygulamadaki canlı görüntü telefona yerel ağdan doğrudan gelir; EMQX'e
yalnızca adresi ve erişim anahtarı yazılır (bu yüzden görüntü kotayı da tüketmez). Dağıtım bölgesi olarak AB'de (ör. Frankfurt) bir bölge seçilmesi önerilir.

## 1. Hesap ve dağıtım (senin yapacakların)

1. <https://www.emqx.com/en/cloud> adresinden ücretsiz hesap aç (e-posta doğrulaması gelir).
2. Konsolda **New Deployment** → **Serverless** planını seç.
   - Bölge: AB'de bir bölge (listede varsa Frankfurt).
   - Ad: `aeroclass`.
   - Harcama limiti (Spend Limit): **0** bırak. Böylece kota dolsa bile ücret çıkmaz; dağıtım durdurulur.
     EMQX'in sayfalarına göre 0 limitle kredi kartı gerekmez (kayıt ekranında farklı bir şey istenirse dur ve haber ver).
3. Dağıtım açılınca **Overview** sayfasından şunları not et:
   - **Address**: `xxxxxxxx.ala.<bölge>.emqxsl.com` biçiminde (başında `mqtts://` olmadan)
   - **MQTT over TLS/SSL port**: `8883`
   - **WebSocket over TLS/SSL port**: `8084`
4. Aynı sayfadan **CA Certificate** dosyasını indir (`emqxsl-ca.crt`).

## 2. Kullanıcılar (her cihaza ayrı)

**Access Control → Authentication → Add** ile her cihaza ayrı kullanıcı oluştur. Her birine farklı, uzun bir şifre
ver (şifreleri kimseyle mesajla paylaşma, sohbete ya da ekran görüntüsüne koyma):

| Kullanıcı adı | Nerede kullanılır |
| --- | --- |
| `aeroclass-sol` | Sol ESP32 (`secrets.h`) — başlık: `telemetry/sol`, `status/sol` |
| `aeroclass-orta` | Orta ESP32 (`secrets.h`) — başlık: `telemetry/orta`, `status/orta` |
| `aeroclass-sag` | Sağ ESP32 (`secrets.h`) — başlık: `telemetry/sag`, `status/sag` (Türkçe karakter yok: `sag`) |
| `vision` | Kişi sayım servisi (`vision/.env`) |
| `app` | Telefondaki uygulama ve web paneli (Ayarlar → MQTT broker) |
| `esp32` | Eski tek düğümlü kurulum (v1). Üç düğüme geçilince silinebilir. |

Ayrı kullanıcılar sayesinde biri sızarsa yalnızca o şifre değiştirilir. Her ESP32'nin **Client ID**'si de farklı
olmalı (ör. `aeroclass-sol-<MAC son 4 hane>`); iki cihaz aynı Client ID ile bağlanırsa EMQX birini sürekli koparır.

**API anahtarı ne işe yarar?** EMQX konsolundaki *API Key*, broker'ı **yönetmek** (REST API ile kullanıcı eklemek,
istatistik okumak) içindir; cihazlar onunla bağlanmaz. ESP32'ler yukarıdaki **kullanıcı adı + şifre** ve **CA
sertifikası** ile TLS 8883'ten bağlanır. API anahtarını cihaz koduna koymaya gerek yoktur.

Ayrı kullanıcılar sayesinde biri sızarsa yalnızca o şifre değiştirilir.

**İsteğe bağlı, önerilir: yetkilendirme (Authorization).** Varsayılan olarak her kullanıcı her başlığa yazabilir.
Daha sıkı kurulum için *Access Control → Authorization* bölümünde:

| Kullanıcı | Yayınlayabilir | Abone olabilir |
| --- | --- | --- |
| `aeroclass-sol` | `aeroclass/+/telemetry/sol`, `aeroclass/+/status/sol` | — |
| `aeroclass-orta` | `aeroclass/+/telemetry/orta`, `aeroclass/+/status/orta` | — |
| `aeroclass-sag` | `aeroclass/+/telemetry/sag`, `aeroclass/+/status/sag` | — |
| `vision` | `aeroclass/+/occupancy`, `aeroclass/+/status/vision`, `aeroclass/+/diag/#` | `aeroclass/+/cmd/vision`, `aeroclass/+/diag/#` |
| `app` | `aeroclass/+/cmd/#` | `aeroclass/#` |
| `esp32` (eski) | `aeroclass/+/telemetry`, `aeroclass/+/status/esp32` | — |

İzin kuralı yanlış yazılırsa EMQX mesajı sessizce düşürür (cihaz "bağlı" görünür ama veri gelmez). Kuralları ekledikten
sonra web panelinin **Veri akışı** sayfasında üç düğümden de mesaj geldiğini kontrol et.

## 3. Kişi sayım servisi

1. İndirdiğin `emqxsl-ca.crt` dosyasını `vision\certs\` klasörüne koy (klasör yoksa oluştur).
2. `vision\.env` içinde:

   ```ini
   MQTT_HOST=xxxxxxxx.ala.<bölge>.emqxsl.com
   MQTT_PORT=8883
   MQTT_USER=vision
   MQTT_PASS=<vision kullanıcısının şifresi>
   MQTT_TLS=auto
   MQTT_CA_FILE=certs/emqxsl-ca.crt
   ```

3. Bağlantıyı dene (kamera gerekmez):

   ```bash
   .\.venv\Scripts\python.exe -m tools.check_mqtt
   ```

   Beş satırın hepsi `[ OK ]` olmalı. İlk `[HATA]` satırı sorunun kaynağını ve ne yapılacağını yazar.

4. Servisi başlat: `.\.venv\Scripts\python.exe person_counter.py --show`. Günlükte
   `MQTT bağlı: …emqxsl.com:8883 [şifreli]` görünmeli.

## 4. Mobil uygulama

**Ayarlar → Veri kaynağı → Canlı (MQTT)**, sonra **MQTT broker** bölümünde:

| Alan | Değer |
| --- | --- |
| Hazır ayar | **EMQX Cloud** (adres şablonunu doldurur) |
| Broker adresi | `wss://xxxxxxxx.ala.<bölge>.emqxsl.com:8084/mqtt` |
| Kullanıcı adı / şifre | `app` / şifresi |
| Konu öneki / Sınıf kimliği | `aeroclass` / `sinif-101` (servis ve ESP32'ler ile aynı) |

**Kaydet ve bağlan**. Adreste yaygın bir hata varsa (yanlış port, `/mqtt` eksik, `wss://` yerine `ws://`) uygulama
kaydetmeden önce uyarır. Eski APK'larda bu uyarılar yoktur ama aynı alanlara elle yazarak bağlanılabilir.

## 5. ESP32 düğümleri (Sol, Orta, Sağ)

Her düğümün kodunda (şifreler `secrets.h` dosyasında; bu dosya depoya **eklenmez**):

```cpp
#define MQTT_HOST "xxxxxxxx.ala.<bölge>.emqxsl.com"
#define MQTT_PORT 8883
#define MQTT_USER "aeroclass-sol"          // Orta: aeroclass-orta, Sağ: aeroclass-sag
#define MQTT_PASS "<o kullanıcının şifresi>"
#define NODE_ID   "sol"                    // başlık adı: sol / orta / sag
// Yayın:  aeroclass/sinif-101/telemetry/<NODE_ID>   (QoS 0, 10 sn'de bir)
// LWT:    aeroclass/sinif-101/status/<NODE_ID>      {"online":false}, retained
```

`MQTT_CA_CERT` bölümüne `emqxsl-ca.crt` dosyasının tamamı (`-----BEGIN CERTIFICATE-----` ve
`-----END CERTIFICATE-----` satırları dahil) yapıştırılır ve `WiFiClientSecure::setCACert()` ile verilir.
`PubSubClient` kullanılıyorsa `client.setBufferSize(512)` gerekir (varsayılan 256 bayt, Sol düğümün paketi sığmaz).

ESP32 şifreli bağlantıdan önce saati internetten (NTP) alır; ilk açılışta birkaç saniye beklemesi normaldir. JSON
biçimi ve alanlar için bkz. [MQTT_SOZLESMESI.md](MQTT_SOZLESMESI.md); kontrol listesi [YOL_HARITASI.md](YOL_HARITASI.md)'de.

**Okul Wi-Fi'si uygun değilse:** Okul ağları çoğunlukla 8883/8084 portlarını ya da "giriş sayfası" (captive portal)
olan ağlara cihaz bağlanmasını engeller. Bu durumda ESP32'ler ve sınıftaki bilgisayar telefonun **mobil erişim
noktasına** (hotspot) bağlanır; EMQX Cloud internette olduğu için başka hiçbir ayar değişmez. ESP32 yalnızca
**2,4 GHz** ağa bağlanır: telefonda hotspot bandını 2,4 GHz (ya da "uyumluluğu artır") yap.

## Sorun giderme

| Belirti | Neden | Çözüm |
| --- | --- | --- |
| `check_mqtt`: Adres bulunamadı | `MQTT_HOST` yanlış | Konsoldaki Address'i başında `mqtts://` olmadan yaz |
| `check_mqtt`: Porta ulaşılamadı | Okul/kurum ağı 8883'ü engelliyor | Telefonun mobil veri paylaşımıyla dene; çalışırsa ağ yöneticisinden 8883 ve 8084 için izin iste |
| `check_mqtt`: Sertifika doğrulanamadı | CA dosyası yok/yanlış ya da bilgisayarın saati yanlış | `MQTT_CA_FILE` yolunu ve Windows saatini kontrol et |
| Oturum reddedildi (yetkisiz) | Kullanıcı adı/şifre yanlış ya da izin yok | Access Control'deki kullanıcıyı ve şifreyi kontrol et |
| Uygulama: "Kullanıcı adı veya şifre yanlış" | `app` bilgileri hatalı | Ayarlar → MQTT broker alanlarını düzelt |
| ESP32 durum kodu `-2`, `TLS hatası: …` | Sertifika eksik/yanlış ya da port yanlış | `MQTT_CA_CERT` tam yapıştırıldı mı, `MQTT_PORT 8883` mü? |
| ESP32 durum kodu `4` veya `5` | Kullanıcı adı/şifre ya da yetki | `aeroclass-sol/orta/sag` kullanıcısını ve şifresini kontrol et |
| Düğüm bağlanıyor, kopuyor, yine bağlanıyor | İki cihaz aynı Client ID'yi kullanıyor | Her ESP32'ye farklı Client ID ver |
| Düğüm "bağlı" ama veri yok | Yetkilendirme kuralı başlığa izin vermiyor ya da paket 256 baytı aşıyor | İzin tablosunu ve `setBufferSize(512)`'yi kontrol et |
| Kota hızla doluyor | Gönderim aralığı kısa | ESP32'lerde aralığı 10 sn yap |
| Her şey birden durdu | Aylık kota doldu (limit 0 olduğu için dağıtım durduruldu) | Konsolda **Usage** sayfasına bak. Yeni ayda **kendiliğinden yeniden başlamaz**; konsoldan elle başlat |
| Uzun aradan sonra hiçbir şey bağlanmıyor | 30 gün hiç bağlantı olmayan dağıtım otomatik durdurulur | Konsoldan dağıtımı yeniden başlat |

## Kaynaklar

- EMQX fiyatlandırma ve ücretsiz kota: <https://www.emqx.com/en/pricing>
- Serverless bağlantı rehberi (yalnızca TLS, kimlik doğrulama zorunlu): <https://docs.emqx.com/en/cloud/latest/deployments/port_guide_serverless.html>
- EMQX Cloud ile ESP32 bağlantısı: <https://docs.emqx.com/en/cloud/latest/connect_to_deployments/esp32.html>
- Başlangıç: <https://docs.emqx.com/en/cloud/latest/quick_start/introduction.html>
- Harcama limiti ve kota dolunca durma (SSS): <https://docs.emqx.com/en/cloud/latest/faq/deploy.html>
- Beklenmedik ücretten kaçınma: <https://www.emqx.com/en/blog/smart-spending-how-to-avoid-unexpected-costs-with-emqx-serverless>
