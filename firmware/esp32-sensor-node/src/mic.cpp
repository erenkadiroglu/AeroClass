#include "mic.h"

#include <driver/i2s.h>
#include <math.h>

#include "config.h"
#include "pins.h"

namespace {
constexpr i2s_port_t PORT = I2S_NUM_0;
constexpr int SAMPLE_RATE = 16000;
constexpr int BLOCK = 256;  // 16 ms
// INMP441: -26 dBFS @ 94 dB SPL  →  dB SPL = dBFS + 120
constexpr float DBFS_TO_SPL = 94.0f + 26.0f;
constexpr float FULL_SCALE = 8388608.0f;  // 2^23 (24 bit)

int32_t buf[BLOCK];
double energySum = 0;  // ortalama kare toplamı
uint32_t blocks = 0;
float peak = 0;
float dcEstimate = 0;
}  // namespace

bool mic::begin() {
  i2s_config_t cfg = {};
  cfg.mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX);
  cfg.sample_rate = SAMPLE_RATE;
  cfg.bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT;
  cfg.channel_format = I2S_CHANNEL_FMT_ONLY_LEFT;
  cfg.communication_format = I2S_COMM_FORMAT_STAND_I2S;
  cfg.intr_alloc_flags = ESP_INTR_FLAG_LEVEL1;
  cfg.dma_buf_count = 4;
  cfg.dma_buf_len = BLOCK;
  cfg.use_apll = false;

  i2s_pin_config_t pins = {};
  pins.mck_io_num = I2S_PIN_NO_CHANGE;
  pins.bck_io_num = PIN_I2S_SCK;
  pins.ws_io_num = PIN_I2S_WS;
  pins.data_out_num = I2S_PIN_NO_CHANGE;
  pins.data_in_num = PIN_I2S_SD;

  if (i2s_driver_install(PORT, &cfg, 0, nullptr) != ESP_OK) return false;
  if (i2s_set_pin(PORT, &pins) != ESP_OK) return false;
  i2s_zero_dma_buffer(PORT);
  return true;
}

void mic::update() {
  size_t bytes = 0;
  // Zaman aşımı 0: veri yoksa hemen döner, ana döngüyü bekletmez.
  while (i2s_read(PORT, buf, sizeof(buf), &bytes, 0) == ESP_OK && bytes > 0) {
    const int n = bytes / sizeof(int32_t);
    double sq = 0;
    for (int i = 0; i < n; i++) {
      float s = (float)(buf[i] >> 8);  // 24 bit örnek
      dcEstimate += 0.001f * (s - dcEstimate);  // DC ofsetini süz
      s -= dcEstimate;
      sq += (double)s * s;
    }
    const float rms = sqrtf((float)(sq / n));
    const float db = 20.0f * log10f(fmaxf(rms, 1.0f) / FULL_SCALE) + DBFS_TO_SPL + MIC_CALIBRATION_DB;
    energySum += pow(10.0, db / 10.0);
    blocks++;
    if (db > peak) peak = db;
  }
}

bool mic::take(float &leqDb, float &peakDb) {
  if (blocks == 0) return false;
  leqDb = 10.0f * log10f((float)(energySum / blocks));
  peakDb = peak;
  energySum = 0;
  blocks = 0;
  peak = 0;
  return true;
}
