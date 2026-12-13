import { Fragment, useState } from 'react';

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
  reportNumber as num,
  scoreChange,
  shortDay,
  type DayReport,
  type LessonsReport,
  type ViolationKind,
  type WeekReport,
} from '@/domain/reports';
import { useNow } from '@/hooks/useNow';
import { useLive } from '@/store/live';

import { useSettings } from '~/store/settings';

import { Icon } from './Icon';
import { SectionLabel, Stat } from './kit';

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);

/** Raporu yeni pencerede düz sayfa olarak açar ve yazdırma penceresini getirir ("PDF olarak kaydet" de buradan). */
function printText(title: string, text: string) {
  const w = window.open('', '_blank', 'width=720,height=900');
  if (!w) return false;
  const [head, ...rest] = text.split('\n');
  w.document.write(
    `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>` +
      '<style>body{font:14px/1.55 system-ui,sans-serif;margin:32px;color:#111}h1{font-size:20px;margin:0 0 12px}' +
      'pre{white-space:pre-wrap;font:inherit;margin:0}</style></head>' +
      `<body><h1>${escapeHtml(head ?? title)}</h1><pre>${escapeHtml(rest.join('\n'))}</pre></body></html>`,
  );
  w.document.close();
  w.focus();
  w.print();
  return true;
}

function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Paylaşma: yazdır / PDF (birincil) · panoya kopyala · metin dosyası */
function ShareBar({ title, file, text, primary }: { title: string; file: string; text: () => string; primary?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rep-actions">
      <button type="button" className={`btn${primary ? ' primary' : ' small'}`} onClick={() => printText(title, text())}>
        <Icon name="printer" size={16} />
        Yazdır / PDF
      </button>
      <button
        type="button"
        className={`btn${primary ? '' : ' small'}`}
        onClick={() => {
          void navigator.clipboard?.writeText(text()).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          });
        }}
      >
        <Icon name={copied ? 'check-circle-outline' : 'content-copy'} size={16} />
        {copied ? 'Kopyalandı' : 'Kopyala'}
      </button>
      <button type="button" className={`btn${primary ? '' : ' small'}`} onClick={() => downloadText(file, text())}>
        <Icon name="download" size={16} />
        Metin (.txt)
      </button>
    </div>
  );
}

const KIND_LABEL: Record<ViolationKind, string> = { co2: 'CO₂ aşımı', noise: 'Gürültü', other: 'Diğer ihlal' };
const KIND_COLOR: Record<ViolationKind, string> = { co2: 'var(--serious)', noise: 'var(--critical)', other: 'var(--warning)' };
const violationKindOf = (metric: string): ViolationKind => (metric === 'co2' ? 'co2' : metric === 'noise' ? 'noise' : 'other');

function GradeTile({ letter }: { letter?: string }) {
  const sev = gradeSeverity(letter);
  return (
    <span
      className="grade-tile t-num"
      style={{ background: sev ? `var(--${sev}-soft)` : 'var(--muted)', color: sev ? `var(--${sev}-ink)` : 'var(--text-faint)' }}
      aria-label={`Not ${letter ?? 'yok'}`}
    >
      {letter ?? '—'}
    </span>
  );
}

function DayCard({ day, week, room }: { day: DayReport; week?: WeekReport; room: string }) {
  const sev = gradeSeverity(day.grade?.letter);
  const delta = scoreChange(week, day.date, day.score);
  const co2 = day.metrics?.co2?.in_range_pct;
  return (
    <section className="card rep-karne" aria-label="Günlük karne">
      <div className="rep-grade">
        <span className="t-num letter" style={{ color: sev ? `var(--${sev})` : 'var(--text-faint)' }}>
          {day.grade?.letter ?? '—'}
        </span>
        <div style={{ paddingBottom: 8 }}>
          <div className="eyebrow">Günlük karne</div>
          <div className="label">{day.grade?.label ?? 'Veri yok'}</div>
          <div className="dim tabular">
            {day.score !== undefined ? (
              <>
                Skor <b style={{ color: 'var(--text)' }}>{num(day.score)}</b>/100
              </>
            ) : (
              'Skor hesaplanamadı'
            )}
            {delta !== undefined ? (
              <>
                {' · dünden '}
                <b style={{ color: delta > 0 ? 'var(--good)' : delta < 0 ? 'var(--serious)' : 'var(--text-dim)' }}>
                  {delta > 0 ? '+' : delta < 0 ? '−' : '±'}
                  {Math.abs(delta)}
                </b>
              </>
            ) : null}
          </div>
        </div>
      </div>
      <div className="rep-stats">
        <Stat value={num(day.lessons?.length ?? 0)} label="ders" />
        <Stat value={co2 !== undefined ? `%${num(co2)}` : '—'} label="CO₂ uygun süre" />
        <Stat value={day.occupancy ? num(day.occupancy.max) : '—'} label="en kalabalık" />
        <Stat value={day.energy ? num(day.energy.kwh, 1) : '—'} label="kWh israf" />
      </div>
      {day.highlights?.length ? (
        <ul className="rep-list">
          {day.highlights.map((h, i) => (
            <li key={i}>{h}</li>
          ))}
        </ul>
      ) : null}
      <ShareBar primary title="AeroClass günlük karne" file={`aeroclass-karne-${day.date}.txt`} text={() => dayReportText(day, room)} />
    </section>
  );
}

function WeekCard({ week, today }: { week: WeekReport; today?: string }) {
  const scored = week.days.filter((d) => d.minutes > 0 && d.score !== undefined);
  const avg = scored.length ? scored.reduce((a, d) => a + d.score!, 0) / scored.length : undefined;
  return (
    <section className="card rep-week" aria-label="Son 7 gün">
      <div className="rep-week-head">
        <h2 className="t-heading">Son 7 gün</h2>
        <span className="t-small faint">{avg !== undefined ? `ortam skoru · ort. ${num(avg)}` : 'ortam skoru'}</span>
      </div>
      <div className="rep-bars">
        {/* Çubuk alanı: değer etiketi için üstte 22 px boşluk; A sınırı aynı ölçekte */}
        <div className="rep-aline" style={{ bottom: `calc((100% - 22px) * ${GRADE_A_MIN / 100})` }} />
        {week.days.map((d) => {
          const has = d.minutes > 0 && d.score !== undefined;
          const isToday = d.date === today;
          return (
            <div key={d.date} className="rep-bar" title={`${shortDay(d.date)}: ${has ? `skor ${num(d.score!)} · not ${d.grade?.letter ?? '—'}` : 'kayıt yok'}`}>
              <span className="v tabular" style={{ color: has ? 'var(--text)' : 'var(--text-faint)' }}>
                {has ? num(d.score!) : '—'}
              </span>
              <span
                className="col"
                style={
                  has
                    ? { height: `calc((100% - 22px) * ${Math.max(0.03, d.score! / 100)})`, background: isToday ? 'var(--ink)' : 'var(--bar-muted)' }
                    : { height: 6, background: 'var(--muted)' }
                }
              />
            </div>
          );
        })}
      </div>
      <div className="rep-days">
        {week.days.map((d) => (
          <span key={d.date} className={d.date === today ? 'today' : undefined}>
            {shortDay(d.date)}
          </span>
        ))}
      </div>
      <div className="legend" style={{ marginTop: 14 }}>
        <span>
          <i style={{ width: 16, height: 0, borderTop: '1px dashed var(--text-faint)', borderRadius: 0, verticalAlign: 'middle' }} />A notu sınırı ({GRADE_A_MIN})
        </span>
        <span>
          <i style={{ background: 'var(--ink)' }} />
          Bugün
        </span>
      </div>
    </section>
  );
}

function Timeline({ day, lessons }: { day: DayReport; lessons?: LessonsReport }) {
  const tl = dayTimeline(day, lessons);
  if (!tl) return null;
  const kinds = (['co2', 'noise', 'other'] as const).filter((k) => tl.marks.some((m) => m.kind === k));
  const span = tl.endHour - tl.startHour;
  return (
    <section className="card tl" aria-label="Günün akışı">
      <div className="rep-week-head">
        <h2 className="t-heading">Günün akışı</h2>
        <div className="legend">
          <span>
            <i style={{ background: 'var(--ink)' }} />
            Ders · not
          </span>
          {kinds.map((k) => (
            <span key={k}>
              <i style={{ background: KIND_COLOR[k] }} />
              {KIND_LABEL[k]}
            </span>
          ))}
        </div>
      </div>
      <div className="tl-lane">
        {tl.lessons.map((l) => (
          <div key={l.start} className="tl-block" style={{ left: `${l.left}%`, width: `${l.width}%`, opacity: l.ongoing ? 0.7 : 1 }} title={`${hm(l.start)}–${hm(l.end)} · not ${l.letter ?? '—'}`}>
            <span className="t-num">{l.letter ?? '—'}</span>
            {l.width >= 7 ? <span className="time tabular">{hm(l.start)}</span> : null}
          </div>
        ))}
      </div>
      <div className="tl-marks" style={{ height: kinds.length * 10 }}>
        {tl.marks.map((m, i) => (
          <span
            key={i}
            className="tl-mark"
            title={`${hm(m.start)}–${hm(m.end)} ${m.label}`}
            style={{ top: kinds.indexOf(m.kind) * 10, left: `${m.left}%`, width: `${m.width}%`, background: KIND_COLOR[m.kind] }}
          />
        ))}
      </div>
      <div className="tl-hours tabular">
        {tl.hours.map((h, i) => (
          <span key={h} style={{ left: `${(i / span) * 100}%` }}>
            {String(h).padStart(2, '0')}:00
          </span>
        ))}
      </div>
    </section>
  );
}

function LessonsTable({ lessons, room }: { lessons: LessonsReport; room: string }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <section className="card" aria-label="Dersler">
      <table className="rep-table">
        <thead>
          <tr>
            <th>Not</th>
            <th>Ders</th>
            <th className="num">Kişi</th>
            <th className="num hide-sm">CO₂ uygun</th>
            <th className="num">İhlal</th>
            <th className="num">Skor</th>
          </tr>
        </thead>
        <tbody>
          {[...lessons.lessons].reverse().map((l) => {
            const isOpen = open === l.start;
            const co2 = l.metrics.co2?.in_range_pct;
            return (
              <Fragment key={l.start}>
                <tr className="lesson" onClick={() => setOpen(isOpen ? null : l.start)} aria-expanded={isOpen}>
                  <td style={{ width: 52 }}>
                    <GradeTile letter={l.grade?.letter} />
                  </td>
                  <td>
                    <div className="semibold tabular">
                      {hm(l.start)}–{hm(l.end)}
                      {l.ongoing ? <span className="t-small" style={{ color: 'var(--accent)' }}> · sürüyor</span> : null}
                    </div>
                    <div className="t-small faint">{num(l.duration_min)} dk</div>
                  </td>
                  <td className="num">{l.occupancy ? num(l.occupancy.max) : '—'}</td>
                  <td className="num hide-sm">{co2 !== undefined ? `%${num(co2)}` : '—'}</td>
                  <td className="num" style={{ color: l.violations.length ? 'var(--serious-ink)' : 'var(--text-faint)' }}>
                    {l.violations.length || '—'}
                  </td>
                  <td className="num">
                    <span className="t-num" style={{ fontSize: 22 }}>
                      {l.score !== undefined ? num(l.score) : '—'}
                    </span>
                    <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color="var(--text-faint)" style={{ marginLeft: 6, verticalAlign: 'middle' }} />
                  </td>
                </tr>
                {isOpen ? (
                  <tr className="detail">
                    <td colSpan={6}>
                      <div className="rep-detail">
                        {l.highlights.length ? (
                          <ul className="rep-list">
                            {l.highlights.map((h, i) => (
                              <li key={i}>{h}</li>
                            ))}
                          </ul>
                        ) : null}
                        {l.violations.length ? (
                          <div>
                            {l.violations.map((v, i) => (
                              <ViolationRow key={i} v={v} />
                            ))}
                          </div>
                        ) : null}
                        <ShareBar
                          title="AeroClass ders raporu"
                          file={`aeroclass-ders-${lessons.date}-${new Date(l.start).getHours()}${String(new Date(l.start).getMinutes()).padStart(2, '0')}.txt`}
                          text={() => lessonReportText(l, room, lessons.date)}
                        />
                      </div>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function ViolationRow({ v }: { v: NonNullable<DayReport['violations']>[number] }) {
  return (
    <div className="viol">
      <span className="bar" style={{ background: KIND_COLOR[violationKindOf(v.metric)] }} />
      <div>
        <div className="semibold t-small">{v.label}</div>
        <div className="t-small dim tabular">
          {num(v.minutes)} dk · en kötü {num(v.peak)} {v.unit}
        </div>
      </div>
      <span className="t-small dim tabular">
        {hm(v.start)}–{hm(v.end)}
      </span>
    </div>
  );
}

function Heatmap({ schedule }: { schedule: NonNullable<WeekReport['schedule']> }) {
  const max = Math.max(1, ...schedule.grid.flat().filter((v): v is number => v !== null));
  const b = schedule.busiest;
  return (
    <section className="card" aria-label="Doluluk çizelgesi">
      <div className="heat" style={{ gridTemplateColumns: `34px repeat(${schedule.hours.length}, minmax(0, 1fr))` }}>
        <span />
        {schedule.hours.map((h) => (
          <span key={h} className="h tabular">
            {h}
          </span>
        ))}
        {schedule.grid.map((row, i) => (
          <Fragment key={i}>
            <span className="d">{schedule.weekdays[i]}</span>
            {row.map((v, j) => {
              const step = heatStep(v, max);
              return (
                <span
                  key={j}
                  className={`cell${step === undefined ? ' empty' : ''}`}
                  style={step === undefined ? undefined : { background: `var(--heat-${step})` }}
                  title={`${schedule.weekdays[i]} ${schedule.hours[j]}:00 · ${v === null ? 'kayıt yok' : `${num(v ?? 0, 1)} kişi`}`}
                />
              );
            })}
          </Fragment>
        ))}
      </div>
      <div className="heat-legend">
        <span style={{ marginRight: 4 }}>Boş</span>
        {[0, 1, 2, 3, 4, 5].map((k) => (
          <i key={k} style={{ background: `var(--heat-${k})` }} />
        ))}
        <span style={{ marginLeft: 4 }} className="tabular">
          {num(max)}+ kişi
        </span>
        {b ? (
          <span style={{ marginLeft: 'auto' }} className="tabular dim">
            En yoğun <b style={{ color: 'var(--text)' }}>{b.weekday} {b.hour}:00</b> · ort. {num(b.avg, 1)} kişi
          </span>
        ) : null}
      </div>
    </section>
  );
}

/** Kayıt servisinin (sınıf bilgisayarı, SQLite) raporları: karne, hafta, günün akışı, dersler, doluluk, ihlaller. */
export function ReportsView() {
  const now = useNow(30_000);
  const reports = useLive((s) => s.reports);
  const roomName = useSettings((s) => s.roomName);
  const { day, lessons, week, recorder, sample } = reports;
  const status = recorderText(recorder, now);

  return (
    <div>
      {sample ? (
        <div className="rep-notice">
          <Icon name="flask-outline" size={17} />
          Örnek rapor (simülasyon). Gerçek raporlar sınıf bilgisayarındaki kayıt servisinden gelir.
        </div>
      ) : (
        <div className="rep-status">
          <span className="dot" style={{ background: status.ok ? 'var(--good)' : 'var(--warning)' }} />
          {status.text}
        </div>
      )}

      {day ? (
        <div className="rep-week-head" style={{ marginTop: 24 }}>
          <h2 className="t-heading" style={{ fontSize: 20 }}>
            {longDate(day.date)}
          </h2>
          <span className="t-small faint tabular">{num(day.minutes)} dk kayıt</span>
        </div>
      ) : null}

      <div className="rep-top">
        {day && day.minutes > 0 ? (
          <DayCard day={day} week={week} room={roomName} />
        ) : (
          <section className="card rep-karne">
            <div className="eyebrow">Günlük karne</div>
            <div className="dim">{day ? 'Bugün henüz kayıt yok.' : 'Rapor gelmedi. Kayıt servisi çalışınca 5 dakikada bir güncellenir.'}</div>
          </section>
        )}
        {week?.days.length ? <WeekCard week={week} today={day?.date} /> : null}
      </div>

      {day ? (
        <div style={{ marginTop: 20 }}>
          <Timeline day={day} lessons={lessons} />
        </div>
      ) : null}

      {lessons?.lessons.length || week?.schedule || day?.violations?.length ? (
        <div className="rep-bottom" style={{ marginTop: 4 }}>
          <div>
            {lessons?.lessons.length ? (
              <>
                <SectionLabel title="Dersler" right="satıra tıklayın: ayrıntı ve paylaşma" />
                <LessonsTable lessons={lessons} room={roomName} />
              </>
            ) : null}
          </div>
          <div>
            {week?.schedule && week.schedule.grid.length ? (
              <>
                <SectionLabel title="Doluluk" right="saatlik ortalama kişi, son 7 gün" />
                <Heatmap schedule={week.schedule} />
              </>
            ) : null}
            {day?.violations?.length ? (
              <>
                <SectionLabel title="Eşik ihlalleri" right="en az 2 dk süren aşımlar" />
                <section className="card" style={{ paddingTop: 10, paddingBottom: 10 }}>
                  {day.violations.map((v, i) => (
                    <ViolationRow key={i} v={v} />
                  ))}
                </section>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
