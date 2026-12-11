#pragma once
// Bu dosyayı "config.h" adıyla kopyalayıp kendi ağ bilgilerinizi girin.
// config.h .gitignore'dadır; Wi-Fi şifreniz depoya gönderilmez.

// --- Wi-Fi
#define WIFI_SSID "AgAdi"
#define WIFI_PASS "AgSifresi"

// --- MQTT broker (uygulamadaki ayarlarla aynı olmalı)
// Yerel Mosquitto:  MQTT_HOST "192.168.1.10" (bilgisayarın IP'si), MQTT_PORT 1883, MQTT_TLS 0, kullanıcı/şifre boş
// EMQX Cloud:       MQTT_HOST "<konsol › Overview › Address>", MQTT_PORT 8883, MQTT_TLS 1,
//                   MQTT_USER/MQTT_PASS: konsol › Access Control › Authentication'da ESP32 için açılan kullanıcı
//                   (ayrıntı: docs/EMQX_CLOUD.md)
#define MQTT_HOST "192.168.1.10"
#define MQTT_PORT 1883
#define MQTT_USER ""
#define MQTT_PASS ""

// Şifreli bağlantı (TLS). EMQX Cloud için 1.
#define MQTT_TLS 0
// Broker'ın CA sertifikası: EMQX konsolu › Overview › "CA Certificate" ile indirilen dosyayı (emqxsl-ca.crt)
// Not Defteri'yle açıp -----BEGIN ... END CERTIFICATE----- dahil TAMAMINI aşağıya yapıştırın.
// Sertifika doğrulanmadan bağlanılmaz (araya giren sahte bir sunucuya şifre gönderilmesin diye).
static const char MQTT_CA_CERT[] = R"PEM(
-----BEGIN CERTIFICATE-----
BURAYA_KONSOLDAN_INDIRILEN_SERTIFIKAYI_YAPISTIRIN
-----END CERTIFICATE-----
)PEM";
#define MQTT_PREFIX "aeroclass"
#define ROOM_ID "sinif-101"
#define DEVICE_ID "esp32-01"

// --- Ölçüm aralığı (ms)
#define TELEMETRY_INTERVAL_MS 2000

// --- MQ-135 kalibrasyonu
// Modül üzerindeki yük direnci (kΩ). Çoğu modülde "102" (1 kΩ) veya "103" (10 kΩ) yazar.
#define MQ135_RLOAD_KOHM 1.0f
// Temiz havadaki sensör direnci (kΩ). İlk çalıştırmada seri monitördeki "R0 önerisi" değerini buraya yazın.
#define MQ135_R0_KOHM 76.63f
// Gerilim bölücü: AO —[R1]— GPIO34 —[R2]— GND.  Oran = (R1 + R2) / R2
// Önerilen: R1 = 2×10 kΩ seri (20 kΩ), R2 = 22 kΩ  →  5 V çıkış en fazla 2,62 V olur.
#define MQ135_DIVIDER_RATIO ((20.0f + 22.0f) / 22.0f)
// Sensörün ısınma süresi; bu süre dolmadan CO₂ tahmini "warmup" olarak işaretlenir.
#define MQ135_WARMUP_MS (3UL * 60UL * 1000UL)

// --- INMP441 kalibrasyonu
// Referans bir ses ölçerle karşılaştırıp farkı buraya yazın (dB).
#define MIC_CALIBRATION_DB 0.0f

// --- Otomatik fan: bu CO₂ aralığında fan %0'dan %100'e çıkar
#define FAN_AUTO_START_PPM 700
#define FAN_AUTO_FULL_PPM 1400
