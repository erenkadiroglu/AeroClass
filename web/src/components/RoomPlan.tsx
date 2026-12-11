import { nodeBrief, type HvacMode, type NodeSummary } from '@/domain/nodes';
import { NODE_STATE_TEXT, planLegend, type CameraPlanState, type PlanTone } from '@/domain/roomplan';
import type { Severity } from '@/domain/types';
import { num } from '@/utils/format';

import { mdiCctv, mdiCctvOff } from '@mdi/js';

const VB_W = 360;
const VB_H = 244;
const ROOM = { x: 28, y: 18, w: 304, h: 206 };
const COLS = 6;
const ROWS = 5;
const SEATS = COLS * ROWS;
/** Pencereler sol duvarda (Sol düğümün MC-38 kontakları) */
const WINDOWS = [
  { y1: 60, y2: 106 },
  { y1: 138, y2: 184 },
];
/** Sensör düğümlerinin krokideki yeri: Sol pencerelerin arasında, Orta klimanın yanında, Sağ karşı duvarda */
const NODE_POS: Record<string, { x: number; y: number }> = {
  sol: { x: 52, y: 122 },
  orta: { x: 240, y: 60 },
  sag: { x: 308, y: 122 },
  esp32: { x: 308, y: 122 },
};
const AC = { x: 180, y: 60, w: 46, h: 18 };
const CAMERA = { x: ROOM.x + ROOM.w - 16, y: ROOM.y + 14 };

export interface RoomPlanProps {
  people?: number;
  /** Kişi sayısı bilinmiyorsa nedeni (ör. "Kamera görüntüsü yok"); koltuklar soluk çizilir, sınıf boş gibi görünmez */
  peopleNote?: string;
  /** Pencere 1, Pencere 2 (MC-38 ×2); bilinmiyorsa undefined */
  windows?: boolean[];
  /** Zemin tonu: hava kalitesinin durumu */
  air?: Severity;
  /** Sensör düğümleri (Sol, Orta, Sağ) */
  nodes: NodeSummary[];
  camera: CameraPlanState;
  hvac?: HvacMode;
  ductTemp?: number;
  /** Altındaki durum şeridi (Pencere 1–2, Klima, Kamera) gösterilsin mi */
  legend?: boolean;
}

export function toneVar(tone: PlanTone): string {
  switch (tone) {
    case 'good':
      return 'var(--good)';
    case 'warn':
      return 'var(--warning)';
    case 'bad':
      return 'var(--critical)';
    case 'open':
    case 'cool':
      return 'var(--accent)';
    case 'heat':
      return 'var(--serious)';
    case 'idle':
      return 'var(--text-faint)';
  }
}

/**
 * Sınıfın üstten görünüşlü canlı krokisi (mobildeki `RoomPlan` ile aynı çizim): oturan kişiler, Pencere 1–2,
 * tavan kliması ve menfez, kamera ve üç sensör düğümü. Durum her zaman nokta rengi + metinle gösterilir.
 */
export function RoomPlan({ people, peopleNote, windows, air, nodes, camera, hvac, ductTemp, legend: showLegend = true }: RoomPlanProps) {
  const ink = 'var(--chalk)';
  const unknown = people === undefined && !!peopleNote;
  const seated = Math.min(people ?? 0, SEATS);
  const overflow = Math.max(0, (people ?? 0) - SEATS);
  const floor = air ? `var(--${air}-soft)` : 'transparent';
  const legend = planLegend({ windows, hvac, camera });
  const camItem = legend.find((i) => i.key === 'camera')!;
  const acColor = toneVar(hvac === 'heating' ? 'heat' : hvac === 'cooling' ? 'cool' : 'idle');

  const seats = [];
  const dx = 34;
  const dy = 25;
  const x0 = 89;
  const y0 = 102;
  for (let r = 0; r < ROWS; r++) {
    for (let col = 0; col < COLS; col++) {
      const i = r * COLS + col;
      const x = x0 + col * dx + Math.floor(col / 2) * 6;
      const y = y0 + r * dy;
      const filled = i < seated;
      seats.push(
        <g key={i}>
          {col % 2 === 0 ? <line x1={x - 9} x2={x + dx + 9} y1={y - 10} y2={y - 10} stroke={ink} strokeOpacity={0.4} strokeWidth={2} strokeLinecap="round" /> : null}
          <circle
            cx={x}
            cy={y}
            r={6}
            fill={filled ? ink : 'none'}
            stroke={ink}
            strokeOpacity={unknown ? 0.15 : filled ? 1 : 0.32}
            strokeDasharray={unknown ? '2 2' : undefined}
            strokeWidth={1.2}
            style={{ transition: 'fill 0.4s' }}
          />
        </g>,
      );
    }
  }

  const windowShape = (i: number) => {
    const { y1, y2 } = WINDOWS[i]!;
    const open = windows?.[i];
    const mid = (y1 + y2) / 2;
    const faded = open === undefined;
    return (
      <g key={`w${i}`}>
        <title>{`Pencere ${i + 1}: ${open === undefined ? 'bilinmiyor' : open ? 'açık' : 'kapalı'}`}</title>
        {open ? (
          <>
            <line x1={ROOM.x} x2={ROOM.x - 20} y1={y1} y2={y1 + 16} stroke="var(--accent)" strokeWidth={2.5} strokeLinecap="round" />
            <line x1={ROOM.x} x2={ROOM.x - 20} y1={y2} y2={y2 - 16} stroke="var(--accent)" strokeWidth={2.5} strokeLinecap="round" />
          </>
        ) : (
          [-3, 3].map((d) => (
            <line
              key={d}
              x1={ROOM.x + d}
              x2={ROOM.x + d}
              y1={y1}
              y2={y2}
              stroke={ink}
              strokeOpacity={faded ? 0.3 : 1}
              strokeWidth={1.2}
              strokeDasharray={faded ? '3 3' : undefined}
            />
          ))
        )}
        <text x={ROOM.x + 9} y={mid + 3} fontSize={8.5} fill={open ? 'var(--accent)' : 'var(--text-dim)'} fontWeight={600}>
          {`P${i + 1}`}
        </text>
        {open ? <circle cx={ROOM.x + 26} cy={mid} r={2.5} fill="var(--accent)" /> : null}
      </g>
    );
  };

  const nodeChip = (n: NodeSummary) => {
    const p = NODE_POS[n.id];
    if (!p) return null;
    const color = toneVar(NODE_STATE_TEXT[n.state].tone);
    const brief = n.state === 'waiting' ? [] : nodeBrief(n.telemetry);
    return (
      <g key={n.id} opacity={n.state === 'waiting' ? 0.6 : 1}>
        <title>{`${n.label} düğüm: ${NODE_STATE_TEXT[n.state].value}`}</title>
        {n.state === 'online' && n.receivedAt ? (
          <circle
            key={n.receivedAt}
            cx={p.x}
            cy={p.y}
            r={20}
            fill="none"
            stroke="var(--good)"
            strokeWidth={1.5}
            style={{ animation: 'pulse-ring 0.9s ease-out forwards', transformBox: 'fill-box', transformOrigin: 'center' }}
          />
        ) : null}
        <rect x={p.x - 19} y={p.y - 9} width={38} height={18} rx={9} fill="var(--surface)" stroke={color} strokeWidth={1.4} />
        <circle cx={p.x - 10} cy={p.y} r={3} fill={color} />
        <text x={p.x + 4} y={p.y + 3.2} fontSize={8.5} fill="var(--text)" textAnchor="middle" fontWeight={600}>
          {n.label}
        </text>
        {brief.map((b, i) => (
          <text key={b} x={p.x} y={p.y + 19 + i * 9} fontSize={7.5} fill="var(--text-dim)" textAnchor="middle" fontWeight={500}>
            {b}
          </text>
        ))}
      </g>
    );
  };

  const label = [
    people !== undefined ? `${people} kişi` : `Kişi sayısı bilinmiyor${peopleNote ? ` (${peopleNote})` : ''}`,
    ...legend.map((i) => `${i.label} ${i.value}`),
    ...nodes.map((n) => `${n.label} düğüm ${NODE_STATE_TEXT[n.state].value}`),
  ].join(', ');

  return (
    <div className="roomplan">
      <svg viewBox={`0 0 ${VB_W} ${VB_H}`} width="100%" role="img" aria-label={`Sınıf krokisi. ${label}.`} style={{ display: 'block', fontFamily: 'inherit' }}>
        <rect x={ROOM.x} y={ROOM.y} width={ROOM.w} height={ROOM.h} fill={floor} style={{ transition: 'fill 0.6s' }} />
        {/* Duvarlar: yalnızca pencere boşlukları (kapı sensörü yok) */}
        <path
          d={[
            `M${ROOM.x},${ROOM.y}H${ROOM.x + ROOM.w}V${ROOM.y + ROOM.h}H${ROOM.x}`,
            `M${ROOM.x},${ROOM.y}V${WINDOWS[0]!.y1}M${ROOM.x},${WINDOWS[0]!.y2}V${WINDOWS[1]!.y1}M${ROOM.x},${WINDOWS[1]!.y2}V${ROOM.y + ROOM.h}`,
          ].join('')}
          stroke={ink}
          strokeWidth={2.5}
          strokeLinecap="square"
          fill="none"
        />
        {/* Tahta */}
        <line x1={124} x2={236} y1={ROOM.y + 5} y2={ROOM.y + 5} stroke={ink} strokeWidth={5} strokeLinecap="round" />
        <text x={180} y={ROOM.y + 20} fontSize={8.5} fill="var(--text-dim)" textAnchor="middle" fontWeight={500}>
          Tahta
        </text>
        {/* Tavan kliması ve menfez (Orta düğümün DS18B20'si kanalın içinde) */}
        <line x1={AC.x + AC.w / 2} x2={NODE_POS.orta!.x - 19} y1={AC.y} y2={NODE_POS.orta!.y} stroke="var(--text-faint)" strokeDasharray="2 3" />
        <rect
          x={AC.x - AC.w / 2}
          y={AC.y - AC.h / 2}
          width={AC.w}
          height={AC.h}
          rx={3}
          fill={hvac === 'heating' ? 'var(--serious-soft)' : hvac === 'cooling' ? 'var(--accent-soft)' : 'var(--surface)'}
          stroke={acColor}
          strokeWidth={1.4}
        />
        {[-12, -4, 4, 12].map((d) => (
          <line key={d} x1={AC.x + d} x2={AC.x + d} y1={AC.y - 5} y2={AC.y + 5} stroke={acColor} strokeOpacity={0.55} strokeWidth={1} />
        ))}
        {hvac === 'heating' || hvac === 'cooling'
          ? [-14, 0, 14].map((d) => (
              <path
                key={d}
                d={`M${AC.x + d - 4},${AC.y + 13}l4,4l4,-4`}
                stroke={acColor}
                strokeWidth={1.3}
                fill="none"
                strokeLinecap="round"
                className="airflow"
                style={{ animationDelay: `${(d + 14) * 20}ms` }}
              />
            ))
          : null}
        <text x={AC.x} y={AC.y + 27} fontSize={8} fill={hvac ? acColor : 'var(--text-dim)'} textAnchor="middle" fontWeight={600}>
          {`Klima${ductTemp !== undefined ? ` · menfez ${num(ductTemp, 1)} °C` : ''}`}
        </text>
        {/* Kamera görüş alanı */}
        <path
          d={`M${CAMERA.x},${CAMERA.y + 6} L${ROOM.x + 160},${ROOM.y + ROOM.h - 6} M${CAMERA.x},${CAMERA.y + 6} L${ROOM.x + ROOM.w - 24},${ROOM.y + ROOM.h - 6}`}
          stroke={camera === 'live' ? 'var(--accent)' : 'var(--text-faint)'}
          strokeOpacity={0.3}
          strokeDasharray="2 5"
        />
        {seats}
        {windowShape(0)}
        {windowShape(1)}
        {nodes.map(nodeChip)}
        {/* Kamera simgesi ve durum noktası (canlıysa yeşil) */}
        <g>
          <title>{`Kamera: ${camItem.value}`}</title>
          <g transform={`translate(${CAMERA.x - 11} ${CAMERA.y - 11}) scale(0.92)`}>
            <path d={camera === 'off' ? mdiCctvOff : mdiCctv} fill={camera === 'live' ? 'var(--text)' : 'var(--text-faint)'} />
          </g>
          <circle cx={CAMERA.x + 10} cy={CAMERA.y - 9} r={4.5} fill={toneVar(camItem.tone)} stroke="var(--surface)" strokeWidth={2} />
        </g>
        {unknown ? (
          <g>
            <rect x={98} y={132} width={176} height={34} rx={6} fill="var(--raised)" stroke="var(--line)" strokeWidth={1} />
            <text x={186} y={146} fontSize={11} fill="var(--text)" textAnchor="middle" fontWeight={600}>
              Kişi sayısı bilinmiyor
            </text>
            <text x={186} y={159} fontSize={9} fill="var(--text-dim)" textAnchor="middle" fontWeight={500}>
              {peopleNote}
            </text>
          </g>
        ) : null}
        {overflow > 0 ? (
          <text x={ROOM.x + 10} y={ROOM.y + ROOM.h - 8} fontSize={10} fill="var(--serious)" fontWeight={600}>
            {`+${overflow} ayakta`}
          </text>
        ) : null}
      </svg>
      {showLegend ? (
        <ul className="plan-legend" aria-hidden="true">
          {legend.map((i) => (
            <li key={i.key}>
              <span className="dot" style={{ background: toneVar(i.tone) }} />
              <span className="dim">{i.label}</span>
              <span className="strong" style={{ color: i.tone === 'idle' ? 'var(--text)' : toneVar(i.tone) }}>
                {i.value}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
