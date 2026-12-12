# AeroClass web paneli

> Geliştiren: **Emine KOCA**. Mobil 1.5.0 (üç düğüm, yazılım FW 0.6) ile uyum, kişi sayımı sayfası ve aydınlık tema ekip tarafından eklendi.

Öğretmen bilgisayarı ve projeksiyon için masaüstü arayüz. Mobil uygulamanın web karşılığıdır: aynı MQTT
broker'ına bağlanır, aynı veri sözleşmesini ([MQTT_SOZLESMESI.md](../docs/MQTT_SOZLESMESI.md)) ve aynı
değerlendirme kurallarını (ortam skoru, öneriler, uyarılar) kullanır. Telefon ve web aynı anda açık olabilir;
birinden duraklatılan kişi sayımı diğerinde de "Sayım duraklatıldı" olarak görünür.

Ölçülenler (üç ESP32 düğümü: Sol, Orta, Sağ): ışık, ses, sıcaklık, nem, hava kalitesi (CO₂ eşdeğeri), iki pencere,
ısı (sınıf içi), menfez (tavan kliması kanalı) ve kamerayla kişi sayısı. Kapı sensörü yok, fan şimdilik yok.

## Ekranlar

| Ekran | İçerik | Mobildeki karşılığı |
| --- | --- | --- |
| **Panel** | Kroki / canlı görüntü sekmesi, kişi · pencere · ışık kutucukları, ortam skoru, öneriler, sayım anahtarı, ölçümler, diğer ölçümler | Panel |
| **Kişi sayımı** | Anlık sayı ve doluluk, canlı görüntü (yalnızca yerel ağ), sayımı duraklatma, uçtan uca bağlantı teşhisi, ölçüm ayrıntıları, gizlilik notu | Kişi sayımı |
| **Ölçüm detayı** | Açıklama, sensör, grafik, eşikler, son değerler (bir ölçüm kartına tıklayınca açılır) | Ölçüm detayı |
| **Grafikler** | 5 dk / 30 dk / 24 sa, eşik çizgileri, fareyle değer okuma | Grafikler |
| **Veri akışı** | Sensör → ESP32 → broker → panel şeması, mesaj hızı, ham MQTT mesajları, şema doğrulama | Akış |
| **Uyarılar** | Anlık geri bildirimler ve uyarı geçmişi; isteğe bağlı tarayıcı bildirimi | Uyarılar |
| **Ayarlar** | Veri kaynağı, demo senaryoları, broker (EMQX Cloud / yerel ön ayarı ve adres denetimi), sınıf adı, eşikler, bildirimler, tema (varsayılan aydınlık) | Ayarlar |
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
sınıf, gürültülü sınıf, teneffüs, havalandırma, boş sınıf, kamera koptu ve karanlık sınıf durumları gösterilebilir.

### Canlı veri (donanım ya da simülatör)

**Ayarlar → MQTT broker** bölümüne mobil uygulamadaki değerlerin aynısını girin ve **Kaydet ve canlı moda geç**'e
basın:

| Alan | Değer |
| --- | --- |
| Broker adresi | `wss://<konsoldaki Address>:8084/mqtt` (düğümlerle aynı EMQX dağıtımı) |
| Sensör konu kökü | `aeroforge/aeroclass/d101` |
| Kullanıcı adı / şifre | Zorunlu (konsol › Access Control › Authentication) |

Adres yanlış yazılırsa (ör. EMQX'te `ws://` ya da 8083 portu) panel kaydetmeden önce uyarır. Şifre yalnızca bu
tarayıcıda (localStorage) saklanır; ortak kullanılan bir bilgisayarda kaydetmeyin. Panel için ayrı bir EMQX
kullanıcısı açmak (yalnızca okuma + `cmd/vision` yazma izni) en güvenli yoldur.

Sensör konu kökü düğüm yazılımıyla, kişi sayımı öneki (`aeroclass`) ve sınıf kimliği (`sinif-101`) kişi sayım
servisinin `.env` dosyasıyla aynı olmalıdır.

Donanımsız canlı deneme: mobil uygulamanın simülatörünü ayrı bir köke yayınlatın, panelde **Sensör konu kökü**nü aynı
değere çevirin; panel ve telefon aynı verileri gösterir.

```bash
cd mobile && npm run simulate -- --url mqtts://<adres>.emqxsl.com:8883 --username <kullanıcı> --password <şifre> --root aeroforge/aeroclass/deneme
```

### Canlı kamera görüntüsü

**Kişi sayımı** sayfasındaki **Canlı görüntüyü aç** (ya da paneldeki **Kamera** sekmesi), sınıftaki bilgisayarda
çalışan sayım servisinin yerel ağda sunduğu görüntüyü gösterir. Görüntü broker'dan ve buluttan geçmez; bu yüzden
paneli açan bilgisayar sınıftaki bilgisayarla **aynı ağda** olmalıdır. Sekme arka plana geçince akış kesilir.

Panel https adresinden açılmışsa tarayıcı, yerel ağdaki http görüntüyü güvenlik gereği engeller (karışık içerik).
Panel bunu algılar ve görüntüyü yeni sekmede açmayı önerir; kalıcı çözüm paneli yerel ağda `http` ile çalıştırmaktır
(`npm run dev` ya da `npm run preview`).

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
| Bağlantı rozeti "Bağlantı hatası" | Broker çalışıyor mu, adres ws/wss ve port doğru mu, kullanıcı adı/şifre doğru mu kontrol edin; Ayarlar'daki sarı uyarıları okuyun |
| Kişi sayısı "—", "Sayım duraklatıldı" yazıyor | Sayım panelden ya da telefondan duraklatılmış; **Kişi sayımı** sayfasındaki anahtarla açın |
| Canlı görüntü açılmıyor | Bu bilgisayar sınıftaki bilgisayarla aynı ağda mı; Windows Güvenlik Duvarı Python'a (Özel ağ) izin veriyor mu |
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
| `services/pipeline.ts` — ayrıştırma, değerlendirme, uyarı ve cihaz zaman aşımı | `services/mqttSource.ts` — tarayıcı MQTT bağlantısı |
| `domain/occupancy.ts`, `domain/camera.ts`, `domain/preview.ts`, `domain/broker.ts` — kişi sayısının güvenilirliği, teşhis, canlı görüntü, broker denetimi | `components/CameraPreview.tsx` — yerel ağdaki MJPEG görüntü |
| `store/live.ts`, `hooks/useSeries.ts`, `hooks/useOccupancy.ts`, `utils/format.ts` | `styles.css` — mobil tasarım dilinin ("kara tahta ve tebeşir") CSS karşılığı |

Sözleşmede ya da öneri kurallarında yapılan bir değişiklik iki istemciye birlikte yansır.

Teknolojiler: React 19 · TypeScript · Vite · zustand · zod · mqtt.js (WebSocket) · Material Design Icons
