# Kurulum ve devreye alma

Bu rehber donanım geldiği gün sistemi uçtan uca çalıştırmak için izlenecek adımları sırasıyla anlatır.
Her adımın sonunda neyin görülmesi gerektiği yazılıdır; bir adım tamamlanmadan sonrakine geçmeyin.

## 0. Ön koşullar

- Dizüstü bilgisayar (Windows, macOS veya Linux), Python 3.10+, Node.js 22+, VS Code + PlatformIO eklentisi
- 2,4 GHz Wi-Fi ağı (telefon hotspot'u en kolayıdır). **Telefon, bilgisayar, ESP32 ve kamera aynı ağda olmalı.**
- Telefona AeroClass APK'sı kurulu ([Sürümler](https://github.com/erenkadiroglu/AeroClass/releases) sayfasından)

## 1. MQTT broker

İki seçenek var:

| | Yerel Mosquitto (önerilen) | HiveMQ herkese açık broker |
| --- | --- | --- |
| İnternet | Gerekmez | Gerekir |
| Gecikme | Çok düşük | İnternete bağlı |
| Kurulum | Docker veya Mosquitto kurulumu | Yok |
| Uygulamadaki adres | `ws://<bilgisayar-IP>:9001` | `wss://broker.hivemq.com:8884/mqtt` |
| ESP32 / servis adresi | `<bilgisayar-IP>`, port 1883 | `broker.hivemq.com`, port 1883 |

Yerel broker için:

```bash
cd infra/mosquitto
docker compose up -d
```

Docker yoksa [Mosquitto](https://mosquitto.org/download/) kurup `mosquitto -c infra/mosquitto/mosquitto.conf -v`
komutuyla çalıştırın. Windows'ta güvenlik duvarının 1883 ve 9001 portlarına izin vermesi gerekir.

Bilgisayarın IP adresi: Windows'ta `ipconfig`, macOS/Linux'ta `ip a` veya `ifconfig`.

**Kontrol:** `mosquitto_sub -h localhost -t 'aeroclass/#' -v` komutu hata vermeden beklemeli.

## 2. Uygulamayı donanımsız doğrula

Donanımı bağlamadan önce broker ve uygulama zincirini simülatörle doğrulayın:

```bash
cd app
npm install
npm run simulate -- --url mqtt://localhost:1883
```

Telefonda **Ayarlar → MQTT broker** bölümünde adresi `ws://<bilgisayar-IP>:9001` yapın ve
**Kaydet ve bağlan**'a dokunun.

**Kontrol:** Bağlantı rozeti "Canlı" olur, **Akış** ekranında mesajlar akar, fan modunu "Elle" yapıp bir
hız seçtiğinizde simülatörün terminalinde "Fan komutu alındı" yazar.

## 3. Devreyi kur

[DONANIM.md](DONANIM.md) içindeki pin haritasına göre bağlantıları yapın. Sırayla:

1. LM2596 çıkışını **ESP32'ye bağlamadan** multimetreyle 5,0 V'a ayarla.
2. Önce yalnızca ESP32'yi USB'ye bağla; bilgisayar seri portu görmeli.
3. 3,3 V sensörleri (BH1750, DHT11, DS18B20, INMP441) ekle.
4. MQ-135'i bölücüyle ekle, ardından MC-38'leri.
5. En son 12 V adaptörü ve fanı bağla. **GND'ler ortak olmalı.**

## 4. Firmware'i yükle

```bash
cd firmware/esp32-sensor-node
cp include/config.example.h include/config.h
```

`config.h` içinde Wi-Fi adı/şifresi, `MQTT_HOST` (bilgisayarın IP'si veya `broker.hivemq.com`) ve `ROOM_ID`
alanlarını doldurun. `ROOM_ID` ve önek uygulamadakiyle aynı olmalı.

VS Code'da PlatformIO ile **Upload** ve ardından **Monitor**; ya da komut satırından:

```bash
pio run -t upload
pio device monitor
```

**Kontrol:** Seri monitörde sırasıyla `BH1750: hazır`, `DS18B20: 2 adet`, `INMP441: hazır`, `Wi-Fi bağlı`,
`MQTT bağlı` satırları ve her 2 saniyede bir JSON ölçüm paketi görünür. Uygulamada **Akış** ekranında ESP32
düğümü yeşile döner.

## 5. Kamera ve kişi sayımı

1. Tapo uygulamasında kamerayı Wi-Fi ağına ekleyin.
2. **Kamera ayarları → Gelişmiş ayarlar → Kamera hesabı** bölümünde bir kullanıcı adı ve şifre oluşturun
   (Tapo hesabınızdan farklıdır; RTSP için gereklidir).
3. Kameranın IP adresini Tapo uygulamasındaki cihaz bilgilerinden öğrenin.

```bash
cd vision
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env             # RTSP_URL ve MQTT_HOST'u düzenleyin
python person_counter.py --show
```

İlk çalıştırmada YOLO modeli (yaklaşık 6 MB) indirilir. `--show` ile tespitler bir pencerede görünür; kurulum
bittiğinde bu seçenek olmadan çalıştırın.

**Kontrol:** Terminalde `Kişi sayısı: N` satırları, uygulamada kişi sayısı ve krokide dolu sıralar.

Koridordan geçenler de sayılıyorsa `.env` içindeki `ROI` ile yalnızca sınıfın içini kapsayan bir bölge
tanımlayın (`--show` penceresinde bölge sarı çizilir).

## 6. Kalibrasyon

[DONANIM.md → Kalibrasyon](DONANIM.md#kalibrasyon) adımlarını uygulayın (MQ-135 R0 değeri ve mikrofon farkı).

## Sorun giderme

| Belirti | Olası neden | Çözüm |
| --- | --- | --- |
| Uygulama "Bağlantı hatası" | Telefon broker'a ulaşamıyor | Aynı ağda mısınız? Adres `ws://` ile mi başlıyor, port 9001 mi? Güvenlik duvarı açık mı? |
| Uygulama bağlı ama veri yok | Önek veya sınıf kimliği farklı | Ayarlar'daki "Dinlenen başlıklar" ile seri monitördeki başlık aynı mı? |
| ESP32 `MQTT bağlantı hatası, durum kodu -2` | Broker adresi/portu yanlış | `MQTT_HOST` bilgisayarın IP'si mi (localhost değil)? |
| ESP32 Wi-Fi'ye bağlanmıyor | 5 GHz veya kurumsal ağ | Telefon hotspot'unu 2,4 GHz'e ayarlayın |
| `DS18B20: 0 adet` | Pull-up yok veya kablo | DATA–3V3 arası 4,7 kΩ takılı mı? |
| `BH1750: bulunamadı` | I2C bağlantısı | SDA/SCL yer değiştirmiş olabilir |
| Gürültü sürekli ~30 dB | INMP441 bağlantısı | L/R GND'de mi, SD pini GPIO 33'te mi? |
| CO₂ hep 0 veya 9999 | Bölücü veya R0 | AO'yu ölçün; `MQ135_R0_KOHM` kalibrasyonunu yapın |
| Fan dönmüyor | GND ortak değil veya 12 V yok | Adaptör GND'si ile ESP32 GND'si birleşik mi? |
| Fan devri hep 0 | TACH pull-up yok | Yeşil kablo ile 3V3 arasına 10 kΩ |
| Kişi sayısı gelmiyor | RTSP bilgileri | VLC ile `rtsp://kullanici:sifre@IP:554/stream2` adresini açmayı deneyin |
| Akış ekranında "Şemaya uymuyor" | Firmware'de alan adı/tipi hatalı | Mesaja dokunup içeriği [MQTT sözleşmesi](MQTT_SOZLESMESI.md) ile karşılaştırın |
