import sys
from pathlib import Path

# `vision/` klasörünü içe aktarma yoluna ekle (aeroclass_vision paketi ve tools/)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
