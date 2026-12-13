import type { ReactNode } from 'react';

import type { Severity } from '@/domain/types';

import { Icon } from './Icon';

/**
 * Analiz ve Raporlar sayfalarının yapı taşları (mobildeki `components/kit.tsx` ile aynı dil): renk yalnızca anlam
 * taşır, birincil eylem mürekkep rengindedir, büyük rakamlar Saira Condensed'dir.
 */

/** Bölüm başlığı: küçük büyük harf etiket ve sağda kısa bilgi */
export function SectionLabel({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <div className="kit-label">
      <h2 className="eyebrow" style={{ margin: 0 }}>
        {title}
      </h2>
      {right ? <span className="t-small">{right}</span> : null}
    </div>
  );
}

/** Yumuşak zeminli durum rozeti */
export function Badge({ label, severity, icon }: { label: string; severity?: Severity; icon?: string }) {
  return (
    <span className="pill-badge" style={severity ? { background: `var(--${severity}-soft)`, color: `var(--${severity}-ink)` } : undefined}>
      {icon ? <Icon name={icon} size={13} /> : null}
      {label}
    </span>
  );
}

/** Rakam + birim + etiket */
export function Stat({ value, unit, label }: { value: string; unit?: string; label: string }) {
  return (
    <div className="kit-stat">
      <div>
        <span className="t-num">{value}</span>
        {unit ? <span className="unit">{unit}</span> : null}
      </div>
      <div className="t-small">{label}</div>
    </div>
  );
}
