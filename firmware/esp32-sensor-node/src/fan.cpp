#include "fan.h"

#include "pins.h"

namespace {
constexpr int CHANNEL = 0;
constexpr int FREQ = 25000;
constexpr int RES_BITS = 8;
volatile uint32_t pulses = 0;
uint32_t lastRead = 0;
uint16_t lastRpm = 0;
uint8_t current = 0;

void IRAM_ATTR onTach() { pulses++; }
}  // namespace

void fan::begin() {
  ledcSetup(CHANNEL, FREQ, RES_BITS);
  ledcAttachPin(PIN_FAN_PWM, CHANNEL);
  pinMode(PIN_FAN_TACH, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(PIN_FAN_TACH), onTach, FALLING);
  setDuty(0);
  lastRead = millis();
}

void fan::setDuty(uint8_t percent) {
  current = percent > 100 ? 100 : percent;
  ledcWrite(CHANNEL, map(current, 0, 100, 0, 255));
}

uint8_t fan::duty() { return current; }

uint16_t fan::readRpm() {
  const uint32_t now = millis();
  const uint32_t dt = now - lastRead;
  if (dt < 500) return lastRpm;
  noInterrupts();
  const uint32_t p = pulses;
  pulses = 0;
  interrupts();
  lastRead = now;
  lastRpm = (uint16_t)((p / 2.0f) * (60000.0f / dt));
  return lastRpm;
}
