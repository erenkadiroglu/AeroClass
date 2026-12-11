# AeroClass — mobil uygulama

React Native (Expo SDK 58) ve TypeScript ile yazılmış Android uygulaması.

```bash
npm install
npx expo start            # geliştirme sunucusu (Expo Go)
npm run typecheck         # tip denetimi
npm test                  # birim testleri
npm run simulate          # donanım simülatörü (MQTT'ye yayın yapar)
python3 scripts/generate-icons.py   # ikonları yeniden üret
```

## Klasörler

| Klasör | İçerik |
| --- | --- |
| `src/app/` | Ekranlar (Expo Router): Panel, Grafikler, Akış, Uyarılar, Ayarlar, ölçüm detayı, kişi sayımı (kamera) |
| `src/components/` | Arayüz bileşenleri (kroki, grafik, akış şeması…) |
| `src/domain/` | Veri tipleri, MQTT sözleşmesi, eşikler, değerlendirme kuralları |
| `src/services/` | Veri kaynakları (MQTT, simülasyon), çalışma zamanı, bildirimler |
| `src/store/` | Canlı durum ve kalıcı ayarlar |
| `src/theme/` | Renkler, yazı tipi ve ölçek |
| `scripts/` | Donanım simülatörü, ikon üretici |

Mimari ayrıntılar: [docs/MIMARI.md](../docs/MIMARI.md)
