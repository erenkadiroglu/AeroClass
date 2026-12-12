# Kurulum ve devreye alma

Bu rehber donanım geldiği gün sistemi uçtan uca çalıştırmak için izlenecek adımları sırasıyla anlatır.
Her adımın sonunda neyin görülmesi gerektiği yazılıdır; bir adım tamamlanmadan sonrakine geçmeyin.

## 0. Ön koşullar

- Dizüstü bilgisayar (Windows, macOS veya Linux), Python 3.10+, Node.js 22+, Arduino IDE 2
- 2,4 GHz Wi-Fi ağı (telefonun ya da bilgisayarın hotspot'u en kolayıdır). Kamera ve sınıftaki bilgisayar aynı ağda
  olmalı; ESP32'ler ve telefon internete çıkabildiği sürece başka ağda da olabilir (EMQX Cloud internettedir).
- Telefona AeroClass APK'sı kurulu ([Sürümler](https://github.com/erenkadiroglu/AeroClass/releases) sayfasından)
- Düğüm yazılımı paketi (`aeroclass_sol/orta/sag.ino`, FW 0.6): arkadaşımızdan alınır, içinde gerçek şifreler
  olduğu için **depoya eklenmez**.

## 1. MQTT broker: EMQX Cloud

Bütün parçalar **aynı EMQX Cloud dağıtımına** bağlanır: düğümler TLS 8883, kişi sayım servisi TLS 8883, mobil
uygulama ve web paneli WebSocket TLS 8084. Kurulum, kullanıcılar ve izinler: [EMQX_CLOUD.md](EMQX_CLOUD.md).

Herkese açık deneme sunucuları (HiveMQ vb.) uygulamadan kaldırıldı: şifresizdir, herkes mesajları okuyabilir ve
sensör düğümleri bunlara bağlanmaz.

Bağlantıyı denemek için: `cd vision` ve `python -m tools.check_mqtt` (beş satırın hepsi `[ OK ]`).

## 2. Uygulamayı donanımsız doğrula

Donanımı bağlamadan önce broker ve uygulama zincirini simülatörle doğrulayın. Gerçek düğümlerle karışmaması için
simülatör ayrı bir köke yayın yapar:

```bash
cd mobile
npm install
npm run simulate -- --url mqtts://<adres>.emqxsl.com:8883 --username <kullanıcı> --password <şifre> --root aeroforge/aeroclass/deneme
```

Telefonda **Ayarlar › Veri kaynağı › Canlı (MQTT)**, sonra **EMQX Cloud bağlantısı** bölümünde broker adresini,
kullanıcı adını ve şifreyi yazın, **Sensör konu kökü**nü `aeroforge/aeroclass/deneme` yapın ve **Kaydet ve
bağlan**'a dokunun.

**Kontrol:** Bağlantı rozeti "Canlı" olur, **Akış** ekranında Sol, Orta ve Sağ düğümlerinin mesajları akar,
**Panel**'deki **Sensör düğümleri** listesinde üçü de "Çevrimiçi" görünür. **Kişi sayımı** ekranında sayımı
duraklattığınızda simülatörün terminalinde "Sayım duraklatıldı (uygulamadan komut)" yazar. Denemeden sonra kökü
`aeroforge/aeroclass/d101`'e geri alın.

## 3. Devreyi kur

Arkadaşımızın montaj rehberine ve [DONANIM.md](DONANIM.md) içindeki üç düğümlü kuruluma göre. Montaj sırası:
Orta → Sağ → Sol. Her düğüm USB şarj aletiyle (5 V, ≥ 2 A) beslenir. Önce yalnızca ESP32'yi USB'ye bağlayın;
bilgisayar seri portu görmeli. Sensörleri güç kapalıyken ekleyin.

## 4. Düğüm yazılımını yükle

Arduino IDE adımları (kart paketi, kütüphaneler, Wi-Fi ayarı, yükleme): [DONANIM.md](DONANIM.md#düğüm-yazılımını-yükleme-arduino-ide).
Her `.ino` yalnızca kendi kartına yüklenir; dosyalarda yalnızca `WIFI_SSID` / `WIFI_SIFRE` değiştirilir.

**Kontrol:** Seri Monitör (115200 baud) Wi-Fi ve MQTT bağlantısının kurulduğunu yazar. Uygulamada **Akış**
ekranında `aeroforge/aeroclass/d101/<düğüm>/telemetri` mesajları görünür, **Sensör düğümleri** listesinde düğüm
"Çevrimiçi" olur. MQ-135 ilk ~3 dakika ısınır; bu sürede CO₂ "sensör ısınıyor" görünür.

## 5. Kamera ve kişi sayımı

Ayrıntılı plan, kamera ayar listesi ve kabul ölçütleri: [KAMERA_PLANI.md](KAMERA_PLANI.md).

1. Tapo uygulamasında kamerayı **2,4 GHz** Wi-Fi ağına ekleyin. Router'da kameraya **sabit IP** (DHCP rezervasyonu)
   verin.
2. **Kamera ayarları → Gelişmiş ayarlar → Kamera hesabı** bölümünde bir kullanıcı adı ve şifre oluşturun
   (Tapo hesabınızdan farklıdır; RTSP için gereklidir). Şifrede yalnızca harf ve rakam kullanın.
3. **Hareket Takibi** ve **Devriye**'yi kapatın; kamera kendi kendine dönerse sayım bölgesi kayar.
   Kayıt / microSD / bulut kapalı kalsın. Tüm liste: [KAMERA_PLANI.md, Faz 1](KAMERA_PLANI.md#faz-1--kamera-kurulumu-ve-rtsp-doğrulama-051-gün).

```bash
cd vision
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env             # Windows: copy .env.example .env  →  RTSP_URL ve MQTT_HOST'u düzenleyin

python -m tools.check_camera --both          # 1) kamera bağlantı testi
python person_counter.py --show --no-mqtt    # 2) önizleme (broker gerekmez), q ile çıkış
python -m tools.roi_picker --write           # 3) sayım bölgesini çiz
python person_counter.py                     # 4) çalıştır
```

İlk çalıştırmada YOLO modeli (yaklaşık 6 MB) indirilir. Sürekli çalıştırmak için Windows'ta
`vision\scripts\baslat-windows.bat` kullanın (çökerse kendiliğinden yeniden başlar). Bilgisayar açılınca kendiliğinden
başlaması için bir kez `vision\scripts\otomatik-baslat-ac.bat` çalıştırın.

**Kontrol:** Terminalde `Kamera: görüntü geliyor` ve `Kişi sayısı: N` satırları; uygulamada kişi sayısı ve krokide
dolu sıralar; Akış ekranında Tapo ve Kişi sayımı kutuları yeşil.

Sorun giderme tablosu: [vision/README.md](../vision/README.md#sorun-giderme).

## 6. Kalibrasyon

MQ-135 düğümde otomatik kalibre olur (en temiz hava 420 ppm kabul edilir). Uygulama "Hava kalitesi sensörü kalibre
edilmeli" derse düğüm temiz dış havaya yakınken Seri Monitör'den `kalibre` yazın; ayar düğümde kalıcı saklanır.
Mikrofon için telefonun ses ölçeriyle karşılaştırma: yazılımın kendi belgesi (`MQTT_SEMA.md`, `ses_kalibre`).

## Sorun giderme

| Belirti | Olası neden | Çözüm |
| --- | --- | --- |
| Uygulama "Bağlantı hatası" | Adres, port ya da kullanıcı bilgisi yanlış | Adres `wss://…:8084/mqtt` mi? Uygulamanın uyarılarını okuyun; ayrıntı: [EMQX_CLOUD.md](EMQX_CLOUD.md#sorun-giderme) |
| Uygulama bağlı, kişi sayısı geliyor ama düğümler "bekleniyor" | Başka bir EMQX dağıtımı ya da farklı sensör konu kökü | Uygulamadaki adres düğüm yazılımındaki sunucuyla aynı mı? **Sensör konu kökü** `aeroforge/aeroclass/d101` mi? |
| ESP32 Wi-Fi'ye bağlanmıyor | Ağ adı/şifre yanlış, 5 GHz ya da kurumsal ağ | `.ino` içindeki `WIFI_SSID` / `WIFI_SIFRE`'yi ve hotspot bandını (2,4 GHz) kontrol edin |
| Düğüm listesinde "Arıza: …" | Yazılım sensörü bulamıyor ya da değeri imkânsız | Arıza nedeni yanında yazar; kablo ve besleme gerilimini kontrol edin |
| `DS18B20 termometre (bulunamadı)` | Pull-up yok veya kablo | DATA–3V3 arası 4,7 kΩ takılı mı? |
| `BH1750 ışık (bulunamadı)` | I²C bağlantısı | SDA/SCL yer değiştirmiş olabilir |
| `DHT11 sıcaklık/nem (okunamıyor)` | DATA pini | DATA D27'de mi (FW 0.6)? |
| Gürültü sürekli ~30 dB ya da `INMP441 (sinyal yok)` | INMP441 bağlantısı | L/R GND'de mi, SD pini D33'te mi? |
| `MQ-135 (sinyal tavanda / sinyal yok)` | Bölücü veya besleme | AO'yu ölçün; 10 kΩ + 22 kΩ bölücü takılı mı? |
| Kişi sayısı gelmiyor | RTSP bilgileri | VLC ile `rtsp://kullanici:sifre@IP:554/stream2` adresini açmayı deneyin |
| Akış ekranında "Şemaya uymuyor" | Mesaj JSON nesnesi değil | Mesaja dokunup içeriği [MQTT sözleşmesi](MQTT_SOZLESMESI.md) ile karşılaştırın |
