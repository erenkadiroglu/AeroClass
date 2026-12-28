import { StyleSheet, View } from 'react-native';

import {
  analysisHeadline,
  EXPRESSION_KEYS,
  EXPRESSION_LABEL,
  STATE_COLOR,
  STATE_KEYS,
  STATE_LABEL,
  type AnalysisView,
} from '@/domain/classAnalysis';
import { useTheme } from '@/theme/ThemeProvider';
import { dark, radius, space } from '@/theme/tokens';
import { ago, num } from '@/utils/format';

import { Txt } from './Txt';

const pct = (v: number) => `%${Math.round(100 * v)}`;

interface Colors {
  text: string;
  dim: string;
  track: string;
  bar: string;
}

function Bar({ label, value, color, k, narrow }: { label: string; value?: number; color: string; k: Colors; narrow?: boolean }) {
  return (
    <View style={styles.bar} accessible accessibilityLabel={`${label}: ${value === undefined ? 'ölçüm yok' : pct(value)}`}>
      <Txt variant="small" color={k.text} style={narrow ? styles.barLabelNarrow : styles.barLabel} numberOfLines={1}>
        {label}
      </Txt>
      <View style={[styles.track, { backgroundColor: k.track }]}>
        <View style={[styles.fill, { backgroundColor: color, width: `${Math.round(100 * (value ?? 0))}%` }]} />
      </View>
      <Txt variant="smallStrong" color={k.text} tabular style={styles.barValue}>
        {value === undefined ? '–' : pct(value)}
      </Txt>
    </View>
  );
}

function Heading({ title, hint, k }: { title: string; hint: string; k: Colors }) {
  return (
    <View style={styles.heading}>
      <Txt variant="smallStrong" color={k.text}>
        {title}
      </Txt>
      <Txt variant="micro" color={k.dim} numberOfLines={1} style={{ flexShrink: 1, textAlign: 'right' }}>
        {hint}
      </Txt>
    </View>
  );
}

/**
 * Kamera analizinin sayıları tek blokta: sınıfın durumu, kişi / yüzü okunan / yorgunluk, durum dağılımı ve altı ifade.
 * Kamera analizi ekranında görüntünün altında, tam ekranda görüntünün yanında aynı blok kullanılır; böylece görüntü,
 * istatistikler ve ifadeler aynı anda görünür.
 */
export function AnalysisSummary({ view, now, onDark, side }: { view: AnalysisView; now: number; onDark?: boolean; side?: boolean }) {
  const c = useTheme();
  const k: Colors = onDark
    ? { text: c.nightText, dim: c.nightDim, track: c.nightRaised, bar: dark.series[0] }
    : { text: c.text, dim: c.textDim, track: c.muted, bar: c.accent };
  const a = view.analysis;
  const h = a ? analysisHeadline(a) : undefined;

  return (
    <View style={{ gap: space.md }}>
      {/* Sınıfın durumu: koyu kart (tam ekranda zaten koyu zeminde) */}
      <View
        style={[styles.hero, { backgroundColor: c.night }, onDark && styles.heroBare]}
        accessible
        accessibilityLabel={h ? `${h.eyebrow}: ${h.title}. ${h.note}` : view.reason}
      >
        <View style={styles.row}>
          <Txt variant="micro" color={c.nightDim} style={{ letterSpacing: 0.8 }}>
            {(h?.eyebrow ?? 'Sınıfın durumu').toLocaleUpperCase('tr-TR')}
          </Txt>
          {a ? (
            <Txt variant="micro" color={c.nightDim} style={{ marginLeft: 'auto' }}>
              {now - a.receivedAt <= 5_000 ? 'canlı' : ago(a.receivedAt, now)}
            </Txt>
          ) : null}
        </View>
        <View style={styles.row}>
          {h?.state ? <View style={[styles.dot, { backgroundColor: STATE_COLOR[h.state] }]} /> : null}
          <Txt variant="title" color={c.nightText} style={{ flexShrink: 1, fontSize: 26, lineHeight: 30 }} numberOfLines={1}>
            {h?.title ?? (view.state === 'waiting' ? 'Bekleniyor' : 'Veri yok')}
          </Txt>
        </View>
        <Txt variant="small" color={c.nightDim} numberOfLines={side ? 1 : 2}>
          {h?.note ?? view.reason}
        </Txt>
        <View style={[styles.stats, { borderTopColor: c.nightRaised }]}>
          {[
            { v: a ? num(a.people) : '–', l: 'kişi' },
            { v: a ? num(a.faces) : '–', l: 'yüzü okunan' },
            { v: a?.fatigue !== undefined ? pct(a.fatigue) : '–', l: 'yorgunluk' },
          ].map((s) => (
            <View key={s.l} style={{ flex: 1 }}>
              <Txt variant="title" color={c.nightText} tabular style={{ fontSize: 24, lineHeight: 28 }}>
                {s.v}
              </Txt>
              <Txt variant="micro" color={c.nightDim}>
                {s.l}
              </Txt>
            </View>
          ))}
        </View>
      </View>

      {/* Yan panel (yatay tam ekran): durumlar tek şeritte, ifadeler iki sütunda; kaydırmadan sığar */}
      {side ? (
        <>
          <View style={{ gap: space.xs + 2 }}>
            <Heading title="Durum dağılımı" hint="durumu ölçülen kişiler" k={k} />
            <View style={[styles.strip, { backgroundColor: k.track }]}>
              {a?.measured && a.states
                ? STATE_KEYS.map((s) => <View key={s} style={{ flex: a.states![s], backgroundColor: STATE_COLOR[s] }} />)
                : null}
            </View>
            <View style={styles.legend}>
              {STATE_KEYS.map((s) => (
                <View key={s} style={styles.row} accessible accessibilityLabel={`${STATE_LABEL[s]}: ${a?.measured && a.states ? pct(a.states[s]) : 'ölçüm yok'}`}>
                  <View style={[styles.dotSmall, { backgroundColor: STATE_COLOR[s] }]} />
                  <Txt variant="small" color={k.text}>
                    {STATE_LABEL[s]}{' '}
                    <Txt variant="smallStrong" color={k.text} tabular>
                      {a?.measured && a.states ? pct(a.states[s]) : '–'}
                    </Txt>
                  </Txt>
                </View>
              ))}
            </View>
          </View>
          <View style={{ gap: space.xs + 2 }}>
            <Heading title="Yüz ifadeleri" hint="yüzü okunanların ortalaması" k={k} />
            <View style={styles.columns}>
              {[EXPRESSION_KEYS.slice(0, 3), EXPRESSION_KEYS.slice(3)].map((col, i) => (
                <View key={i} style={{ flex: 1, gap: space.xs + 2 }}>
                  {col.map((e) => (
                    <Bar key={e} label={EXPRESSION_LABEL[e]} value={a?.faces ? a.expressions?.[e] : undefined} color={k.bar} k={k} narrow />
                  ))}
                </View>
              ))}
            </View>
          </View>
        </>
      ) : (
        <View style={[styles.box, !onDark && { backgroundColor: c.surface, borderColor: c.line, borderWidth: StyleSheet.hairlineWidth }]}>
          <Heading title="Durum dağılımı" hint="durumu ölçülen kişiler" k={k} />
          {STATE_KEYS.map((s) => (
            <Bar key={s} label={STATE_LABEL[s]} value={a?.measured ? a.states?.[s] : undefined} color={STATE_COLOR[s]} k={k} />
          ))}
          <View style={[styles.divider, { backgroundColor: onDark ? c.nightRaised : c.line }]} />
          <Heading title="Yüz ifadeleri" hint="yüzü okunanların ortalaması" k={k} />
          {EXPRESSION_KEYS.map((e) => (
            <Bar key={e} label={EXPRESSION_LABEL[e]} value={a?.faces ? a.expressions?.[e] : undefined} color={k.bar} k={k} />
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: radius.lg, padding: space.lg, gap: space.xs + 2 },
  heroBare: { padding: 0, borderRadius: 0, backgroundColor: 'transparent' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 11, height: 11, borderRadius: 6 },
  stats: { flexDirection: 'row', gap: space.md, marginTop: space.xs, paddingTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth },
  box: { borderRadius: radius.lg, padding: space.md + 2, gap: space.xs + 2 },
  heading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.sm, marginBottom: 2 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: space.xs + 2 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 2 },
  barLabel: { width: 104 },
  barLabelNarrow: { width: 66 },
  strip: { flexDirection: 'row', height: 10, borderRadius: radius.pill, overflow: 'hidden' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md, rowGap: 2 },
  columns: { flexDirection: 'row', gap: space.lg },
  dotSmall: { width: 8, height: 8, borderRadius: 4 },
  track: { flex: 1, height: 7, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill },
  barValue: { width: 40, textAlign: 'right' },
});
