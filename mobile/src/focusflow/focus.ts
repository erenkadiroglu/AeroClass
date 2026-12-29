/** Eren'in kamera modelinden gelen tek ölçüm: `v` 0–100 odak puanı, `t` geldiği an */
export interface FocusSample {
  t: number;
  v: number;
}

/** Eren'in ekranındaki "Durum dağılımı". Değerler 0–1 ya da 0–100 olabilir; toplam üzerinden orana çevrilir. */
export interface StateShares {
  odaklanmis: number;
  dikkatiDaginik: number;
  uykulu: number;
}

/** Odak puanı = odaklanmış kişilerin oranı (0–100). Yüz okunamadıysa (toplam 0) tanımsız. */
export function focusScore({ odaklanmis, dikkatiDaginik, uykulu }: StateShares): number | undefined {
  const sum = odaklanmis + dikkatiDaginik + uykulu;
  return Number.isFinite(sum) && sum > 0 ? (odaklanmis / sum) * 100 : undefined;
}

const MIN = 60_000;
/** Odak ölçümleri bu kadar saklanır; bir dersin bütünü sığar */
const KEEP_MS = 3 * 60 * MIN;
/** Karar vermek için en az bu kadar ölçüm gerekir */
const MIN_SAMPLES = 5;

/** Yeni ölçümü ekler, 3 saatten eskileri atar. */
export function addSample(l: FocusSample[], v: number): FocusSample[] {
  const t = Date.now();
  return [...l.filter((p) => p.t >= t - KEEP_MS), { t, v }];
}

/** Dersin odak gidişi */
export interface FocusTrend {
  /** Ders başında ve şimdi (0–100) */
  start: number;
  now: number;
  /** Dakikada kaç puan düşüyor */
  drop: number;
  /** Kaç ders dakikası ölçüldü */
  minutes: number;
}

/** Az ölçüm varken yaslanılan düşüş: 10 dakikada 4,7 puan (Sharpe 2025). Ölçüm arttıkça etkisi kaybolur. */
export const USUAL_DROP = 0.47;
/** `focusflow/kod/43_ara_zamani.mjs` ile seçildi */
export const TREND = { prior: 200, fade: 40 };

/** `from` anından beri ölçülen odağa çekilen regresyon doğrusu. Tek kare yanıltıcıdır; karar bu doğrudan verilir. */
export function focusTrend(l: FocusSample[], from: number, speed: number): FocusTrend | undefined {
  const v = l.filter((p) => p.t >= from);
  if (v.length < MIN_SAMPLES) return undefined;
  const end = v.at(-1)!.t;
  const minutes = ((end - v[0]!.t) * speed) / MIN;
  let n = 0;
  let mx = 0;
  let mv = 0;
  const rows = v.map((p) => {
    const x = ((p.t - end) * speed) / MIN;
    const w = (minutes / v.length) * Math.exp(x / TREND.fade);
    n += w;
    mx += w * x;
    mv += w * p.v;
    return { x, w, v: p.v };
  });
  if (n <= 0) return undefined;
  mx /= n;
  mv /= n;
  let cov = 0;
  let varx = 0;
  for (const r of rows) {
    cov += r.w * (r.x - mx) * (r.v - mv);
    varx += r.w * (r.x - mx) ** 2;
  }
  const drop = Math.min(2, Math.max(0, (USUAL_DROP * TREND.prior - cov) / (varx + TREND.prior)));
  const at = (x: number) => Math.min(100, Math.max(0, mv - drop * (x - mx)));
  return { start: at(-minutes), now: at(0), drop, minutes };
}
