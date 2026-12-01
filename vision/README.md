# AeroClass — kişi sayım servisi

Tapo C200 kameranın RTSP akışını okur, YOLO11n ile kişileri sayar ve sonucu MQTT ile yayımlar.
Görüntüler diske yazılmaz ve hiçbir yere gönderilmez; yalnızca kişi sayısı iletilir.

```bash
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env               # RTSP_URL ve MQTT_HOST'u düzenleyin
python person_counter.py --show    # önizleme penceresiyle
```

Kamera olmadan bir video dosyasıyla deneme: `python person_counter.py --source sinif.mp4 --show`

Ayarlar `.env.example` dosyasında açıklanmıştır. Kamera kurulumu: [docs/KURULUM.md](../docs/KURULUM.md#5-kamera-ve-kişi-sayımı)
