## Değişiklik

<!-- Ne değişti ve neden? -->

## Etkilenen bölüm

- [ ] Mobil uygulama (`mobile/`)
- [ ] Web paneli (`web/`)
- [ ] Düğüm yazılımı uyumu (`mobile/src/domain/firmware.ts`; yazılımın kendisi depoda değil)
- [ ] Kişi sayım servisi (`vision/`)
- [ ] MQTT veri sözleşmesi (`docs/MQTT_SOZLESMESI.md`)
- [ ] Dokümantasyon

## Kontrol listesi

- [ ] `mobile/` içinde `npm run typecheck` ve `npm test`, `web/` içinde `npm run build` geçiyor
- [ ] Veri sözleşmesi değiştiyse mobil, web, kişi sayım servisi ve belgeler birlikte güncellendi
- [ ] Kişi sayım servisi değiştiyse `vision/` içinde `ruff check .` ve `python -m pytest -q` geçiyor
- [ ] Ekran değişikliklerinde koyu ve açık tema kontrol edildi
