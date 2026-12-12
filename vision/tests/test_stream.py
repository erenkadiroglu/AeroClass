"""Anlık yayın ve yerel ağ önizlemesi — kamera, model ve broker olmadan."""

import itertools
import threading
import time
import urllib.error
import urllib.request

import numpy as np
import pytest

from aeroclass_vision.capture import Frame
from aeroclass_vision.config import Config
from aeroclass_vision.counting import CAMERA_OK, status_payload
from aeroclass_vision.render import blur_heads
from aeroclass_vision.service import count_loop
from aeroclass_vision.stream import BOUNDARY, PreviewServer, Snapshot, SnapshotBox, preview_info, view_page

# --------------------------------------------------------------------------- sahte parçalar


class FakeSource:
    state = CAMERA_OK

    def __init__(self):
        self.seq = 0

    def wait_newer(self, after_seq, timeout):
        time.sleep(0.01)
        self.seq += 1
        img = np.full((360, 640, 3), 90, np.uint8)
        img[100:300, 200:320] = 200  # "kişi"
        return Frame(img, self.seq, time.monotonic())

    def age(self):
        return 0.0


class ScriptedDetector:
    """İlk `switch_after` çağrıda `first` kişi, sonra `second` kişi bulur."""

    last_ms = 1.0

    def __init__(self, first, second, switch_after):
        self.first, self.second, self.switch_after = first, second, switch_after
        self.calls = 0

    def detect(self, image, roi):
        self.calls += 1
        n = self.first if self.calls <= self.switch_after else self.second
        return [((10.0 * i, 10.0, 10.0 * i + 30, 80.0), 0.9) for i in range(n)]


class FakeLink:
    paused = False

    def __init__(self):
        self.published = []

    def set_camera_state(self, state):
        pass

    def publish_occupancy(self, payload):
        self.published.append((time.monotonic(), payload["count"]))

    def publish_doluluk(self, payload):
        pass


def run_loop(detector, cfg, seconds):
    link, stop = FakeLink(), threading.Event()
    t = threading.Thread(target=count_loop, args=(cfg, FakeSource(), detector, link, stop))
    t.start()
    time.sleep(seconds)
    stop.set()
    t.join(3)
    return link.published


# --------------------------------------------------------------------------- anlık yayın


def test_count_change_is_published_immediately_not_on_the_interval():
    cfg = Config(source="x", target_fps=40, smoothing_s=0.15, interval=60)
    started = time.monotonic()
    published = run_loop(ScriptedDetector(1, 3, switch_after=20), cfg, 1.5)
    counts = [c for _, c in published]
    assert counts[0] == 1 and counts[-1] == 3
    # Aralık 60 sn olduğu hâlde değişiklik beklemeden yayımlandı; aynı sayı art arda tekrar gönderilmedi.
    assert all(a != b for a, b in itertools.pairwise(counts))
    t_change = next(t for t, c in published if c == 3)
    assert t_change - started < 1.5


def test_unchanged_count_is_still_sent_on_the_heartbeat_interval():
    cfg = Config(source="x", target_fps=40, smoothing_s=0.15, interval=0.25)
    published = run_loop(ScriptedDetector(2, 2, switch_after=0), cfg, 1.2)
    assert len(published) >= 3
    assert {c for _, c in published} == {2}


def test_new_defaults_favour_fast_updates():
    cfg = Config(source="x")
    assert cfg.smoothing_s <= 2 and cfg.target_fps >= 4 and cfg.interval >= 5


# --------------------------------------------------------------------------- durum mesajı


def test_status_carries_preview_only_while_online():
    info = {"url": "http://192.168.0.10:8090", "token": "t"}
    assert status_payload(True, "ok", preview=info)["preview"] == info
    assert "preview" not in status_payload(False, preview=info)
    assert "preview" not in status_payload(True, "ok")


def test_preview_info_prefers_configured_url():
    cfg = Config(source="x", preview_url="http://10.0.0.5:9000")
    assert preview_info(cfg, 8090, "abc") == {"url": "http://10.0.0.5:9000", "token": "abc"}


def test_view_page_embeds_escaped_token():
    page = view_page('a"b<c').decode()
    assert "stream.mjpg?token=a%22b%3Cc" in page
    assert '"b<c' not in page


# --------------------------------------------------------------------------- önizleme sunucusu


@pytest.fixture
def server():
    box = SnapshotBox()
    box.set(Snapshot(people=[((200, 100, 320, 300), 0.9)], count=1, fps=4.0, state=CAMERA_OK))
    srv = PreviewServer(FakeSource(), box, roi=[], token="gizli-anahtar", port=0, fps=20, host="127.0.0.1").start()
    yield srv, box
    srv.stop()


def get(srv, path, timeout=3):
    return urllib.request.urlopen(f"http://127.0.0.1:{srv.port}{path}", timeout=timeout)


def test_health_needs_no_token(server):
    srv, _ = server
    assert get(srv, "/health").read() == b"ok"


@pytest.mark.parametrize("path", ["/snapshot.jpg", "/snapshot.jpg?token=yanlis", "/view", "/stream.mjpg?token="])
def test_image_endpoints_refuse_without_valid_token(server, path):
    srv, _ = server
    with pytest.raises(urllib.error.HTTPError) as e:
        get(srv, path)
    assert e.value.code == 403


def test_snapshot_returns_jpeg(server):
    srv, _ = server
    body = get(srv, "/snapshot.jpg?token=gizli-anahtar").read()
    assert body[:2] == b"\xff\xd8"  # JPEG imzası


def test_view_page_is_served_with_token(server):
    srv, _ = server
    assert b"stream.mjpg?token=gizli-anahtar" in get(srv, "/view?token=gizli-anahtar").read()


def test_stream_sends_mjpeg_parts_and_frees_slot_on_disconnect(server):
    srv, _ = server
    resp = get(srv, "/stream.mjpg?token=gizli-anahtar")
    assert resp.headers["Content-Type"].startswith("multipart/x-mixed-replace")
    chunk = resp.read(4096)
    assert f"--{BOUNDARY}".encode() in chunk and b"\xff\xd8" in chunk
    assert srv.viewers == 1
    resp.close()
    deadline = time.monotonic() + 3
    while srv.viewers and time.monotonic() < deadline:
        time.sleep(0.05)
    assert srv.viewers == 0


def test_paused_service_streams_placeholder_not_camera(server, monkeypatch):
    srv, box = server
    box.set(Snapshot(state=CAMERA_OK, paused=True))
    rendered = []
    original = srv._render
    monkeypatch.setattr(srv, "_render", lambda image: rendered.append(original(image)) or rendered[-1])
    get(srv, "/snapshot.jpg?token=gizli-anahtar").read()
    # Duraklatılmışken kamera karesi (gri zemin) değil, siyah bilgi ekranı gönderilir.
    assert rendered and rendered[-1].mean() < 30


def test_unknown_path_is_404(server):
    srv, _ = server
    with pytest.raises(urllib.error.HTTPError) as e:
        get(srv, "/../../etc/passwd")
    assert e.value.code == 404


# --------------------------------------------------------------------------- yüz bulanıklaştırma


def test_blur_heads_changes_only_the_head_region():
    rng = np.random.default_rng(0)
    img = rng.integers(0, 255, (200, 200, 3), dtype=np.uint8)
    before = img.copy()
    blur_heads(img, [(50, 20, 150, 180)])
    head = (slice(20, 60), slice(70, 130))
    legs = (slice(120, 180), slice(50, 150))
    assert not np.array_equal(img[head], before[head])
    assert np.array_equal(img[legs], before[legs])


def test_minimal_overlay_covers_little_of_the_frame():
    """Uygulamadaki akışta bilgi etiketi küçük kalır; bilgisayar penceresindeki ayrıntılı kutu büyüktür."""
    import numpy as np

    from aeroclass_vision.render import annotate

    frame = np.full((540, 960, 3), 200, dtype=np.uint8)
    args = (frame, [], 12, None, 4.0, "ok", [], 960, 540)
    full = annotate(*args, text_scale=1.0)
    mini = annotate(*args, text_scale=1.0, minimal=True)
    changed_full = (np.abs(full.astype(int) - 200).sum(axis=2) > 0).mean()
    changed_mini = (np.abs(mini.astype(int) - 200).sum(axis=2) > 0).mean()
    assert changed_mini < 0.03
    assert changed_mini < changed_full / 3
    # Etiket sağ altta: sol üst çeyrek hiç değişmez
    assert (mini[:270, :480] == 200).all()
