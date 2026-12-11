# AeroClass web paneli

Öğretmen bilgisayarı ve projeksiyon için masaüstü arayüz. Mobil uygulamanın web karşılığıdır: aynı MQTT
broker'ına bağlanır, aynı veri sözleşmesini ([MQTT_SOZLESMESI.md](../docs/MQTT_SOZLESMESI.md)) ve aynı
değerlendirme kurallarını (ortam skoru, öneriler, uyarılar) kullanır. Telefon ve web aynı anda açık olabilir;
birinden gönderilen fan komutu diğerinde de görünür.

## Ekranlar

| Ekran | İçerik | Mobildeki karşılığı |
| --- | --- | --- |
| **Panel** | Canlı sınıf krokisi, durum kutucukları, ortam skoru, öneriler, ölçümler, fan kontrolü, diğer ölçümler | Panel |
| **Ölçüm detayı** | Açıklama, sensör, grafik, eşikler, son değerler (bir ölçüm kartına tıklayınca açılır) | Ölçüm detayı |
| **Grafikler** | 5 dk / 30 dk / 24 sa, eşik çizgileri, fareyle değer okuma | Grafikler |
| **Veri akışı** | Sensör → ESP32 → broker → panel şeması, mesaj hızı, ham MQTT mesajları, şema doğrulama | Akış |
| **Uyarılar** | Anlık geri bildirimler ve uyarı geçmişi; isteğe bağlı tarayıcı bildirimi | Uyarılar |
| **Ayarlar** | Veri kaynağı, demo senaryoları, broker, sınıf adı, eşikler, bildirimler, tema | Ayarlar |
| **Sınıf ekranı** | Projeksiyona yansıtmak için büyük yazılı özet: skor, öneriler, ölçümler | — (web'e özgü görünüm) |

## Gereksinimler

- Node.js 22 veya üzeri (`node -v` ile kontrol edin)
- Güncel Chrome, Edge, Firefox ya da Safari

## Çalıştırma

```bash
cd web
npm install
npm run dev
```

Tarayıcıda **http://localhost:5173** adresini açın. Terminalde yazan `Network` adresiyle aynı ağdaki başka
bir bilgisayardan ya da telefondan da açılabilir.

Panel açıldığında **simülasyon** modunda çalışır; donanım gerekmez. **Ayarlar → Demo senaryoları** ile havasız
sınıf, gürültülü sınıf, teneffüs, havalandırma ve boş sınıf durumları gösterilebilir.

### Canlı veri (donanım ya da simülatör)

**Ayarlar → MQTT broker** bölümüne mobil uygulamadaki değerlerin aynısını girin ve **Kaydet ve canlı moda geç**'e
basın:

| Broker | Web panelinde adres |
| --- | --- |
| Yerel Mosquitto ([infra/mosquitto](../infra/mosquitto)), aynı bilgisayarda | `ws://localhost:9001` |
| Yerel Mosquitto, başka bilgisayarda | `ws://<o bilgisayarın IP adresi>:9001` |
| HiveMQ (internet) | `wss://broker.hivemq.com:8884/mqtt` |

Konu öneki (`aeroclass`) ve sınıf kimliği (`sinif-101`) ESP32'nin `config.h` dosyası ve mobil uygulamayla aynı
olmalıdır.

Donanımsız canlı deneme: broker'ı başlatıp mobil uygulamanın simülatörünü çalıştırın; panel ve telefon aynı
verileri gösterir.

```bash
cd app && npm run simulate -- --url mqtt://localhost:1883
```

### Derleme

```bash
npm run typecheck
npm run build      # dist/ klasörü herhangi bir statik sunucuda yayımlanabilir
npm run preview    # derlenmiş hali http://localhost:4173 adresinde açar
```

> https üzerinden yayımlanan bir sayfa, tarayıcı güvenliği nedeniyle şifresiz `ws://` broker'a bağlanamaz.
> Paneli yerel ağda `http` ile açın ya da broker için `wss://` kullanın.

### Sorun giderme

| Belirti | Çözüm |
| --- | --- |
| `npm install` "root-owned files" hatası veriyor | `sudo chown -R $(id -u):$(id -g) ~/.npm` komutunu bir kez çalıştırın |
| Bağlantı rozeti "Bağlantı hatası" | Broker çalışıyor mu, adres ws/wss ve port doğru mu, bilgisayar aynı ağda mı kontrol edin |
| Veri geliyor ama ekranda yok | Konu öneki ve sınıf kimliği ESP32 ile aynı mı; **Veri akışı** ekranında "Şemaya uymuyor" yazan mesaj var mı bakın |
| Eski ayarlara dönmek | **Ayarlar → Eşikler → Varsayılan**, broker için **Varsayılan** değerleri yazıp kaydedin |

## Mimari

Web paneli mobil uygulamanın platformdan bağımsız katmanlarını kopyalamadan, doğrudan `../mobile/src` içinden
kullanır (`@/` takma adı). Bu yüzden `mobile/` klasörü web ile birlikte durmalıdır.

| Paylaşılan (`mobile/src`) | Web'e özgü (`web/src`) |
| --- | --- |
| `domain/` — sözleşme (zod), eşikler, ortam skoru ve öneriler | `services/runtime.ts` — mobildeki hattın tarayıcı karşılığı (localStorage, tarayıcı bildirimi) |
| `services/datasource/` — MQTT ve simülasyon veri kaynakları | `store/settings.ts` — mobildeki ayarların localStorage karşılığı |
| `services/simulation/engine.ts` — sınıf simülatörü | `components/`, `views/` — React DOM arayüzü, SVG kroki ve grafikler |
| `store/live.ts`, `hooks/useSeries.ts`, `utils/format.ts` | `styles.css` — mobil tasarım dilinin ("kara tahta ve tebeşir") CSS karşılığı |

Sözleşmede ya da öneri kurallarında yapılan bir değişiklik iki istemciye birlikte yansır.

Teknolojiler: React 19 · TypeScript · Vite · zustand · zod · mqtt.js (WebSocket) · Material Design Icons
