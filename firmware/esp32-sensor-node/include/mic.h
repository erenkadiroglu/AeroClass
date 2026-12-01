#pragma once
#include <Arduino.h>

// INMP441 I2S mikrofonundan ses basıncı seviyesi (dB SPL, yaklaşık) ölçümü.
namespace mic {
bool begin();
// Döngüde sık çağrılır; tamponu okuyup enerjiyi biriktirir (bloklamaz).
void update();
// Son çağrıdan bu yana ortalama (Leq) ve tepe seviyeyi döndürür, biriktiriciyi sıfırlar.
bool take(float &leqDb, float &peakDb);
}  // namespace mic
