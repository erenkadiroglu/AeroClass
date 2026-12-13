import numpy as np
import pytest

from aeroclass_vision.counting import (
    RateMeter,
    Sample,
    TimeWindow,
    analyze_light,
    filter_by_roi,
    format_roi,
    mask_url,
    occupancy_payload,
    parse_roi,
    point_in_polygon,
    status_payload,
)

SQUARE = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]


class TestRoi:
    def test_empty_means_whole_frame(self):
        assert parse_roi("") == []
        assert parse_roi("  ") == []

    def test_parse_and_format_roundtrip(self):
        pts = parse_roi("0.05,0.10; 0.95,0.10 ;0.95,0.98;0.05,0.98;")
        assert pts == [(0.05, 0.10), (0.95, 0.10), (0.95, 0.98), (0.05, 0.98)]
        assert parse_roi(format_roi(pts)) == pts

    @pytest.mark.parametrize("text", ["0.1,0.1;0.2,0.2", "0.1;0.2;0.3", "a,b;0,0;1,1", "0,0;1.5,0;1,1"])
    def test_invalid(self, text):
        with pytest.raises(ValueError):
            parse_roi(text)

    @pytest.mark.parametrize(
        ("pt", "inside"),
        [((0.5, 0.5), True), ((1.5, 0.5), False), ((-0.1, 0.5), False), ((0.0, 0.5), True), ((1.0, 1.0), True), ((0.5, 1.01), False)],
    )
    def test_point_in_square(self, pt, inside):
        assert point_in_polygon(*pt, SQUARE) is inside

    def test_point_in_concave_polygon(self):
        # "L" biçimi: sağ üst çeyrek dışarıda
        poly = [(0, 0), (0.5, 0), (0.5, 0.5), (1, 0.5), (1, 1), (0, 1)]
        assert point_in_polygon(0.25, 0.25, poly)
        assert not point_in_polygon(0.75, 0.25, poly)
        assert point_in_polygon(0.75, 0.75, poly)

    def test_filter_uses_foot_point(self):
        # Sol yarı bölge; kişi kutusunun gövdesi bölgede ama ayakları dışarıda → sayılmaz
        roi = [(0, 0), (0.5, 0), (0.5, 1), (0, 1)]
        inside_person = ((100, 100, 200, 400), 0.9)  # ayak (150, 400) → içeride
        corridor_person = ((300, 50, 700, 300), 0.8)  # ayak (500, 300) → 640 genişlikte x=0.78 → dışarıda
        kept = filter_by_roi([inside_person, corridor_person], roi, 640, 480)
        assert kept == [inside_person]

    def test_filter_without_roi_keeps_all(self):
        dets = [((0, 0, 10, 10), 0.5), ((5, 5, 20, 20), 0.6)]
        assert filter_by_roi(dets, [], 640, 480) == dets


class TestTimeWindow:
    def test_time_based_trimming(self):
        w = TimeWindow(10)
        for t in range(0, 15):
            w.add(Sample(float(t), t, None))
        # Yalnızca t ∈ [4, 14] kalır
        assert len(w) == 11
        assert w.median_count() == 9

    def test_median_suppresses_single_frame_errors(self):
        w = TimeWindow(10)
        for t, c in enumerate([12, 12, 3, 12, 12, 25, 12]):  # tek karelik kapanma ve çift tespit
            w.add(Sample(float(t), c, 0.8))
        assert w.median_count() == 12

    def test_empty(self):
        w = TimeWindow(5)
        assert w.median_count() is None
        assert w.mean_confidence() is None

    def test_confidence_ignores_empty_frames(self):
        # H5: kimse yokken güven skoru eski değerde takılı kalmamalı
        w = TimeWindow(10)
        w.add(Sample(0, 2, 0.9))
        w.add(Sample(1, 0, None))
        assert w.mean_confidence() == pytest.approx(0.9)
        w2 = TimeWindow(10)
        w2.add(Sample(0, 0, None))
        assert w2.mean_confidence() is None

    def test_clear(self):
        w = TimeWindow(10)
        w.add(Sample(0, 5, 0.5))
        w.clear()
        assert w.median_count() is None

    def test_rejects_non_positive(self):
        with pytest.raises(ValueError):
            TimeWindow(0)


def test_rate_meter():
    m = RateMeter(5)
    for i in range(11):
        m.tick(i * 0.5)  # 2 kare/sn
    assert m.rate(5.0) == pytest.approx(2.0)
    assert m.rate(100.0) == 0.0  # uzun süre kare yok


class TestLight:
    def test_bright_color(self):
        rng = np.random.default_rng(1)
        img = rng.integers(60, 230, size=(360, 640, 3), dtype=np.uint8)
        info = analyze_light(img)
        assert not info.grayscale
        assert not info.low_light

    def test_infrared_grayscale(self):
        gray = np.random.default_rng(2).integers(40, 200, size=(360, 640), dtype=np.uint8)
        img = np.dstack([gray, gray, gray])
        info = analyze_light(img)
        assert info.grayscale
        assert info.low_light

    def test_dark(self):
        img = np.random.default_rng(3).integers(0, 40, size=(360, 640, 3), dtype=np.uint8)
        assert analyze_light(img).low_light

    def test_white_wall_color_scene_is_not_infrared(self):
        # Sahada görülen yanlış alarm: karenin çoğu beyaz duvar, ortalama renklilik düşük ama kare renkli.
        rng = np.random.default_rng(4)
        img = np.clip(205 + rng.integers(-1, 2, size=(1080, 1920, 3)), 0, 255).astype(np.uint8)
        img[700:900, 300:500] = (40, 60, 170)  # kırmızı bir mont (~%2 alan)
        info = analyze_light(img)
        assert not info.grayscale
        assert not info.low_light

    def test_infrared_with_compression_noise(self):
        # Kızılötesi karede kanallar sıkıştırma yüzünden ±1 oynayabilir; yine siyah-beyaz sayılmalı.
        rng = np.random.default_rng(5)
        gray = rng.integers(30, 220, size=(720, 1280)).astype(np.int16)
        img = np.clip(np.dstack([gray + rng.integers(-1, 2, gray.shape) for _ in range(3)]), 0, 255).astype(np.uint8)
        assert analyze_light(img).grayscale


def test_window_low_light_needs_majority():
    w = TimeWindow(10)
    assert not w.low_light()
    for t, low in enumerate([True, False, True, False]):
        w.add(Sample(float(t), 1, 0.8, low))
    assert not w.low_light()  # yarı yarıya: bayrak açılmaz (titreme yok)
    w.add(Sample(4.0, 1, 0.8, True))
    assert w.low_light()


class TestPayloads:
    def test_occupancy_matches_contract(self):
        p = occupancy_payload(1765370000.7, 17, 0.8234, 1.94, "tapo-c200", False)
        assert p == {"v": 1, "ts": 1765370000, "count": 17, "confidence": 0.82, "fps": 1.9, "source": "tapo-c200", "lowLight": False}

    def test_occupancy_carries_capacity(self):
        assert occupancy_payload(0, 3, None, 2, "cam", False, 40)["capacity"] == 40
        assert "capacity" not in occupancy_payload(0, 3, None, 2, "cam", False, 0)

    def test_occupancy_omits_unknown_confidence(self):
        assert "confidence" not in occupancy_payload(0, 0, None, 2, "cam", True)

    def test_status(self):
        assert status_payload(False) == {"online": False}
        assert status_payload(True, "no_signal", "yolo11n-640") == {"online": True, "fw": "yolo11n-640", "camera": "no_signal"}


@pytest.mark.parametrize(
    ("url", "masked"),
    [
        ("rtsp://kamera:Gizli123@192.168.1.50:554/stream1", "rtsp://kamera:***@192.168.1.50:554/stream1"),
        ("rtsp://192.168.1.50:554/stream2", "rtsp://192.168.1.50:554/stream2"),
        ("sinif.mp4", "sinif.mp4"),
    ],
)
def test_mask_url(url, masked):
    assert mask_url(url) == masked
