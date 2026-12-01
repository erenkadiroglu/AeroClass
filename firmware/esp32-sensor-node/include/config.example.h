#pragma once
// Bu dosyayı "config.h" adıyla kopyalayıp kendi ağ bilgilerinizi girin.
// config.h .gitignore'dadır; Wi-Fi şifreniz depoya gönderilmez.

// --- Wi-Fi
#define WIFI_SSID "AgAdi"
#define WIFI_PASS "AgSifresi"

// --- MQTT broker (uygulamadaki ayarlarla aynı olmalı)
// Yerel Mosquitto için dizüstü bilgisayarın IP'si, internet broker'ı için "broker.hivemq.com"
#define MQTT_HOST "192.168.1.10"
#define MQTT_PORT 1883
#define MQTT_USER ""
#define MQTT_PASS ""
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
