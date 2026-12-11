# EMQX Cloud ile bulut broker kurulumu

AeroClass'ın üç parçası (ESP32 sensör düğümü, kamera ile kişi sayım servisi, mobil uygulama) aynı MQTT broker'ı
üzerinden haberleşir. Bu belge broker olarak **EMQX Cloud Serverless** (ücretsiz plan) kurulumunu anlatır.
Yerel Mosquitto ile kurulum için bkz. [KURULUM.md](KURULUM.md).

```mermaid
flowchart LR
  ESP[ESP32<br/>sensörler] -- "MQTT + TLS<br/>8883" --> EMQX[(EMQX Cloud<br/>Serverless)]
  VIS[Kişi sayım servisi<br/>sınıftaki bilgisayar] -- "MQTT + TLS<br/>8883" --> EMQX
  EMQX -- "WebSocket + TLS<br/>8084" --> APP[AeroClass<br/>uygulaması]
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
işlemi. AeroClass için tahmini kullanım: ESP32 + servis + 2 telefon 7/24 bağlı ≈ ayda 173.000 oturum dakikası
(kotanın ~%17'si), veri ≈ ayda 100 MB'ın altında. Kotayı aşmamak için uygulama yalnızca açıkken bağlı kalır.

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

**Access Control → Authentication → Add** ile üç kullanıcı oluştur. Her birine farklı, uzun bir şifre ver
(şifreleri kimseyle mesajla paylaşma, sohbete yazma):

| Kullanıcı adı | Nerede kullanılır |
| --- | --- |
| `vision` | Kişi sayım servisi (`vision/.env`) |
| `esp32` | ESP32 (`firmware/esp32-sensor-node/include/config.h`) |
| `app` | Telefondaki uygulama (Ayarlar → MQTT broker) |
| `web` (isteğe bağlı) | Web paneli (Ayarlar → MQTT broker). Açılmazsa panel `app` kullanıcısıyla da bağlanabilir. |

Ayrı kullanıcılar sayesinde biri sızarsa yalnızca o şifre değiştirilir.

**İsteğe bağlı, önerilir: yetkilendirme (Authorization).** Varsayılan olarak her kullanıcı her başlığa yazabilir.
Daha sıkı kurulum için *Access Control → Authorization* bölümünde:

| Kullanıcı | Yayınlayabilir | Abone olabilir |
| --- | --- | --- |
| `vision` | `aeroclass/+/occupancy`, `aeroclass/+/status/vision`, `aeroclass/+/diag/#` | `aeroclass/+/cmd/vision`, `aeroclass/+/diag/#` |
| `esp32` | `aeroclass/+/telemetry`, `aeroclass/+/status/esp32` | — |
| `app` | `aeroclass/+/cmd/#` | `aeroclass/#` |
| `web` (web paneli için ayrı kullanıcı açılırsa) | `aeroclass/+/cmd/vision` | `aeroclass/#` |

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
| Konu öneki / Sınıf kimliği | `aeroclass` / `sinif-101` (servis ve ESP32 ile aynı) |

**Kaydet ve bağlan**. Adreste yaygın bir hata varsa (yanlış port, `/mqtt` eksik, `wss://` yerine `ws://`) uygulama
kaydetmeden önce uyarır. Eski APK'larda bu uyarılar yoktur ama aynı alanlara elle yazarak bağlanılabilir.

## 5. ESP32

`include/config.h` içinde:

```cpp
#define MQTT_HOST "xxxxxxxx.ala.<bölge>.emqxsl.com"
#define MQTT_PORT 8883
#define MQTT_USER "esp32"
#define MQTT_PASS "<esp32 kullanıcısının şifresi>"
#define MQTT_TLS 1
```

`MQTT_CA_CERT` bölümüne `emqxsl-ca.crt` dosyasını Not Defteri ile açıp `-----BEGIN CERTIFICATE-----` ve
`-----END CERTIFICATE-----` satırları dahil tamamını yapıştır. Sonra `pio run -t upload` ve `pio device monitor`.
Seri monitörde `MQTT'ye bağlanılıyor: …:8883 (şifreli)` ardından `MQTT bağlı` görünmeli.

ESP32 şifreli bağlantıdan önce saati internetten (NTP) alır; ilk açılışta birkaç saniye
`saat henüz ayarlanmadı` yazması normaldir.

## Sorun giderme

| Belirti | Neden | Çözüm |
| --- | --- | --- |
| `check_mqtt`: Adres bulunamadı | `MQTT_HOST` yanlış | Konsoldaki Address'i başında `mqtts://` olmadan yaz |
| `check_mqtt`: Porta ulaşılamadı | Okul/kurum ağı 8883'ü engelliyor | Telefonun mobil veri paylaşımıyla dene; çalışırsa ağ yöneticisinden 8883 ve 8084 için izin iste |
| `check_mqtt`: Sertifika doğrulanamadı | CA dosyası yok/yanlış ya da bilgisayarın saati yanlış | `MQTT_CA_FILE` yolunu ve Windows saatini kontrol et |
| Oturum reddedildi (yetkisiz) | Kullanıcı adı/şifre yanlış ya da izin yok | Access Control'deki kullanıcıyı ve şifreyi kontrol et |
| Uygulama: "Kullanıcı adı veya şifre yanlış" | `app` bilgileri hatalı | Ayarlar → MQTT broker alanlarını düzelt |
| ESP32 durum kodu `-2`, `TLS hatası: …` | Sertifika eksik/yanlış ya da port yanlış | `MQTT_CA_CERT` tam yapıştırıldı mı, `MQTT_PORT 8883` mü? |
| ESP32 durum kodu `4` veya `5` | Kullanıcı adı/şifre ya da yetki | `esp32` kullanıcısını kontrol et |
| Her şey birden durdu | Aylık kota doldu (limit 0 olduğu için dağıtım durduruldu) | Konsolda **Usage** sayfasına bak. Yeni ayda **kendiliğinden yeniden başlamaz**; konsoldan elle başlat |
| Uzun aradan sonra hiçbir şey bağlanmıyor | 30 gün hiç bağlantı olmayan dağıtım otomatik durdurulur | Konsoldan dağıtımı yeniden başlat |

## Kaynaklar

- EMQX fiyatlandırma ve ücretsiz kota: <https://www.emqx.com/en/pricing>
- Serverless bağlantı rehberi (yalnızca TLS, kimlik doğrulama zorunlu): <https://docs.emqx.com/en/cloud/latest/deployments/port_guide_serverless.html>
- EMQX Cloud ile ESP32 bağlantısı: <https://docs.emqx.com/en/cloud/latest/connect_to_deployments/esp32.html>
- Başlangıç: <https://docs.emqx.com/en/cloud/latest/quick_start/introduction.html>
- Harcama limiti ve kota dolunca durma (SSS): <https://docs.emqx.com/en/cloud/latest/faq/deploy.html>
- Beklenmedik ücretten kaçınma: <https://www.emqx.com/en/blog/smart-spending-how-to-avoid-unexpected-costs-with-emqx-serverless>
