import { useState } from 'react';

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

import { useSettings } from '~/store/settings';

import { Icon } from './Icon';
import { Section, sevColor, sevSoft } from './ui';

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

/** Paylaşma: panoya kopyala · metin dosyası · yazdır / PDF */
function ShareBar({ title, file, text }: { title: string; file: string; text: () => string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="report-actions">
      <button
        type="button"
        className="btn small"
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
      <button type="button" className="btn small" onClick={() => downloadText(file, text())}>
        <Icon name="download" size={16} />
        Metin (.txt)
      </button>
      <button type="button" className="btn small" onClick={() => printText(title, text())}>
        <Icon name="printer" size={16} />
        Yazdır / PDF
      </button>
    </div>
  );
}

function GradeBadge({ letter, size = 44 }: { letter?: string; size?: number }) {
  const sev = gradeSeverity(letter);
  return (
    <span
      className="report-grade"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.48,
        background: sev ? sevSoft(sev) : 'var(--raised)',
        color: sev ? sevColor(sev) : 'var(--text-faint)',
      }}
      aria-label={`Not ${letter ?? 'yok'}`}
    >
      {letter ?? '—'}
    </span>
  );
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="insight-lines">
      {items.map((h, i) => (
        <li key={i}>
          <span className="insight-dot" style={{ background: 'var(--accent)' }} />
          <span className="t-small">{h}</span>
        </li>
      ))}
    </ul>
  );
}

function LessonRow({ l, room, date }: { l: LessonReport; room: string; date: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="report-lesson">
      <button type="button" className="report-lesson-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <GradeBadge letter={l.grade?.letter} size={34} />
        <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
          <span className="strong tabular" style={{ display: 'block' }}>
            {lessonSummary(l)}
          </span>
          <span className="t-small dim">
            {l.ongoing ? 'Sürüyor · ' : ''}
            {l.grade?.label ?? 'Veri yok'}
            {l.score !== undefined ? ` · skor ${num(l.score)}` : ''}
            {l.violations.length ? ` · ${l.violations.length} ihlal` : ''}
          </span>
        </span>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={20} color="var(--text-faint)" />
      </button>
      {open ? (
        <div className="report-lesson-body">
          <Bullets items={l.highlights} />
          {l.violations.length ? (
            <ul className="insight-lines">
              {l.violations.map((v, i) => (
                <li key={i}>
                  <span className="insight-dot" style={{ background: sevColor(v.severity) }} />
                  <span className="t-small tabular">{violationLine(v)}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <ShareBar
            title="AeroClass ders raporu"
            file={`aeroclass-ders-${date}-${new Date(l.start).getHours()}${String(new Date(l.start).getMinutes()).padStart(2, '0')}.txt`}
            text={() => lessonReportText(l, room, date)}
          />
        </div>
      ) : null}
    </div>
  );
}

/** Kayıt servisinin (sınıf bilgisayarı, SQLite) raporları — mobildeki `ReportsView` ile aynı içerik. */
export function ReportsView() {
  const now = useNow(30_000);
  const reports = useLive((s) => s.reports);
  const roomName = useSettings((s) => s.roomName);
  const { day, lessons, week, recorder, sample } = reports;
  const status = recorderText(recorder, now);
  const grid = week?.schedule;
  const gridMax = Math.max(1, ...(grid?.grid.flat().filter((v): v is number => v !== null) ?? []));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
      <div className="report-status" style={{ background: status.ok || sample ? 'var(--raised)' : 'var(--warning-soft)' }}>
        <Icon name="database" size={18} color={status.ok || sample ? 'var(--accent)' : 'var(--warning)'} />
        <span className="t-small">
          {sample ? 'Örnek rapor (simülasyon). Gerçek raporlar sınıf bilgisayarındaki kayıt servisinden gelir.' : status.text}
        </span>
      </div>

      <div className="report-columns">
        <Section title="Günlük karne" hint={day ? `${dateText(day.date)} · ${num(day.minutes)} dk kayıt` : undefined}>
          {day && day.minutes > 0 ? (
            <div className="card report-card">
              <div className="insight-head">
                <GradeBadge letter={day.grade?.letter} size={56} />
                <div>
                  <div className="t-heading">{day.grade?.label ?? 'Veri yok'}</div>
                  <div className="t-small dim tabular">
                    {day.score !== undefined ? `Ortam skoru ${num(day.score)}/100` : 'Skor hesaplanamadı'}
                    {day.lessons?.length ? ` · ${day.lessons.length} ders` : ''}
                    {day.energy?.kwh ? ` · israf ≈ ${num(day.energy.kwh, 1)} kWh` : ''}
                  </div>
                </div>
              </div>
              <Bullets items={day.highlights ?? []} />
              <ShareBar title="AeroClass günlük karne" file={`aeroclass-karne-${day.date}.txt`} text={() => dayReportText(day, roomName)} />
            </div>
          ) : (
            <div className="t-small dim">
              {day ? 'Bugün henüz kayıt yok.' : 'Rapor gelmedi. Kayıt servisi çalışınca 5 dakikada bir güncellenir.'}
            </div>
          )}
        </Section>

        {lessons?.lessons.length ? (
          <Section title="Dersler" hint="Ders başı/sonu kişi sayısından (kamera yoksa ses etkinliğinden) bulunur">
            <div className="card report-card" style={{ gap: 0 }}>
              {[...lessons.lessons].reverse().map((l) => (
                <LessonRow key={l.start} l={l} room={roomName} date={lessons.date} />
              ))}
            </div>
          </Section>
        ) : null}
      </div>

      <div className="report-columns">
        {week?.days.length ? (
          <Section title="Son 7 gün">
            <div className="card report-card">
              {week.days.map((d) => {
                const sev = gradeSeverity(d.grade?.letter);
                return (
                  <div key={d.date} className="insight-bar" style={{ gridTemplateColumns: '84px 1fr 110px' }}>
                    <span className="t-small tabular">{shortDay(d.date)}</span>
                    <span className="insight-track">
                      {d.score !== undefined ? (
                        <span style={{ width: `${Math.max(3, d.score)}%`, background: sev ? sevColor(sev) : 'var(--accent)' }} />
                      ) : null}
                    </span>
                    <span className="t-small strong tabular" style={{ textAlign: 'right', color: sev ? sevColor(sev) : 'var(--text-faint)' }}>
                      {d.minutes ? `${d.grade?.letter ?? '—'} · ${num(d.lessons ?? 0)} ders` : 'kayıt yok'}
                    </span>
                  </div>
                );
              })}
            </div>
          </Section>
        ) : null}

        {grid && grid.grid.length ? (
          <Section
            title="Doluluk çizelgesi"
            hint={
              grid.busiest
                ? `En yoğun: ${grid.busiest.weekday} ${grid.busiest.hour}:00 (ort. ${num(grid.busiest.avg, 1)} kişi)`
                : 'Saatlik ortalama kişi sayısı'
            }
          >
            <div className="card report-card">
              <div className="report-heat" style={{ gridTemplateColumns: `36px repeat(${grid.hours.length}, 1fr)` }}>
                <span />
                {grid.hours.map((h) => (
                  <span key={h} className="t-micro faint" style={{ textAlign: 'center' }}>
                    {h}
                  </span>
                ))}
                {grid.grid.map((row, i) => [
                  <span key={`d${i}`} className="t-micro dim">
                    {grid.weekdays[i]}
                  </span>,
                  ...row.map((v, j) => {
                    const lv = heatLevel(v, gridMax);
                    return (
                      <span
                        key={`${i}-${j}`}
                        className="report-cell"
                        title={`${grid.weekdays[i]} ${grid.hours[j]}:00 · ${v === null ? 'kayıt yok' : `${num(v ?? 0, 1)} kişi`}`}
                        style={
                          lv === undefined
                            ? { border: '1px solid var(--line)' }
                            : { background: `color-mix(in srgb, var(--accent) ${Math.round(12 + 88 * lv)}%, transparent)` }
                        }
                      />
                    );
                  }),
                ])}
              </div>
            </div>
          </Section>
        ) : null}
      </div>

      {day?.violations?.length ? (
        <Section title="Eşik ihlali günlüğü" hint="En az 2 dakika süren aşımlar">
          <div className="card report-card">
            <ul className="insight-lines">
              {day.violations.map((v, i) => (
                <li key={i}>
                  <span className="insight-dot" style={{ background: sevColor(v.severity) }} />
                  <span className="t-small tabular">{violationLine(v)}</span>
                </li>
              ))}
            </ul>
          </div>
        </Section>
      ) : null}
    </div>
  );
}
