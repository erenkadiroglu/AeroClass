# AeroClass — ESP32 sensör düğümü (eski, kullanılmıyor)

> **Bu klasör arşivdir.** Projenin ilk, tek düğümlü tasarımıdır ve eski MQTT sözleşmesiyle (`…/telemetry`,
> `status/esp32`) yayın yapar. Uygulama ve web paneli 1.5.0'dan beri bu mesajları **okumaz**. Sınıftaki üç düğüm
> (Sol, Orta, Sağ) arkadaşımızın yazılımını (FW 0.6, Arduino IDE) kullanır; kurulum için
> [docs/DONANIM.md](../../docs/DONANIM.md), mesajlar için [docs/MQTT_SOZLESMESI.md](../../docs/MQTT_SOZLESMESI.md).
> Klasör yalnızca başvuru için duruyor; CI hâlâ derlendiğini denetler.

DHT11, 2× DS18B20, INMP441, BH1750, MQ-135 ve 2× MC-38 sensörlerini okur, 4 pinli PWM fanı sürer ve
ölçümleri her 2 saniyede bir MQTT ile yayımlar.

```bash
cp include/config.example.h include/config.h   # Wi-Fi ve broker bilgilerini girin
pio run -t upload
pio device monitor
```

| Dosya | İçerik |
| --- | --- |
| `include/pins.h` | Pin haritası |
| `include/config.example.h` | Ağ, broker ve kalibrasyon ayarları |
| `src/main.cpp` | Sensör okuma, MQTT, otomatik fan |
| `src/mic.cpp` | INMP441 I2S ses seviyesi (Leq ve tepe) |
| `src/fan.cpp` | 25 kHz PWM ve takometre |

Bağlantı şeması ve kalibrasyon: [docs/DONANIM.md](../../docs/DONANIM.md)

**EMQX Cloud (şifreli bağlantı):** `config.h` içinde `MQTT_TLS 1`, `MQTT_PORT 8883`, kullanıcı adı/şifre ve konsoldan
indirilen CA sertifikası (`MQTT_CA_CERT`). Ayrıntı: [docs/EMQX_CLOUD.md](../../docs/EMQX_CLOUD.md)
