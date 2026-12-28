# EMQX Cloud ile bulut broker kurulumu

AeroClass'ın parçaları (üç ESP32 sensör düğümü — Sol, Orta, Sağ —, kamera ile kişi sayım servisi, mobil uygulama ve
web paneli) aynı MQTT broker'ı üzerinden haberleşir. Proje **tamamen EMQX Cloud üzerinde** çalışır: mobil ve web,
verileri EMQX'ten okur; ESP32'ler verileri EMQX'e yazar. Bu belge broker olarak **EMQX Cloud Serverless** (ücretsiz plan) kurulumunu anlatır.

> **Tek dağıtım kuralı.** Düğüm yazılımındaki sunucu adresi (`MQTT_SUNUCU`), kişi sayım servisinin `MQTT_HOST`'u ve
> uygulamadaki broker adresi **aynı EMQX dağıtımını** göstermelidir. Farklı dağıtımlara bağlanan parçalar birbirini
> görmez: uygulama "bağlı" görünür ama düğümlerden veri gelmez.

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

- Her yerden erişilir (okul Wi-Fi'ı, hotspot, mobil veri); sınıfta sunucu çalıştırmak gerekmez.
- Bağlantı şifrelidir (TLS) ve kullanıcı adı + şifre zorunludur. Herkese açık deneme sunucularında (HiveMQ, test
  broker'ları) herkes her mesajı okuyabildiği için uygulamadan kaldırıldılar; eski ayarda bunlardan biri kayıtlıysa
  uygulama simülasyona döner ve EMQX adresinin yazılmasını ister.
- İnternet giderse sistem durur. Düğüm yazılımı bu durumda sınıf bilgisayarındaki yedek broker'a geçebilir
  (`baglanti: "yerel"`); uygulama bunu düğüm listesinde "yerel broker" olarak gösterir.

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
| `aeroclass-sol` | Sol ESP32 (`aeroclass_sol.ino`) — başlıklar: `aeroforge/aeroclass/d101/sol-01/…` |
| `aeroclass-orta` | Orta ESP32 (`aeroclass_orta.ino`) — `…/orta-01/…` |
| `aeroclass-sag` | Sağ ESP32 (`aeroclass_sag.ino`) — `…/sag-01/…` (Türkçe karakter yok) |
| `vision` | Kişi sayım servisi (`vision/.env`) |
| `aeroclass-uygulama` | Telefondaki uygulama ve web paneli (Ayarlar › EMQX Cloud bağlantısı). Eski kurulumlarda `app` adıyla açılmış olabilir; ad serbesttir. |

Düğüm kullanıcıları ve şifreleri düğüm yazılımının içinde hazırdır; yazılımı yazan kişi bunları kendi dağıtımında
oluşturmuştur. Uygulama ve servis kullanıcılarını **aynı dağıtıma** eklemek yeterlidir.

Ayrı kullanıcılar sayesinde biri sızarsa yalnızca o şifre değiştirilir. Her ESP32'nin **Client ID**'si de farklı
olmalı (ör. `aeroclass-sol-<MAC son 4 hane>`); iki cihaz aynı Client ID ile bağlanırsa EMQX birini sürekli koparır.

**API anahtarı ne işe yarar?** EMQX konsolundaki *API Key*, broker'ı **yönetmek** (REST API ile kullanıcı eklemek,
istatistik okumak) içindir; cihazlar onunla bağlanmaz. ESP32'ler yukarıdaki **kullanıcı adı + şifre** ve **CA
sertifikası** ile TLS 8883'ten bağlanır. API anahtarını cihaz koduna koymaya gerek yoktur.

**İsteğe bağlı, önerilir: yetkilendirme (Authorization).** Varsayılan olarak her kullanıcı her başlığa yazabilir.
Daha sıkı kurulum için *Access Control → Authorization* bölümünde:

| Kullanıcı | Yayınlayabilir | Abone olabilir |
| --- | --- | --- |
| `aeroclass-sol` | `aeroforge/aeroclass/d101/sol-01/#` | Aşağıdaki düğüm aboneliği (kendi `komut`u: `sol-01/komut`) |
| `aeroclass-orta` | `aeroforge/aeroclass/d101/orta-01/#` | Aşağıdaki düğüm aboneliği (`orta-01/komut`) |
| `aeroclass-sag` | `aeroforge/aeroclass/d101/sag-01/#` | Aşağıdaki düğüm aboneliği (`sag-01/komut`) |
| `vision` | `aeroclass/+/occupancy`, `aeroclass/+/status/vision`, `aeroclass/+/analysis`, `aeroclass/+/status/analysis`, `aeroclass/+/roomstate`, `aeroclass/+/status/roomstate`, `aeroclass/+/report/#`, `aeroclass/+/status/recorder`, `aeroclass/+/diag/#`, `aeroforge/aeroclass/d101/sinif/doluluk` | `aeroclass/+/cmd/vision`, `aeroclass/+/occupancy`, `aeroclass/+/analysis`, `aeroclass/+/diag/#`, `aeroforge/aeroclass/d101/#` |
| `aeroclass-uygulama` | `aeroclass/+/cmd/#` | `aeroforge/aeroclass/d101/#`, `aeroclass/#` |

Düğüm aboneliği (FW 0.6, üç düğüm aynı): kendi `…/<düğüm>/komut` başlığı, `aeroforge/aeroclass/d101/sol-01/telemetri`,
`aeroforge/aeroclass/d101/sag-01/telemetri` ve `aeroforge/aeroclass/d101/sinif/doluluk`. Yazılım güncellenince bu
liste değişebilir; emin değilsen düğüm kullanıcılarına kural yazma, yalnızca uygulama ve servis kullanıcılarını sınırla.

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

## 4. Mobil uygulama ve web paneli

**Ayarlar › Veri kaynağı › Canlı (MQTT)**, sonra **EMQX Cloud bağlantısı** bölümünde:

| Alan | Değer |
| --- | --- |
| Broker adresi | `wss://xxxxxxxx.ala.<bölge>.emqxsl.com:8084/mqtt` (Overview › MQTT Address, düğümlerle aynı dağıtım) |
| Sensör konu kökü (3 ESP32) | `aeroforge/aeroclass/d101` (yazılımdaki `MQTT_KOK/SINIF_ID`) |
| Kişi sayımı öneki / Sınıf kimliği | `aeroclass` / `sinif-101` (servisin `.env` dosyasıyla aynı) |
| Kullanıcı adı / şifre | `aeroclass-uygulama` / şifresi |

**Kaydet ve bağlan**. Adreste yaygın bir hata varsa (yanlış port, `/mqtt` eksik, `wss://` yerine `ws://`, herkese
açık deneme sunucusu) uygulama kaydetmeden önce uyarır. Web panelinde şifre yalnızca o tarayıcıda saklanır.

## 5. ESP32 düğümleri (Sol, Orta, Sağ)

Düğümler arkadaşımızın yazılımını (FW 0.6) çalıştırır. Sunucu adresi, düğüm kullanıcıları, şifreler ve CA
sertifikası `.ino` dosyalarının içinde hazırdır; bu dosyalar **depoya ve herkese açık bir yere yüklenmez**. Yüklemeden
önce yalnızca her dosyanın başındaki `WIFI_SSID` / `WIFI_SIFRE` düğümlerin bağlanacağı ağa göre değiştirilir.
Arduino IDE adımları: [DONANIM.md](DONANIM.md#düğüm-yazılımını-yükleme-arduino-ide). Mesajlar ve uygulamanın
kullandığı alanlar: [MQTT_SOZLESMESI.md](MQTT_SOZLESMESI.md).

Düğüm şifreli bağlantıdan önce saati internetten (NTP) alır; ilk açılışta birkaç saniye beklemesi normaldir.

**Okul Wi-Fi'si uygun değilse:** Okul ağları çoğunlukla 8883/8084 portlarını ya da "giriş sayfası" (captive portal)
olan ağlara cihaz bağlanmasını engeller. Bu durumda ESP32'ler ve sınıftaki bilgisayar bir telefonun ya da dizüstü
bilgisayarın **erişim noktasına** (hotspot) bağlanır; EMQX Cloud internette olduğu için başka hiçbir ayar değişmez.
ESP32 yalnızca **2,4 GHz** ağa bağlanır: hotspot bandını 2,4 GHz (ya da "uyumluluğu artır") yap.

## Sorun giderme

| Belirti | Neden | Çözüm |
| --- | --- | --- |
| `check_mqtt`: Adres bulunamadı | `MQTT_HOST` yanlış | Konsoldaki Address'i başında `mqtts://` olmadan yaz |
| `check_mqtt`: Porta ulaşılamadı | Okul/kurum ağı 8883'ü engelliyor | Telefonun mobil veri paylaşımıyla dene; çalışırsa ağ yöneticisinden 8883 ve 8084 için izin iste |
| `check_mqtt`: Sertifika doğrulanamadı | CA dosyası yok/yanlış ya da bilgisayarın saati yanlış | `MQTT_CA_FILE` yolunu ve Windows saatini kontrol et |
| Oturum reddedildi (yetkisiz) | Kullanıcı adı/şifre yanlış ya da izin yok | Access Control'deki kullanıcıyı ve şifreyi kontrol et |
| Uygulama: "Kullanıcı adı veya şifre yanlış" | Uygulama kullanıcısının bilgileri hatalı ya da kullanıcı o dağıtımda yok | Ayarlar › EMQX Cloud bağlantısı alanlarını ve konsoldaki kullanıcıyı kontrol et |
| Uygulama bağlı, kişi sayısı geliyor ama düğümler "bekleniyor" | Uygulama başka bir dağıtıma bağlı ya da **Sensör konu kökü** farklı | Adresin düğüm yazılımındaki sunucuyla aynı olduğunu ve kökün `aeroforge/aeroclass/d101` olduğunu kontrol et; **Akış** ekranında düğüm mesajları görünmeli |
| ESP32 Seri Monitör: MQTT `durum 4` / `durum 5` | Kullanıcı adı/şifre ya da yetki | Konsolda `aeroclass-sol/orta/sag` kullanıcısını kontrol et |
| ESP32 Seri Monitör: Wi-Fi bağlanmıyor | Ağ adı/şifre yanlış ya da ağ 5 GHz | `.ino` içindeki `WIFI_SSID` / `WIFI_SIFRE`'yi ve hotspot bandını (2,4 GHz) kontrol et |
| Düğüm bağlanıyor, kopuyor, yine bağlanıyor | Aynı yazılım iki karta yüklendi (aynı Client ID) | Her karta kendi dosyasını yükle (Sol, Orta, Sağ) |
| Düğüm "bağlı" ama veri yok | Yetkilendirme kuralı başlığa izin vermiyor | İzin tablosunu kontrol et ya da düğüm kullanıcılarından kuralı kaldır |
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
