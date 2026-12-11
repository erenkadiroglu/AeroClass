"""
AeroClass kişi sayım servisi.

Tapo C200 kameranın RTSP görüntü akışını okur, YOLO ile karedeki kişileri sayar ve sonucu
MQTT veri sözleşmesine göre yayımlar:

    <önek>/<sınıf>/occupancy       {"v":1,"ts":...,"count":17,"confidence":0.82,"fps":1.9,"source":"tapo-c200","lowLight":false}
    <önek>/<sınıf>/status/vision   {"online":true,"fw":"yolo11n-640","camera":"ok"}  (retained, LWT)

Gizlilik: Görüntüler yalnızca bellekte anlık işlenir; diske yazılmaz ve hiçbir yere gönderilmez.
Yalnızca kişi sayısı iletilir.

Kullanım:
    python person_counter.py                      # .env ayarlarıyla
    python person_counter.py --show               # önizleme penceresiyle (kurulum)
    python person_counter.py --source video.mp4 --show --no-mqtt   # kamera ve broker olmadan deneme
"""

from aeroclass_vision.service import main

if __name__ == "__main__":
    main()
