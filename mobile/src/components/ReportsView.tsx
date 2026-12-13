import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, View } from 'react-native';

import {
  dayReportText,
  dayTimeline,
  GRADE_A_MIN,
  gradeSeverity,
  heatStep,
  hm,
  lessonReportText,
  longDate,
  recorderText,
  reportHtml,
  reportNumber as num,
  scoreChange,
  shortDay,
  type DayReport,
  type LessonReport,
  type ViolationKind,
  type WeekReport,
} from '@/domain/reports';
import { useNow } from '@/hooks/useNow';
import { useLive } from '@/store/live';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space, type Palette } from '@/theme/tokens';

import { Icon } from './Icon';
import { Card, Eyebrow, InkButton, SectionLabel, Stat } from './kit';
import { Txt } from './Txt';

async function share(title: string, message: string) {
  try {
    await Share.share(Platform.OS === 'ios' ? { message } : { title, message });
  } catch {
    // Kullanıcı vazgeçti ya da paylaşım desteklenmiyor
  }
}

/** Raporu PDF olarak üretip paylaşım menüsünü açar (WhatsApp, e-posta, Drive…). PDF üretilemezse düz metin paylaşılır. */
async function sharePdf(title: string, text: string) {
  if (Platform.OS === 'web') return share(title, text);
  try {
    const { uri } = await Print.printToFileAsync({ html: reportHtml(text, new Date()) });
    if (!(await Sharing.isAvailableAsync())) return share(title, text);
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: title });
  } catch {
    await share(title, text);
  }
}

/** PDF (birincil) ve düz metin paylaşma düğmeleri */
function ShareButtons({ title, text, pdfLabel, secondary }: { title: string; text: () => string; pdfLabel: string; secondary?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: space.sm }}>
      <InkButton grow label={pdfLabel} icon="file-pdf-box" variant={secondary ? 'secondary' : 'primary'} onPress={() => sharePdf(title, text())} />
      <InkButton label="Metin" icon="share-variant" variant="secondary" onPress={() => share(title, text())} />
    </View>
  );
}

const KIND_LABEL: Record<ViolationKind, string> = { co2: 'CO₂ aşımı', noise: 'Gürültü', other: 'Diğer aşım' };
const kindColor = (c: Palette, k: ViolationKind) => (k === 'co2' ? c.status.serious : k === 'noise' ? c.status.critical : c.status.warning);

/** Harf notu: Saira rakamıyla, notun renginde */
function Grade({ letter, size }: { letter?: string; size: number }) {
  const c = useTheme();
  const sev = gradeSeverity(letter);
  return (
    <Txt variant="display" color={sev ? c.status[sev] : c.textFaint} style={{ fontSize: size, lineHeight: size * 0.98 }}>
      {letter ?? '—'}
    </Txt>
  );
}

/** Küçük, yumuşak zeminli not kutusu (ders satırları) */
function GradeTile({ letter }: { letter?: string }) {
  const c = useTheme();
  const sev = gradeSeverity(letter);
  return (
    <View style={[styles.tile, { backgroundColor: sev ? c.statusSoft[sev] : c.muted }]}>
      <Txt variant="value" color={sev ? c.statusInk[sev] : c.textFaint} style={{ fontSize: 24, lineHeight: 26 }}>
        {letter ?? '—'}
      </Txt>
    </View>
  );
}

function Dots({ items, color }: { items: string[]; color?: string }) {
  const c = useTheme();
  return (
    <View style={{ gap: space.sm }}>
      {items.map((h, i) => (
        <View key={i} style={styles.line}>
          <View style={[styles.dot, { backgroundColor: color ?? c.ink }]} />
          <Txt variant="small" style={{ flex: 1 }}>
            {h}
          </Txt>
        </View>
      ))}
    </View>
  );
}

function DayCard({ day, week, room }: { day: DayReport; week?: WeekReport; room: string }) {
  const c = useTheme();
  const delta = scoreChange(week, day.date, day.score);
  const co2 = day.metrics?.co2?.in_range_pct;
  return (
    <Card gap={space.lg}>
      <View style={styles.gradeRow}>
        <Grade letter={day.grade?.letter} size={92} />
        <View style={{ flex: 1, gap: 2, paddingBottom: 8 }}>
          <Eyebrow>Günlük karne</Eyebrow>
          <Txt variant="title" style={{ fontSize: 26, lineHeight: 30 }}>
            {day.grade?.label ?? 'Veri yok'}
          </Txt>
          <Txt variant="small" tone="dim" tabular>
            {day.score !== undefined ? (
              <>
                Skor <Txt variant="smallStrong">{num(day.score)}</Txt>/100
              </>
            ) : (
              'Skor hesaplanamadı'
            )}
            {delta !== undefined ? (
              <>
                {' · dünden '}
                <Txt variant="smallStrong" color={delta > 0 ? c.status.good : delta < 0 ? c.status.serious : c.textDim}>
                  {delta > 0 ? '+' : delta < 0 ? '−' : '±'}
                  {Math.abs(delta)}
                </Txt>
              </>
            ) : null}
          </Txt>
        </View>
      </View>

      <View style={[styles.stats, { borderTopColor: c.line }]}>
        <Stat value={num(day.lessons?.length ?? 0)} label="ders" />
        <Stat value={co2 !== undefined ? `%${num(co2)}` : '—'} label="CO₂ uygun süre" />
        <Stat value={day.occupancy ? num(day.occupancy.max) : '—'} label="en kalabalık" />
        <Stat value={day.energy ? num(day.energy.kwh, 1) : '—'} label="kWh israf" />
      </View>

      {day.highlights?.length ? <Dots items={day.highlights} /> : null}

      <ShareButtons title="AeroClass günlük karne" pdfLabel="Karneyi PDF paylaş" text={() => dayReportText(day, room)} />
    </Card>
  );
}

function Timeline({ day, lessons }: { day: DayReport; lessons: Parameters<typeof dayTimeline>[1] }) {
  const c = useTheme();
  const tl = dayTimeline(day, lessons);
  if (!tl) return null;
  const kinds = (['co2', 'noise', 'other'] as const).filter((k) => tl.marks.some((m) => m.kind === k));
  const span = tl.endHour - tl.startHour;
  return (
    <>
      <SectionLabel title="Günün akışı" right={`${tl.lessons.length} ders · ${tl.marks.length} aşım`} />
      <Card gap={space.md}>
        <View style={styles.legend}>
          <View style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: c.ink }]} />
            <Txt variant="small" tone="dim">
              Ders · not
            </Txt>
          </View>
          {kinds.map((k) => (
            <View key={k} style={styles.legendItem}>
              <View style={[styles.swatch, { backgroundColor: kindColor(c, k) }]} />
              <Txt variant="small" tone="dim">
                {KIND_LABEL[k]}
              </Txt>
            </View>
          ))}
        </View>
        <View>
          <View style={[styles.lane, { backgroundColor: c.muted }]}>
            {tl.lessons.map((l) => (
              <View
                key={l.start}
                accessibilityLabel={`${hm(l.start)}–${hm(l.end)} ders, not ${l.letter ?? 'yok'}`}
                style={[styles.block, { left: `${l.left}%`, width: `${l.width}%`, backgroundColor: c.ink, opacity: l.ongoing ? 0.7 : 1 }]}
              >
                {l.width >= 6 ? (
                  <Txt variant="value" color={c.onInk} style={{ fontSize: 17, lineHeight: 19 }}>
                    {l.letter ?? '—'}
                  </Txt>
                ) : null}
              </View>
            ))}
          </View>
          <View style={[styles.markLane, { height: kinds.length * 9 }]}>
            {tl.marks.map((m, i) => (
              <View
                key={i}
                accessibilityLabel={`${hm(m.start)}–${hm(m.end)} ${m.label}`}
                style={[styles.mark, { top: kinds.indexOf(m.kind) * 9, left: `${m.left}%`, width: `${m.width}%`, backgroundColor: kindColor(c, m.kind) }]}
              />
            ))}
          </View>
          <View style={styles.hours}>
            {tl.hours.map((h, i) =>
              (h - tl.startHour) % 2 === 0 ? (
                <Txt key={h} variant="micro" tone="faint" tabular style={[styles.hour, { left: `${(i / span) * 100}%` }, i === tl.hours.length - 1 && { transform: [{ translateX: -28 }] }]}>
                  {String(h).padStart(2, '0')}:00
                </Txt>
              ) : null,
            )}
          </View>
        </View>
      </Card>
    </>
  );
}

function LessonRow({ l, room, date, last }: { l: LessonReport; room: string; date: string; last: boolean }) {
  const c = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={[!last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line }]}>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.lessonHead}>
        <GradeTile letter={l.grade?.letter} />
        <View style={{ flex: 1 }}>
          <Txt variant="bodyStrong" tabular>
            {hm(l.start)}–{hm(l.end)}
            {l.ongoing ? <Txt variant="small" tone="accent"> · sürüyor</Txt> : null}
          </Txt>
          <Txt variant="small" tone="dim" tabular>
            {num(l.duration_min)} dk{l.occupancy ? ` · en çok ${num(l.occupancy.max)} kişi` : ''}
            {l.violations.length ? ` · ${l.violations.length} aşım` : ''}
          </Txt>
        </View>
        {l.score !== undefined ? (
          <Txt variant="value" tabular style={{ fontSize: 24 }}>
            {num(l.score)}
          </Txt>
        ) : null}
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={20} color={c.textFaint} />
      </Pressable>
      {open ? (
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          {l.highlights.length ? <Dots items={l.highlights} /> : null}
          {l.violations.length ? (
            <View style={{ gap: space.sm }}>
              {l.violations.map((v, i) => (
                <ViolationRow key={i} v={v} />
              ))}
            </View>
          ) : null}
          <ShareButtons title="AeroClass ders raporu" pdfLabel="Ders raporu PDF" secondary text={() => lessonReportText(l, room, date)} />
        </View>
      ) : null}
    </View>
  );
}

function ViolationRow({ v }: { v: NonNullable<DayReport['violations']>[number] }) {
  const c = useTheme();
  const kind = v.metric === 'co2' ? 'co2' : v.metric === 'noise' ? 'noise' : 'other';
  return (
    <View style={styles.vRow}>
      <View style={[styles.vBar, { backgroundColor: kindColor(c, kind) }]} />
      <View style={{ flex: 1 }}>
        <Txt variant="smallStrong">{v.label}</Txt>
        <Txt variant="small" tone="dim" tabular>
          {num(v.minutes)} dk · en kötü {num(v.peak)} {v.unit}
        </Txt>
      </View>
      <Txt variant="small" tone="dim" tabular>
        {hm(v.start)}–{hm(v.end)}
      </Txt>
    </View>
  );
}

function WeekBars({ week, today }: { week: WeekReport; today?: string }) {
  const c = useTheme();
  const H = 118;
  const scored = week.days.filter((d) => d.minutes > 0 && d.score !== undefined);
  const avg = scored.length ? scored.reduce((a, d) => a + d.score!, 0) / scored.length : undefined;
  return (
    <>
      <SectionLabel title="Son 7 gün" right={avg !== undefined ? `ortalama skor ${num(avg)}` : undefined} />
      <Card>
        <View style={{ height: H + 22 }}>
          <View style={[styles.aLine, { bottom: (GRADE_A_MIN / 100) * H, borderColor: c.textFaint }]} />
          <View style={styles.bars}>
            {week.days.map((d) => {
              const has = d.minutes > 0 && d.score !== undefined;
              const isToday = d.date === today;
              return (
                <View key={d.date} style={styles.barCol} accessibilityLabel={`${shortDay(d.date)}: ${has ? `skor ${num(d.score!)}` : 'kayıt yok'}`}>
                  <Txt variant="smallStrong" tabular color={has ? c.text : c.textFaint} style={{ fontSize: 12 }}>
                    {has ? num(d.score!) : '—'}
                  </Txt>
                  <View
                    style={[
                      styles.bar,
                      has
                        ? { height: Math.max(6, (d.score! / 100) * H), backgroundColor: isToday ? c.ink : c.barMuted }
                        : { height: 6, backgroundColor: c.muted },
                    ]}
                  />
                </View>
              );
            })}
          </View>
        </View>
        <View style={styles.barLabels}>
          {week.days.map((d) => (
            <Txt key={d.date} variant="micro" color={d.date === today ? c.text : c.textFaint} style={[styles.barLabel, d.date === today && { fontFamily: 'Archivo_600SemiBold' }]}>
              {shortDay(d.date).split(' ')[0]}
            </Txt>
          ))}
        </View>
        <View style={styles.aLegend}>
          <View style={[styles.aDash, { borderColor: c.textFaint }]} />
          <Txt variant="micro" tone="faint" tabular>
            A notu sınırı ({GRADE_A_MIN})
          </Txt>
        </View>
      </Card>
    </>
  );
}

function Heatmap({ schedule }: { schedule: NonNullable<WeekReport['schedule']> }) {
  const c = useTheme();
  const max = Math.max(1, ...schedule.grid.flat().filter((v): v is number => v !== null));
  const b = schedule.busiest;
  return (
    <>
      <SectionLabel title="Doluluk" right={b ? `en yoğun ${b.weekday} ${b.hour}:00` : 'saatlik ortalama kişi'} />
      <Card gap={space.sm}>
        <View style={styles.gridRow}>
          <View style={{ width: 30 }} />
          {schedule.hours.map((h, j) => (
            <Txt key={h} variant="micro" tone="faint" style={styles.gridHead} tabular>
              {j % 2 ? '' : h}
            </Txt>
          ))}
        </View>
        {schedule.grid.map((row, i) => (
          <View key={i} style={styles.gridRow}>
            <Txt variant="micro" tone="dim" style={{ width: 30 }}>
              {schedule.weekdays[i]}
            </Txt>
            {row.map((v, j) => {
              const step = heatStep(v, max);
              return (
                <View
                  key={j}
                  accessibilityLabel={`${schedule.weekdays[i]} ${schedule.hours[j]}:00 ${v === null ? 'kayıt yok' : `${num(v ?? 0, 1)} kişi`}`}
                  style={[
                    styles.cell,
                    step === undefined
                      ? { borderWidth: StyleSheet.hairlineWidth, borderColor: c.line, borderStyle: 'dashed' }
                      : { backgroundColor: c.heat[step] },
                  ]}
                />
              );
            })}
          </View>
        ))}
        <View style={styles.heatLegend}>
          <Txt variant="micro" tone="faint">
            Boş
          </Txt>
          {c.heat.map((h) => (
            <View key={h} style={[styles.heatSwatch, { backgroundColor: h }]} />
          ))}
          <Txt variant="micro" tone="faint" tabular>
            {num(max)}+ kişi
          </Txt>
          {b ? (
            <Txt variant="micro" tone="dim" style={{ marginLeft: 'auto' }} tabular>
              ort. {num(b.avg, 1)} kişi
            </Txt>
          ) : null}
        </View>
      </Card>
    </>
  );
}

/** Kayıt servisinin (sınıf bilgisayarı, SQLite) raporları: günlük karne, günün akışı, dersler, hafta, doluluk, ihlaller. */
export function ReportsView() {
  const c = useTheme();
  const now = useNow(30_000);
  const reports = useLive((s) => s.reports);
  const roomName = useSettings((s) => s.roomName);
  const { day, lessons, week, recorder, sample } = reports;
  const status = recorderText(recorder, now);
  const lessonList = lessons?.lessons ?? [];

  return (
    <View>
      {sample ? (
        <View style={[styles.notice, { backgroundColor: c.statusSoft.warning }]}>
          <Icon name="flask-outline" size={16} color={c.statusInk.warning} />
          <Txt variant="small" color={c.statusInk.warning} style={{ flex: 1 }}>
            Örnek rapor (simülasyon). Gerçek raporlar sınıf bilgisayarındaki kayıt servisinden gelir.
          </Txt>
        </View>
      ) : (
        <View style={styles.statusRow}>
          <View style={[styles.statusDot, { backgroundColor: status.ok ? c.status.good : c.status.warning }]} />
          <Txt variant="small" tone="dim" style={{ flex: 1 }}>
            {status.text}
          </Txt>
        </View>
      )}

      {day ? (
        <View style={styles.dateRow}>
          <Txt variant="heading">{longDate(day.date)}</Txt>
          <Txt variant="small" tone="faint" tabular>
            {num(day.minutes)} dk kayıt
          </Txt>
        </View>
      ) : null}

      {day && day.minutes > 0 ? (
        <DayCard day={day} week={week} room={roomName} />
      ) : (
        <Card style={{ marginTop: space.lg }}>
          <Eyebrow>Günlük karne</Eyebrow>
          <Txt variant="small" tone="dim">
            {day ? 'Bugün henüz kayıt yok.' : 'Rapor gelmedi. Kayıt servisi çalışınca 5 dakikada bir güncellenir.'}
          </Txt>
        </Card>
      )}

      {day ? <Timeline day={day} lessons={lessons} /> : null}

      {lessonList.length ? (
        <>
          <SectionLabel title="Dersler" right="dokunun: ayrıntı ve paylaşma" />
          <Card gap={0} style={{ paddingVertical: space.xs }}>
            {[...lessonList].reverse().map((l, i) => (
              <LessonRow key={l.start} l={l} room={roomName} date={lessons!.date} last={i === lessonList.length - 1} />
            ))}
          </Card>
        </>
      ) : null}

      {week?.days.length ? <WeekBars week={week} today={day?.date} /> : null}

      {week?.schedule && week.schedule.grid.length ? <Heatmap schedule={week.schedule} /> : null}

      {day?.violations?.length ? (
        <>
          <SectionLabel title="Sınır aşımları" right="en az 2 dk süren aşımlar" />
          <Card gap={space.md}>
            {day.violations.map((v, i) => (
              <ViolationRow key={i} v={v} />
            ))}
          </Card>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.lg, marginTop: space.lg },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.lg },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  dateRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: space.lg, marginBottom: space.md, gap: space.md },
  gradeRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.lg },
  stats: { flexDirection: 'row', gap: space.sm, paddingTop: space.lg, borderTopWidth: StyleSheet.hairlineWidth },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm + 2 },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 7 },
  tile: { width: 42, height: 42, borderRadius: radius.md + 2, alignItems: 'center', justifyContent: 'center' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, rowGap: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  lane: { height: 36, borderRadius: radius.md, overflow: 'hidden' },
  block: { position: 'absolute', top: 3, bottom: 3, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  markLane: { marginTop: 6 },
  mark: { position: 'absolute', height: 6, borderRadius: 3 },
  hours: { height: 16, marginTop: 6 },
  hour: { position: 'absolute', top: 0 },
  lessonHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 64, paddingVertical: space.sm },
  vRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  vBar: { width: 4, alignSelf: 'stretch', borderRadius: 2, minHeight: 32 },
  aLine: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderStyle: 'dashed', opacity: 0.6 },
  aLegend: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  aDash: { width: 16, borderTopWidth: 1, borderStyle: 'dashed' },
  bars: { position: 'absolute', left: 0, right: 0, bottom: 0, top: 0, flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  bar: { width: '100%', maxWidth: 34, borderRadius: 8 },
  barLabels: { flexDirection: 'row', gap: space.sm, marginTop: space.sm },
  barLabel: { flex: 1, textAlign: 'center' },
  gridRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  gridHead: { flex: 1, textAlign: 'center' },
  cell: { flex: 1, aspectRatio: 1, borderRadius: 4 },
  heatLegend: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: space.sm },
  heatSwatch: { width: 14, height: 10, borderRadius: 2 },
});
