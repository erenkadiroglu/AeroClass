// AeroClass ESP32 sensör düğümü
//
// Sınıf ortamını ölçer ve MQTT veri sözleşmesine (docs/MQTT_SOZLESMESI.md) göre yayımlar:
//   <önek>/<sınıf>/telemetry      her 2 sn'de bir ölçüm paketi
//   <önek>/<sınıf>/status/esp32   çevrimiçi durumu (retained, LWT)
//   <önek>/<sınıf>/cmd/fan        uygulamadan gelen fan komutları (abone)

#include <Arduino.h>
#include <ArduinoJson.h>
#include <BH1750.h>
#include <DHT.h>
#include <DallasTemperature.h>
#include <OneWire.h>
#include <PubSubClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <Wire.h>
#include <time.h>

#include "config.h"
#include "fan.h"
#include "mic.h"
#include "pins.h"

// Eski config.h dosyalarında bu ayar yoktur: şifresiz bağlantı varsayılır.
#ifndef MQTT_TLS
#define MQTT_TLS 0
#endif

#define FW_VERSION "1.0.0"

// ----------------------------------------------------------------------------- Başlıklar
static const String BASE = String(MQTT_PREFIX) + "/" + ROOM_ID;
static const String T_TELEMETRY = BASE + "/telemetry";
static const String T_STATUS = BASE + "/status/esp32";
static const String T_FAN_CMD = BASE + "/cmd/fan";

// ----------------------------------------------------------------------------- Sensörler
DHT dht(PIN_DHT, DHT11);
OneWire oneWire(PIN_ONEWIRE);
DallasTemperature ds18b20(&oneWire);
BH1750 lightMeter;
#if MQTT_TLS
// EMQX Cloud gibi şifreli brokerlar: sunucu sertifikası config.h'deki CA ile doğrulanır.
WiFiClientSecure net;
#else
WiFiClient net;
#endif
PubSubClient mqtt(net);

DeviceAddress dsAddr[2];
uint8_t dsCount = 0;
bool lightOk = false;
bool micOk = false;

enum class FanMode { Auto, Manual };
FanMode fanMode = FanMode::Auto;

float lastTemp = NAN, lastHum = NAN;
uint32_t bootMs = 0;

// ----------------------------------------------------------------------------- MQ-135
// GeorgK/MQ135 kütüphanesindeki CO₂ eğrisi ve sıcaklık/nem düzeltmesi.
namespace mq135 {
constexpr float PARA = 116.6020682f;
constexpr float PARB = 2.769034857f;
constexpr float CORA = 0.00035f, CORB = 0.02718f, CORC = 1.39538f, CORD = 0.0018f;
constexpr float ATMO_CO2 = 420.0f;
constexpr float VCC = 5.0f;

float readVoltage() {
  // 16 örnek ortalaması; ESP32 ADC'si için kalibre edilmiş mV okuması
  uint32_t mv = 0;
  for (int i = 0; i < 16; i++) mv += analogReadMilliVolts(PIN_MQ135);
  return (mv / 16.0f / 1000.0f) * MQ135_DIVIDER_RATIO;
}

float resistance(float vout) {
  if (vout < 0.01f) return NAN;
  return MQ135_RLOAD_KOHM * (VCC - vout) / vout;
}

float correction(float t, float h) {
  if (isnan(t) || isnan(h)) return 1.0f;
  return CORA * t * t - CORB * t + CORC - (h - 33.0f) * CORD;
}

float ppm(float rs, float t, float h) { return PARA * powf((rs / correction(t, h)) / MQ135_R0_KOHM, -PARB); }

// Temiz havada (≈420 ppm) ölçülen Rs'ye göre önerilen R0
float suggestR0(float rs, float t, float h) { return (rs / correction(t, h)) * powf(ATMO_CO2 / PARA, 1.0f / PARB); }
}  // namespace mq135

// ----------------------------------------------------------------------------- Ağ
void connectWifi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.printf("Wi-Fi'ye bağlanılıyor: %s\n", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  const uint32_t start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) {
    mic::update();
    delay(100);
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("Wi-Fi bağlı, IP: %s\n", WiFi.localIP().toString().c_str());
    configTime(3 * 3600, 0, "pool.ntp.org", "time.google.com");  // Türkiye UTC+3
  } else {
    Serial.println("Wi-Fi bağlantısı kurulamadı, tekrar denenecek");
  }
}

void publishStatus(bool online) {
  JsonDocument doc;
  doc["online"] = online;
  doc["ip"] = WiFi.localIP().toString();
  doc["fw"] = FW_VERSION;
  char out[128];
  const size_t n = serializeJson(doc, out);
  mqtt.publish(T_STATUS.c_str(), (const uint8_t *)out, n, true);
}

void onMessage(char *topic, byte *payload, unsigned int length) {
  if (T_FAN_CMD != topic) return;
  JsonDocument doc;
  if (deserializeJson(doc, payload, length)) {
    Serial.println("Geçersiz fan komutu yok sayıldı");
    return;
  }
  const char *mode = doc["mode"] | "auto";
  if (strcmp(mode, "manual") == 0) {
    fanMode = FanMode::Manual;
    fan::setDuty(constrain((int)(doc["duty"] | 0), 0, 100));
  } else {
    fanMode = FanMode::Auto;
  }
  Serial.printf("Fan komutu: %s, %%%d\n", mode, fan::duty());
}

void connectMqtt() {
  if (mqtt.connected() || WiFi.status() != WL_CONNECTED) return;
  static uint32_t lastTry = 0;
  if (millis() - lastTry < 3000) return;
  lastTry = millis();

#if MQTT_TLS
  // Sertifikanın geçerlilik tarihi kontrol edilebilsin diye saat NTP'den alınmış olmalı.
  if (time(nullptr) < 1700000000) {
    Serial.println("MQTT: saat henüz ayarlanmadı (NTP bekleniyor), şifreli bağlantı için bekleniyor");
    return;
  }
#endif

  const String clientId = String("aeroclass-") + DEVICE_ID + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  const char *will = "{\"online\":false}";
  Serial.printf("MQTT'ye bağlanılıyor: %s:%d%s\n", MQTT_HOST, MQTT_PORT, MQTT_TLS ? " (şifreli)" : "");
  const bool ok = strlen(MQTT_USER) > 0
                      ? mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASS, T_STATUS.c_str(), 1, true, will)
                      : mqtt.connect(clientId.c_str(), T_STATUS.c_str(), 1, true, will);
  if (ok) {
    Serial.println("MQTT bağlı");
    publishStatus(true);
    mqtt.subscribe(T_FAN_CMD.c_str(), 1);
  } else {
    // -2: ağ/TLS hatası (adres, port, sertifika), 4: kullanıcı adı/şifre yanlış, 5: yetkisiz
    Serial.printf("MQTT bağlantı hatası, durum kodu %d\n", mqtt.state());
#if MQTT_TLS
    char err[96];
    if (net.lastError(err, sizeof(err)) != 0) Serial.printf("TLS hatası: %s\n", err);
#endif
  }
}

// ----------------------------------------------------------------------------- Ölçüm
bool readDoor(uint8_t pin) {
  // MC-38: mıknatıs yakındayken kontak kapalı → LOW. Ayrılınca (açık) dahili pull-up ile HIGH.
  return digitalRead(pin) == HIGH;
}

void publishTelemetry() {
  // DHT11 en fazla saniyede bir okunabilir; hatalı okumada son geçerli değer kullanılır.
  const float t = dht.readTemperature();
  const float h = dht.readHumidity();
  if (!isnan(t)) lastTemp = t;
  if (!isnan(h)) lastHum = h;

  float outTemp = NAN, ductTemp = NAN;
  if (dsCount > 0) outTemp = ds18b20.getTempC(dsAddr[0]);
  if (dsCount > 1) ductTemp = ds18b20.getTempC(dsAddr[1]);
  ds18b20.requestTemperatures();  // bir sonraki tur için dönüşümü başlat (bloklamaz)

  const float lux = lightOk ? lightMeter.readLightLevel() : NAN;

  float leq = NAN, peak = NAN;
  if (micOk) mic::take(leq, peak);

  const float rs = mq135::resistance(mq135::readVoltage());
  float co2 = mq135::ppm(rs, lastTemp, lastHum);
  if (isnan(co2) || co2 < 0) co2 = 0;
  co2 = fminf(co2, 9999);
  const bool warmup = millis() - bootMs < MQ135_WARMUP_MS;

  if (fanMode == FanMode::Auto) {
    const long d = map(constrain((long)co2, FAN_AUTO_START_PPM, FAN_AUTO_FULL_PPM), FAN_AUTO_START_PPM, FAN_AUTO_FULL_PPM, 0, 100);
    fan::setDuty(warmup ? 0 : (uint8_t)d);
  }

  JsonDocument doc;
  doc["v"] = 1;
  doc["device"] = DEVICE_ID;
  const time_t now = time(nullptr);
  if (now > 1700000000) doc["ts"] = (uint32_t)now;
  if (!isnan(lastTemp)) doc["temp"] = roundf(lastTemp * 10) / 10;
  if (!isnan(lastHum)) doc["hum"] = roundf(lastHum);
  doc["co2"] = roundf(co2);
  if (warmup) doc["warmup"] = true;
  if (!isnan(leq)) doc["noise"] = roundf(leq * 10) / 10;
  if (!isnan(peak)) doc["noisePeak"] = roundf(peak * 10) / 10;
  if (!isnan(lux) && lux >= 0) doc["lux"] = roundf(lux);
  if (!isnan(outTemp) && outTemp > -100) doc["outTemp"] = roundf(outTemp * 10) / 10;
  if (!isnan(ductTemp) && ductTemp > -100) doc["ductTemp"] = roundf(ductTemp * 10) / 10;
  doc["window"] = readDoor(PIN_WINDOW);
  doc["door"] = readDoor(PIN_DOOR);
  JsonObject f = doc["fan"].to<JsonObject>();
  f["mode"] = fanMode == FanMode::Auto ? "auto" : "manual";
  f["duty"] = fan::duty();
  f["rpm"] = fan::readRpm();
  doc["rssi"] = WiFi.RSSI();
  doc["uptime"] = millis() / 1000;

  char out[512];
  const size_t n = serializeJson(doc, out);
  if (mqtt.connected()) mqtt.publish(T_TELEMETRY.c_str(), (const uint8_t *)out, n, false);
  Serial.println(out);

  // Kalibrasyon yardımı: temiz havada birkaç dakika bekleyip bu değeri config.h'a yazın.
  static uint32_t lastHint = 0;
  if (!warmup && millis() - lastHint > 60000 && !isnan(rs)) {
    lastHint = millis();
    Serial.printf("MQ-135 Rs=%.2f kΩ, temiz havada R0 önerisi=%.2f kΩ (şu an: %.2f)\n", rs,
                  mq135::suggestR0(rs, lastTemp, lastHum), MQ135_R0_KOHM);
  }
}

// ----------------------------------------------------------------------------- Kurulum
void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.printf("\nAeroClass sensör düğümü %s\n", FW_VERSION);
  bootMs = millis();

  pinMode(PIN_WINDOW, INPUT_PULLUP);
  pinMode(PIN_DOOR, INPUT_PULLUP);
  analogSetPinAttenuation(PIN_MQ135, ADC_11db);

  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  lightOk = lightMeter.begin(BH1750::CONTINUOUS_HIGH_RES_MODE);
  Serial.printf("BH1750: %s\n", lightOk ? "hazır" : "bulunamadı");

  dht.begin();

  ds18b20.begin();
  ds18b20.setWaitForConversion(false);
  dsCount = min<uint8_t>(ds18b20.getDeviceCount(), 2);
  for (uint8_t i = 0; i < dsCount; i++) ds18b20.getAddress(dsAddr[i], i);
  ds18b20.requestTemperatures();
  Serial.printf("DS18B20: %d adet\n", dsCount);

  micOk = mic::begin();
  Serial.printf("INMP441: %s\n", micOk ? "hazır" : "başlatılamadı");

  fan::begin();

#if MQTT_TLS
  net.setCACert(MQTT_CA_CERT);
  net.setHandshakeTimeout(15);
#endif
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMessage);
  mqtt.setBufferSize(1024);
  mqtt.setKeepAlive(30);

  connectWifi();
}

void loop() {
  static uint32_t lastTelemetry = 0;
  static uint32_t lastWifiTry = 0;

  if (micOk) mic::update();

  if (WiFi.status() != WL_CONNECTED && millis() - lastWifiTry > 10000) {
    lastWifiTry = millis();
    connectWifi();
  }
  connectMqtt();
  mqtt.loop();

  if (millis() - lastTelemetry >= TELEMETRY_INTERVAL_MS) {
    lastTelemetry = millis();
    publishTelemetry();
  }
  delay(5);
}
