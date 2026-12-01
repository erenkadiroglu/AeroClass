#pragma once
// AeroClass pin haritası (ESP32 DevKit 30 pin). Bağlantı şeması: docs/DONANIM.md

// I2C — BH1750 ışık sensörü (ADDR → GND, adres 0x23)
#define PIN_I2C_SDA 21
#define PIN_I2C_SCL 22

// DHT11 sıcaklık/nem (3,3 V ile beslenmeli; 5 V veri hattı ESP32'ye zarar verir)
#define PIN_DHT 4

// DS18B20 ×2 aynı 1-Wire hattında (DATA ile 3,3 V arasına 4,7 kΩ)
#define PIN_ONEWIRE 19

// INMP441 I2S mikrofon (L/R → GND: sol kanal)
#define PIN_I2S_SCK 26
#define PIN_I2S_WS 25
#define PIN_I2S_SD 33

// MQ-135 analog çıkışı, gerilim bölücü üzerinden. ADC1 kanalı olmalı (ADC2 Wi-Fi açıkken çalışmaz)
#define PIN_MQ135 34

// MC-38 manyetik kontaklar (diğer ucu GND; dahili pull-up kullanılır)
#define PIN_WINDOW 32
#define PIN_DOOR 27

// 4 pinli PWM fan: PWM (mavi) ve TACH (yeşil, 10 kΩ ile 3,3 V'a pull-up)
#define PIN_FAN_PWM 13
#define PIN_FAN_TACH 14
