import { useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, View } from 'react-native';

import {
  dateText,
  dayReportText,
  gradeSeverity,
  heatLevel,
  lessonReportText,
  lessonSummary,
  recorderText,
  reportNumber as num,
  shortDay,
  violationLine,
  type LessonReport,
} from '@/domain/reports';
import { useNow } from '@/hooks/useNow';
import { useLive } from '@/store/live';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { Icon } from './Icon';
import { Section } from './Section';
import { Txt } from './Txt';

async function share(title: string, message: string) {
  try {
    await Share.share(Platform.OS === 'ios' ? { message } : { title, message });
  } catch {
    // Kullanıcı vazgeçti ya da paylaşım desteklenmiyor
  }
}

function ShareButton({ label, onPress }: { label: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.btn, { borderColor: c.line, opacity: pressed ? 0.7 : 1 }]}
    >
      <Icon name="share-variant" size={16} color={c.accent} />
      <Txt variant="smallStrong" tone="accent">
        {label}
      </Txt>
    </Pressable>
  );
}

function GradeBadge({ letter, size = 44 }: { letter?: string; size?: number }) {
  const c = useTheme();
  const sev = gradeSeverity(letter);
  return (
    <View
      style={[
        styles.grade,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: sev ? c.statusSoft[sev] : c.raised },
      ]}
    >
      <Txt variant={size > 40 ? 'title' : 'bodyStrong'} color={sev ? c.status[sev] : c.textFaint}>
        {letter ?? '—'}
      </Txt>
    </View>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  const c = useTheme();
  return <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>{children}</View>;
}

function Bullets({ items }: { items: string[] }) {
  const c = useTheme();
  return (
    <View style={{ gap: 4 }}>
      {items.map((h, i) => (
        <View key={i} style={styles.line}>
          <View style={[styles.dot, { backgroundColor: c.accent }]} />
          <Txt variant="small" style={{ flex: 1 }}>
            {h}
          </Txt>
        </View>
      ))}
    </View>
  );
}

function LessonRow({ l, room, date }: { l: LessonReport; room: string; date: string }) {
  const c = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={[styles.lesson, { borderColor: c.line }]}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={styles.lessonHead}
      >
        <GradeBadge letter={l.grade?.letter} size={34} />
        <View style={{ flex: 1 }}>
          <Txt variant="bodyStrong" tabular>
            {lessonSummary(l)}
          </Txt>
          <Txt variant="small" tone="dim">
            {l.ongoing ? 'Sürüyor · ' : ''}
            {l.grade?.label ?? 'Veri yok'}
            {l.score !== undefined ? ` · skor ${num(l.score)}` : ''}
            {l.violations.length ? ` · ${l.violations.length} ihlal` : ''}
          </Txt>
        </View>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={20} color={c.textFaint} />
      </Pressable>
      {open ? (
        <View style={{ gap: space.sm, paddingTop: space.sm }}>
          <Bullets items={l.highlights} />
          {l.violations.length ? (
            <View style={{ gap: 4 }}>
              {l.violations.map((v, i) => (
                <View key={i} style={styles.line}>
                  <View style={[styles.dot, { backgroundColor: c.status[v.severity] }]} />
                  <Txt variant="small" style={{ flex: 1 }} tabular>
                    {violationLine(v)}
                  </Txt>
                </View>
              ))}
            </View>
          ) : null}
          <ShareButton label="Ders raporunu paylaş" onPress={() => share('AeroClass ders raporu', lessonReportText(l, room, date))} />
        </View>
      ) : null}
    </View>
  );
}

/** Kayıt servisinin (sınıf bilgisayarı, SQLite) raporları: günlük karne, dersler, ihlaller, hafta, doluluk. */
export function ReportsView() {
  const c = useTheme();
  const now = useNow(30_000);
  const reports = useLive((s) => s.reports);
  const roomName = useSettings((s) => s.roomName);
  const { day, lessons, week, recorder, sample } = reports;
  const status = recorderText(recorder, now);
  const grid = week?.schedule;
  const gridMax = Math.max(1, ...(grid?.grid.flat().filter((v): v is number => v !== null) ?? []));

  return (
    <View>
      <View style={[styles.status, { backgroundColor: status.ok ? c.raised : c.statusSoft.warning, borderColor: c.line }]}>
        <Icon name="database" size={18} color={status.ok ? c.accent : c.status.warning} />
        <Txt variant="small" style={{ flex: 1 }}>
          {sample ? 'Örnek rapor (simülasyon). Gerçek raporlar sınıf bilgisayarındaki kayıt servisinden gelir.' : status.text}
        </Txt>
      </View>

      <Section title="Günlük karne" hint={day ? `${dateText(day.date)} · ${num(day.minutes)} dk kayıt` : undefined}>
        {day && day.minutes > 0 ? (
          <Card>
            <View style={styles.head}>
              <GradeBadge letter={day.grade?.letter} size={56} />
              <View style={{ flex: 1 }}>
                <Txt variant="heading">{day.grade?.label ?? 'Veri yok'}</Txt>
                <Txt variant="small" tone="dim" tabular>
                  {day.score !== undefined ? `Ortam skoru ${num(day.score)}/100` : 'Skor hesaplanamadı'}
                  {day.lessons?.length ? ` · ${day.lessons.length} ders` : ''}
                  {day.energy?.kwh ? ` · israf ≈ ${num(day.energy.kwh, 1)} kWh` : ''}
                </Txt>
              </View>
            </View>
            <Bullets items={day.highlights ?? []} />
            <ShareButton label="Karneyi paylaş" onPress={() => share('AeroClass günlük karne', dayReportText(day, roomName))} />
          </Card>
        ) : (
          <Txt variant="small" tone="dim">
            {day ? 'Bugün henüz kayıt yok.' : 'Rapor gelmedi. Kayıt servisi çalışınca 5 dakikada bir güncellenir.'}
          </Txt>
        )}
      </Section>

      {lessons?.lessons.length ? (
        <Section title="Dersler" hint="Ders başı/sonu kişi sayısından (kamera yoksa ses etkinliğinden) bulunur">
          <View style={{ gap: space.sm }}>
            {[...lessons.lessons].reverse().map((l) => (
              <LessonRow key={l.start} l={l} room={roomName} date={lessons.date} />
            ))}
          </View>
        </Section>
      ) : null}

      {day?.violations?.length ? (
        <Section title="Eşik ihlali günlüğü" hint="En az 2 dakika süren aşımlar">
          <Card>
            {day.violations.map((v, i) => (
              <View key={i} style={styles.line}>
                <View style={[styles.dot, { backgroundColor: c.status[v.severity] }]} />
                <Txt variant="small" style={{ flex: 1 }} tabular>
                  {violationLine(v)}
                </Txt>
              </View>
            ))}
          </Card>
        </Section>
      ) : null}

      {week?.days.length ? (
        <Section title="Son 7 gün">
          <Card>
            {week.days.map((d) => {
              const sev = gradeSeverity(d.grade?.letter);
              return (
                <View key={d.date} style={styles.barRow}>
                  <Txt variant="small" style={{ width: 72 }} tabular>
                    {shortDay(d.date)}
                  </Txt>
                  <View style={[styles.track, { backgroundColor: c.raised }]}>
                    {d.score !== undefined ? (
                      <View style={{ width: `${Math.max(3, d.score)}%`, height: '100%', borderRadius: 4, backgroundColor: sev ? c.status[sev] : c.accent }} />
                    ) : null}
                  </View>
                  <Txt variant="smallStrong" style={{ width: 84, textAlign: 'right' }} color={sev ? c.status[sev] : c.textFaint} tabular>
                    {d.minutes ? `${d.grade?.letter ?? '—'} · ${num(d.lessons ?? 0)} ders` : 'kayıt yok'}
                  </Txt>
                </View>
              );
            })}
          </Card>
        </Section>
      ) : null}

      {grid && grid.grid.length ? (
        <Section
          title="Doluluk çizelgesi"
          hint={grid.busiest ? `En yoğun: ${grid.busiest.weekday} ${grid.busiest.hour}:00 (ort. ${num(grid.busiest.avg, 1)} kişi)` : 'Saatlik ortalama kişi sayısı'}
        >
          <Card>
            <View style={styles.gridRow}>
              <View style={{ width: 32 }} />
              {grid.hours.map((h) => (
                <Txt key={h} variant="micro" tone="faint" style={styles.gridHead}>
                  {h % 2 ? '' : h}
                </Txt>
              ))}
            </View>
            {grid.grid.map((row, i) => (
              <View key={i} style={styles.gridRow}>
                <Txt variant="micro" tone="dim" style={{ width: 32 }}>
                  {grid.weekdays[i]}
                </Txt>
                {row.map((v, j) => {
                  const lv = heatLevel(v, gridMax);
                  return (
                    <View
                      key={j}
                      accessibilityLabel={`${grid.weekdays[i]} ${grid.hours[j]}:00 ${v === null ? 'kayıt yok' : `${num(v ?? 0, 1)} kişi`}`}
                      style={[
                        styles.cell,
                        lv === undefined
                          ? { backgroundColor: 'transparent', borderColor: c.line, borderWidth: StyleSheet.hairlineWidth }
                          : { backgroundColor: c.accent, opacity: 0.12 + 0.88 * lv },
                      ]}
                    />
                  );
                })}
              </View>
            ))}
          </Card>
        </Section>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: space.md,
  },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  grade: { alignItems: 'center', justifyContent: 'center' },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 6 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingHorizontal: space.md,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: space.xs,
  },
  lesson: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: space.sm },
  lessonHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  gridRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  gridHead: { flex: 1, textAlign: 'center' },
  cell: { flex: 1, aspectRatio: 1, borderRadius: 3 },
});
