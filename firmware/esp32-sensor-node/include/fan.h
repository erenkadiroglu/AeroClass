#pragma once
#include <Arduino.h>

// 4 pinli PWM fan sürücüsü (Intel standardı: 25 kHz PWM, devir başına 2 takometre darbesi).
namespace fan {
void begin();
void setDuty(uint8_t percent);
uint8_t duty();
// Son ölçüm penceresindeki devir (RPM). Yaklaşık 1 saniyede bir çağrılmalı.
uint16_t readRpm();
}  // namespace fan
