"""MQTT broker bağlantı testi (yerel Mosquitto veya EMQX Cloud).

`.env` içindeki MQTT ayarlarıyla broker'a bağlanmayı adım adım dener ve her adımda ne olduğunu Türkçe yazar:

    python -m tools.check_mqtt

1. Adres çözümleme (DNS)      → adres doğru mu?
2. Port erişimi (TCP)         → okul/ev ağı bu portu engelliyor mu?
3. Şifreli bağlantı (TLS)     → sertifika doğrulanıyor mu? (yalnızca TLS açıksa)
4. Oturum açma (MQTT)         → kullanıcı adı / şifre doğru mu?
5. Mesaj gidip geliyor mu     → yayın + abonelik izni var mı, gecikme ne kadar?

Kamera ya da model gerekmez. Şifre ekrana yazılmaz.
"""

from __future__ import annotations

import json
import socket
import ssl
import sys
import threading
import time
import uuid
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import paho.mqtt.client as mqtt

from aeroclass_vision.config import Config, load_mqtt_config
from aeroclass_vision.mqtt_link import configure_client, explain_refusal

OK, FAIL, INFO = "[ OK ]", "[HATA]", "[ -- ]"
TIMEOUT_S = 8.0


def check_dns(cfg: Config) -> bool:
    try:
        addrs = sorted({a[4][0] for a in socket.getaddrinfo(cfg.mqtt_host, cfg.mqtt_port, type=socket.SOCK_STREAM)})
    except socket.gaierror:
        print(f"{FAIL} Adres bulunamadı: {cfg.mqtt_host}")
        print("       .env içindeki MQTT_HOST'u kontrol edin (EMQX konsolu > Overview > Address; başında mqtts:// olmadan).")
        return False
    print(f"{OK} Adres çözüldü: {cfg.mqtt_host} → {', '.join(addrs[:3])}")
    return True


def check_tcp(cfg: Config) -> bool:
    t0 = time.perf_counter()
    try:
        with socket.create_connection((cfg.mqtt_host, cfg.mqtt_port), timeout=TIMEOUT_S):
            pass
    except OSError as e:
        print(f"{FAIL} Porta ulaşılamadı: {cfg.mqtt_host}:{cfg.mqtt_port} ({e.__class__.__name__})")
        if cfg.mqtt_port == 8883:
            print("       Bazı okul/kurum ağları 8883 portunu engeller. Telefonun mobil veri paylaşımıyla deneyin;")
            print("       çalışırsa ağ yöneticisinden 8883 (ve uygulama için 8084) portlarına izin isteyin.")
        else:
            print("       Broker çalışıyor mu, port doğru mu? Yerel Mosquitto için 1883, EMQX Cloud için 8883.")
        return False
    print(f"{OK} Port açık: {cfg.mqtt_port} ({(time.perf_counter() - t0) * 1000:.0f} ms)")
    return True


def check_tls(cfg: Config) -> bool:
    if not cfg.mqtt_tls:
        print(f"{INFO} Şifreli bağlantı kapalı (MQTT_TLS). Yerel ağdaki Mosquitto için normaldir.")
        return True
    ctx = ssl.create_default_context(cafile=cfg.mqtt_ca_file or None)
    try:
        with (
            socket.create_connection((cfg.mqtt_host, cfg.mqtt_port), timeout=TIMEOUT_S) as raw,
            ctx.wrap_socket(raw, server_hostname=cfg.mqtt_host) as tls,
        ):
            cert = tls.getpeercert() or {}
            version = tls.version()
    except ssl.SSLCertVerificationError as e:
        print(f"{FAIL} Sunucu sertifikası doğrulanamadı: {e.verify_message}")
        print("       EMQX konsolu > Overview > CA Certificate dosyasını indirip .env içinde MQTT_CA_FILE ile gösterin.")
        print("       Bilgisayarın tarih/saatinin doğru olduğundan da emin olun.")
        return False
    except (ssl.SSLError, OSError) as e:
        print(f"{FAIL} Şifreli bağlantı kurulamadı: {e}")
        print("       Port şifreli bağlantı beklemiyor olabilir: 8883 şifreli, 1883 şifresizdir (MQTT_TLS ayarı).")
        return False
    issuer = dict(x[0] for x in cert.get("issuer", ())).get("organizationName", "?")
    print(f"{OK} Şifreli bağlantı: {version}, sertifikayı veren: {issuer}, geçerlilik sonu: {cert.get('notAfter', '?')}")
    return True


def check_mqtt(cfg: Config) -> bool:
    connected = threading.Event()
    got = threading.Event()
    state: dict = {}
    topic = f"{cfg.base}/diag/{uuid.uuid4().hex[:8]}"

    c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"aeroclass-check-{uuid.uuid4().hex[:6]}")
    configure_client(c, cfg)

    def on_connect(_c, _u, _f, reason, _p):
        state["reason"] = reason
        connected.set()

    def on_subscribe(_c, _u, _mid, reason_codes, _p):
        state["sub"] = reason_codes

    def on_message(_c, _u, msg):
        state["rtt"] = (time.perf_counter() - state["sent"]) * 1000
        got.set()

    c.on_connect, c.on_subscribe, c.on_message = on_connect, on_subscribe, on_message
    try:
        c.connect(cfg.mqtt_host, cfg.mqtt_port, keepalive=15)
    except (OSError, ssl.SSLError) as e:
        print(f"{FAIL} MQTT bağlantısı açılamadı: {e}")
        return False
    c.loop_start()
    try:
        if not connected.wait(TIMEOUT_S):
            print(f"{FAIL} Broker {TIMEOUT_S:.0f} sn içinde yanıt vermedi.")
            if not cfg.mqtt_tls and cfg.mqtt_port in (8883, 8084):
                print(f"       {cfg.mqtt_port} şifreli bağlantı portudur: .env içinde MQTT_TLS=auto (veya 1) olmalı.")
            return False
        reason = state["reason"]
        if reason.is_failure:
            print(f"{FAIL} Broker oturumu reddetti: {explain_refusal(reason)}")
            return False
        who = f"kullanıcı: {cfg.mqtt_user}" if cfg.mqtt_user else "kullanıcı adı yok (anonim)"
        print(f"{OK} Oturum açıldı ({who})")

        c.subscribe(topic, qos=1)
        time.sleep(0.5)
        codes = state.get("sub") or []
        if any(getattr(rc, "is_failure", False) for rc in codes):
            print(f"{FAIL} '{cfg.base}/…' başlıklarına abone olma izni yok (EMQX konsolu > Access Control > Authorization).")
            return False
        state["sent"] = time.perf_counter()
        c.publish(topic, json.dumps({"test": True}), qos=1)
        if not got.wait(TIMEOUT_S):
            print(f"{FAIL} Deneme mesajı geri gelmedi: '{cfg.base}/…' başlıklarına yayın izni olmayabilir.")
            return False
        print(f"{OK} Mesaj gidip geldi: {state['rtt']:.0f} ms ({topic})")
        return True
    finally:
        c.loop_stop()
        c.disconnect()


def main() -> int:
    cfg = load_mqtt_config()
    print("AeroClass — MQTT broker bağlantı testi")
    print(
        f"       Broker: {cfg.mqtt_host}:{cfg.mqtt_port} | şifreli: {'evet' if cfg.mqtt_tls else 'hayır'}"
        f"{' | CA: ' + cfg.mqtt_ca_file if cfg.mqtt_ca_file else ''} | başlık kökü: {cfg.base}/"
    )
    print()
    ok = check_dns(cfg) and check_tcp(cfg) and check_tls(cfg) and check_mqtt(cfg)
    print()
    if not ok:
        print("Sonuç: bağlantı kurulamadı. Yukarıdaki ilk [HATA] satırı sorunun kaynağıdır.")
        return 1
    print("Sonuç: broker hazır. Sayım servisi bu ayarlarla bağlanabilir.")
    if cfg.mqtt_tls:
        print(f"Uygulamada kullanılacak adres: wss://{cfg.mqtt_host}:8084/mqtt (EMQX Cloud; kullanıcı adı ve şifre gerekir)")
    else:
        print("Uygulamada kullanılacak adres: ws://<bu bilgisayarın IP adresi>:9001 (yerel Mosquitto, telefon aynı Wi-Fi'da)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
