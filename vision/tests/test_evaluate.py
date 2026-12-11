import pytest

from tools.evaluate import acceptance, summarize


def test_summarize_basic():
    s = summarize([0, 2, 4, 12, 20], [0, 2, 3, 12, 23])
    assert s["n"] == 5
    assert s["mae"] == pytest.approx(0.8)
    assert s["bias"] == pytest.approx(0.4)
    assert s["exact"] == pytest.approx(0.6)
    assert s["within1"] == pytest.approx(0.8)
    assert s["within2"] == pytest.approx(0.8)
    assert s["mae[0]"] == 0
    assert s["mae[1–10]"] == pytest.approx(0.5)
    assert s["mae[11–30]"] == pytest.approx(1.5)


def test_undercount_has_negative_bias():
    assert summarize([10, 10], [8, 9])["bias"] == pytest.approx(-1.5)


def test_acceptance():
    good = summarize([0] * 5 + [5] * 10 + [20] * 10, [0] * 5 + [5] * 10 + [21] * 10)
    assert acceptance(good) == {"K1": True, "K2": True, "K3": True}
    bad_empty = summarize([0, 0, 3], [1, 0, 3])
    assert acceptance(bad_empty)["K3"] is False
    assert acceptance(bad_empty)["K2"] is None  # 11–30 aralığında örnek yok


def test_empty():
    assert summarize([], []) == {"n": 0}
