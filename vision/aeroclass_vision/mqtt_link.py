"""MQTT bağlantısı: sözleşmeye göre `occupancy` ve retained `status/vision` yayımlar.

Düğüm yazılımı (FW 0.6) kişi sayısını kendi başlığından okur: retained `<sensör kökü>/sinif/doluluk`
de buradan yayımlanır (boş sınıfta "ışıklar kapatılabilir" önerisi için). Aynı başlığa başka bir program
(arkadaşın sınıf PC'si yazılımı, `aeroclass_pc.py`) yazıyorsa servis geri çekilir; iki karar birbirini ezmez.

Uygulamadan gelen `cmd/vision` komutunu dinler (sayımı duraklat / sürdür). Komut retained gönderilir;
servis yeniden başlasa da son tercih broker'dan geri gelir.
"""

from __future__ import annotations

import json
import logging
import os
import threading
import time

import paho.mqtt.client as mqtt

from .config import Config
from .counting import (
    CAMERA_CONNECTING,
    DOLULUK_BILINMIYOR,
    DOLULUK_FOREIGN_FRESH_S,
    doluluk_payload,
    is_foreign_doluluk,
    parse_vision_command,
    status_payload,
)

log = logging.getLogger("aeroclass.vision.mqtt")


def explain_refusal(reason) -> str:
    """Broker'ın bağlantıyı reddetme nedenini Türkçe ve ne yapılacağıyla açıklar."""
    value = getattr(reason, "value", reason)
    if value in (4, 134):
        return "kullanıcı adı veya şifre yanlış (.env içinde MQTT_USER / MQTT_PASS; EMQX konsolunda Access Control)"
    if value in (5, 135):
        # Mosquitto ve bazı brokerlar yanlış şifrede de bu kodu döndürür.
        return (
            "yetkisiz: kullanıcı adı/şifre yanlış ya da bu kullanıcının izni yok "
            "(.env içinde MQTT_USER / MQTT_PASS; EMQX konsolunda Access Control)"
        )
    if value in (2, 133):
        return "istemci kimliği reddedildi"
    if value in (3, 136):
        return "broker şu an hizmet vermiyor, biraz sonra tekrar denenecek"
    return str(reason)


def configure_client(c: mqtt.Client, cfg: Config) -> None:
    """Kullanıcı adı/şifre ve şifreli bağlantı (TLS). Servis ve bağlantı testi aracı aynı ayarı kullanır."""
    if cfg.mqtt_user:
        c.username_pw_set(cfg.mqtt_user, cfg.mqtt_pass)
    if cfg.mqtt_tls:
        # CA dosyası yoksa işletim sisteminin güvenilir kök sertifikaları kullanılır.
        # Sertifika ve sunucu adı her zaman doğrulanır; doğrulamayı kapatan bir ayar bilerek yoktur.
        c.tls_set(ca_certs=cfg.mqtt_ca_file or None)


class MqttLink:
    def __init__(self, cfg: Config, preview: dict | None = None):
        self.cfg = cfg
        # Yerel ağ önizlemesinin adresi ve anahtarı; uygulama bunu durum mesajından öğrenir.
        self.preview = preview
        self.occupancy_topic = f"{cfg.base}/occupancy"
        self.status_topic = f"{cfg.base}/status/vision"
        self.command_topic = f"{cfg.base}/cmd/vision"
        self.doluluk_topic = f"{cfg.sensor_root}/sinif/doluluk" if cfg.sensor_root else None
        self._doluluk_sent = False
        self._foreign_until = 0.0  # time.monotonic(); bu ana kadar başka bir program yayımlıyor sayılır
        self._camera_state: str = CAMERA_CONNECTING
        self._paused = False
        self._lock = threading.Lock()
        self.connected = False

        c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"aeroclass-vision-{cfg.room}-{os.getpid()}")
        configure_client(c, cfg)
        self._fail_count = 0
        # Servis beklenmedik şekilde koparsa broker bunu yayımlar.
        c.will_set(self.status_topic, json.dumps(status_payload(False)), qos=1, retain=True)
        c.on_connect = self._on_connect
        c.on_connect_fail = self._on_connect_fail
        c.on_disconnect = self._on_disconnect
        c.on_message = self._on_message
        c.reconnect_delay_set(min_delay=1, max_delay=10)
        self.client = c

    def start(self) -> MqttLink:
        self.client.connect_async(self.cfg.mqtt_host, self.cfg.mqtt_port, keepalive=30)
        self.client.loop_start()
        return self

    def _on_connect(self, _c, _userdata, _flags, reason, _props) -> None:
        if reason.is_failure:
            log.error("MQTT bağlantısı reddedildi: %s", explain_refusal(reason))
            return
        self.connected = True
        self._fail_count = 0
        log.info(
            "MQTT bağlı: %s:%s%s (%s/…)",
            self.cfg.mqtt_host, self.cfg.mqtt_port, " [şifreli]" if self.cfg.mqtt_tls else "", self.cfg.base,
        )  # fmt: skip
        self.client.subscribe(self.command_topic, qos=1)
        if self.doluluk_topic:
            self.client.subscribe(self.doluluk_topic, qos=1)
        # Yeniden bağlanınca güncel kamera durumunu tekrar bildir.
        with self._lock:
            state = self._camera_state
        self._publish_status(state)

    def _on_connect_fail(self, _c, _userdata) -> None:
        # Ağ / TLS düzeyinde hata (adres yanlış, port kapalı, sertifika doğrulanamadı). Günlük dolmasın diye seyrek yazılır.
        self._fail_count += 1
        if self._fail_count == 1 or self._fail_count % 10 == 0:
            log.warning(
                "MQTT broker'a ulaşılamıyor (%s:%s%s), yeniden deneniyor. Ayrıntılı teşhis: python -m tools.check_mqtt",
                self.cfg.mqtt_host, self.cfg.mqtt_port, ", şifreli" if self.cfg.mqtt_tls else "",
            )  # fmt: skip

    def _on_disconnect(self, _c, _userdata, _flags, reason, _props) -> None:
        if self.connected:
            log.warning("MQTT bağlantısı koptu (%s), yeniden bağlanılacak", reason)
        self.connected = False

    def _on_message(self, _c, _userdata, msg) -> None:
        if msg.topic == self.doluluk_topic:
            self._on_doluluk(msg.payload)
            return
        paused = parse_vision_command(msg.payload)
        if paused is None:
            log.warning("Geçersiz komut yok sayıldı (%s): %r", msg.topic, bytes(msg.payload)[:80])
            return
        with self._lock:
            changed = paused != self._paused
            self._paused = paused
            state = self._camera_state
        if changed:
            log.info(
                "Uygulamadan komut: sayım %s",
                "DURAKLATILDI (görüntü işlenmiyor, sayı gönderilmiyor)" if paused else "sürdürülüyor",
            )
        # Değişmese de durumu yayımla: uygulama komutun ulaştığını bu mesajla anlar.
        if self.connected:
            self._publish_status(state)

    @property
    def paused(self) -> bool:
        return self._paused

    def _publish_status(self, camera_state: str) -> None:
        payload = status_payload(
            True, camera=camera_state, fw=self.cfg.model_label, paused=self._paused, roi=bool(self.cfg.roi), preview=self.preview
        )
        self.client.publish(self.status_topic, json.dumps(payload), qos=1, retain=True)

    def set_camera_state(self, state: str) -> None:
        """Kamera durumu değiştiğinde (ok / connecting / no_signal) retained durum mesajını günceller (H2)."""
        with self._lock:
            if state == self._camera_state:
                return
            self._camera_state = state
        if self.connected:
            self._publish_status(state)

    def publish_occupancy(self, payload: dict) -> None:
        self.client.publish(self.occupancy_topic, json.dumps(payload, separators=(",", ":")), qos=0)

    def _on_doluluk(self, raw: bytes) -> None:
        if not is_foreign_doluluk(raw, time.time()):
            return
        with self._lock:
            first = not self.doluluk_yielding
            self._foreign_until = time.monotonic() + DOLULUK_FOREIGN_FRESH_S
        if first:
            log.warning(
                "%s başlığına başka bir program yazıyor (büyük olasılıkla sınıf PC'si: aeroclass_pc.py). Kamera servisi "
                "o çalıştığı sürece bu başlığa yazmıyor. Kişi sayısı uygulamaya her zamanki gibi gider. "
                "Bu uyarıyı kapatmak için .env içinde SENSOR_ROOT=0.",
                self.doluluk_topic,
            )

    @property
    def doluluk_yielding(self) -> bool:
        """Başka bir program `sinif/doluluk` yayımlıyor: bu servis o başlığa yazmaz."""
        return time.monotonic() < self._foreign_until

    def publish_doluluk(self, payload: dict) -> None:
        """Düğümlere sınıf durumu (retained). Düğümler yalnızca `durum` alanını okur."""
        if not self.doluluk_topic or self.doluluk_yielding:
            return
        self._doluluk_sent = True
        self.client.publish(self.doluluk_topic, json.dumps(payload, separators=(",", ":")), qos=1, retain=True)

    def close(self) -> None:
        try:
            if self._doluluk_sent and self.connected and not self.doluluk_yielding:
                # Servis kapanınca son "boş" kararı broker'da kalmasın: düğümler ışık önerisini yanlışlıkla vermesin.
                stale = doluluk_payload(time.time(), DOLULUK_BILINMIYOR, None)
                self.client.publish(self.doluluk_topic, json.dumps(stale, separators=(",", ":")), qos=1, retain=True)
            info = self.client.publish(self.status_topic, json.dumps(status_payload(False)), qos=1, retain=True)
            if self.connected:
                info.wait_for_publish(2)
        except (RuntimeError, ValueError):
            pass
        self.client.loop_stop()
        self.client.disconnect()
