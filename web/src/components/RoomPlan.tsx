import type { Severity } from '@/domain/types';

import { mdiCctv, mdiFan } from '@mdi/js';

const VB_W = 360;
const VB_H = 240;
const ROOM = { x: 24, y: 22, w: 312, h: 192 };
const COLS = 6;
const ROWS = 5;
const SEATS = COLS * ROWS;

export interface RoomPlanProps {
  people?: number;
  window?: boolean;
  door?: boolean;
  fanDuty?: number;
  /** Zemin tonu: hava kalitesinin durumu */
  air?: Severity;
  /** Her yeni ölçümde değişir; ESP32 düğümünde kısa bir nabız oynatır */
  pulseKey?: number;
  cameraOnline?: boolean;
  sensorOnline?: boolean;
}

/**
 * Sınıfın üstten görünüşlü canlı krokisi (mobildeki `RoomPlan` ile aynı çizim): oturan kişiler, pencere ve
 * kapı durumu, fanın dönüş hızı, kamera görüş alanı ve sensör düğümü.
 */
export function RoomPlan({ people, window: windowOpen, door, fanDuty = 0, air, pulseKey, cameraOnline, sensorOnline }: RoomPlanProps) {
  const ink = 'var(--chalk)';
  const seated = Math.min(people ?? 0, SEATS);
  const overflow = Math.max(0, (people ?? 0) - SEATS);
  const floor = air ? `var(--${air}-soft)` : 'transparent';
  const openColor = 'var(--accent)';

  const seats = [];
  const x0 = 78;
  const y0 = 82;
  const dx = 41;
  const dy = 27;
  for (let r = 0; r < ROWS; r++) {
    for (let col = 0; col < COLS; col++) {
      const i = r * COLS + col;
      const x = x0 + col * dx + Math.floor(col / 2) * 6;
      const y = y0 + r * dy;
      const filled = i < seated;
      seats.push(
        <g key={i}>
          {col % 2 === 0 ? <line x1={x - 9} x2={x + dx + 9} y1={y - 10} y2={y - 10} stroke={ink} strokeOpacity={0.45} strokeWidth={2} strokeLinecap="round" /> : null}
          <circle cx={x} cy={y} r={6.5} fill={filled ? ink : 'none'} stroke={ink} strokeOpacity={filled ? 1 : 0.35} strokeWidth={1.2} style={{ transition: 'fill 0.4s' }} />
        </g>,
      );
    }
  }

  const win1 = { y1: 66, y2: 110 };
  const win2 = { y1: 136, y2: 180 };
  const doorX = { x1: 266, x2: 306 };
  const vent = { y1: 62, y2: 104 };
  const esp = { x: 336, y: 168 };
  const fanC = { x: ROOM.x + ROOM.w, y: (vent.y1 + vent.y2) / 2 };
  const spinMs = fanDuty > 0 ? 2600 - (fanDuty / 100) * 2200 : 0;

  const windowShape = (y1: number, y2: number) =>
    windowOpen ? (
      <g key={y1}>
        <line x1={ROOM.x} x2={ROOM.x - 22} y1={y1} y2={y1 + 18} stroke={openColor} strokeWidth={2.5} strokeLinecap="round" />
        <line x1={ROOM.x} x2={ROOM.x - 22} y1={y2} y2={y2 - 18} stroke={openColor} strokeWidth={2.5} strokeLinecap="round" />
      </g>
    ) : (
      <g key={y1}>
        <line x1={ROOM.x - 3} x2={ROOM.x - 3} y1={y1} y2={y2} stroke={ink} strokeWidth={1.2} />
        <line x1={ROOM.x + 3} x2={ROOM.x + 3} y1={y1} y2={y2} stroke={ink} strokeWidth={1.2} />
      </g>
    );

  return (
    <div className="card flush" style={{ padding: '6px 0' }}>
      <svg
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        width="100%"
        role="img"
        aria-label={`Sınıf krokisi. ${people ?? 'Bilinmeyen sayıda'} kişi, pencere ${windowOpen ? 'açık' : 'kapalı'}, kapı ${door ? 'açık' : 'kapalı'}, fan yüzde ${Math.round(fanDuty)}.`}
        style={{ display: 'block', fontFamily: 'inherit' }}
      >
        <rect x={ROOM.x} y={ROOM.y} width={ROOM.w} height={ROOM.h} fill={floor} style={{ transition: 'fill 0.6s' }} />
        <path
          d={[
            `M${ROOM.x},${ROOM.y}H${ROOM.x + ROOM.w}`,
            `M${ROOM.x + ROOM.w},${ROOM.y}V${vent.y1}M${ROOM.x + ROOM.w},${vent.y2}V${ROOM.y + ROOM.h}`,
            `M${ROOM.x},${ROOM.y + ROOM.h}H${doorX.x1}M${doorX.x2},${ROOM.y + ROOM.h}H${ROOM.x + ROOM.w}`,
            `M${ROOM.x},${ROOM.y}V${win1.y1}M${ROOM.x},${win1.y2}V${win2.y1}M${ROOM.x},${win2.y2}V${ROOM.y + ROOM.h}`,
          ].join('')}
          stroke={ink}
          strokeWidth={2.5}
          strokeLinecap="square"
          fill="none"
        />
        <line x1={120} x2={240} y1={ROOM.y + 5} y2={ROOM.y + 5} stroke={ink} strokeWidth={5} strokeLinecap="round" />
        <text x={180} y={ROOM.y + 22} fontSize={9} fill="var(--text-dim)" textAnchor="middle" fontWeight={500}>
          Tahta
        </text>
        <rect x={156} y={ROOM.y + 30} width={48} height={12} rx={2} fill="none" stroke={ink} strokeOpacity={0.5} strokeWidth={1.2} />
        {seats}
        {windowShape(win1.y1, win1.y2)}
        {windowShape(win2.y1, win2.y2)}
        {door ? (
          <g>
            <line x1={doorX.x2} y1={ROOM.y + ROOM.h} x2={doorX.x2 - 28} y2={ROOM.y + ROOM.h + 22} stroke={openColor} strokeWidth={2.5} strokeLinecap="round" />
            <path d={`M${doorX.x1},${ROOM.y + ROOM.h} A40,40 0 0,0 ${doorX.x2 - 28},${ROOM.y + ROOM.h + 22}`} stroke={openColor} strokeOpacity={0.5} strokeDasharray="3 3" fill="none" />
          </g>
        ) : (
          <line x1={doorX.x1} x2={doorX.x2} y1={ROOM.y + ROOM.h} y2={ROOM.y + ROOM.h} stroke={ink} strokeWidth={1.2} />
        )}
        <text x={(doorX.x1 + doorX.x2) / 2} y={ROOM.y + ROOM.h - 8} fontSize={9} fill="var(--text-dim)" textAnchor="middle" fontWeight={500}>
          Kapı
        </text>
        {/* Kamera görüş alanı */}
        <path
          d={`M${ROOM.x + ROOM.w - 10},${ROOM.y + 10} L${ROOM.x + 150},${ROOM.y + ROOM.h - 6} M${ROOM.x + ROOM.w - 10},${ROOM.y + 10} L${ROOM.x + ROOM.w - 20},${ROOM.y + ROOM.h - 6}`}
          stroke={cameraOnline ? 'var(--accent)' : 'var(--text-faint)'}
          strokeOpacity={0.35}
          strokeDasharray="2 5"
        />
        <g transform={`translate(${ROOM.x + ROOM.w - 20} ${ROOM.y - 6}) scale(0.9)`}>
          <path d={mdiCctv} fill={cameraOnline ? 'var(--text)' : 'var(--text-faint)'} />
        </g>
        {/* Havalandırma fanı: görev oranıyla orantılı hızda döner */}
        <g transform={`translate(${fanC.x} ${fanC.y})`}>
          <g style={spinMs ? { animation: `spin ${spinMs}ms linear infinite`, transformBox: 'fill-box', transformOrigin: 'center' } : undefined}>
            <path d={mdiFan} fill={fanDuty > 0 ? 'var(--accent)' : 'var(--text-faint)'} transform="translate(-13 -13) scale(1.08)" />
          </g>
        </g>
        {/* ESP32 sensör düğümü */}
        <circle
          key={pulseKey}
          cx={esp.x}
          cy={esp.y}
          r={18}
          fill="none"
          stroke="var(--good)"
          strokeWidth={2}
          style={pulseKey ? { animation: 'pulse-ring 0.9s ease-out forwards', transformBox: 'fill-box', transformOrigin: 'center' } : { opacity: 0 }}
        />
        <rect x={esp.x - 14} y={esp.y - 9} width={28} height={18} rx={3} fill="var(--raised)" stroke={sensorOnline ? 'var(--good)' : 'var(--text-faint)'} strokeWidth={1.5} />
        <text x={esp.x} y={esp.y + 3.5} fontSize={8} fill="var(--text)" textAnchor="middle" fontWeight={600}>
          ESP32
        </text>
        {overflow > 0 ? (
          <text x={ROOM.x + 10} y={ROOM.y + ROOM.h - 8} fontSize={11} fill="var(--serious)" fontWeight={600}>
            {`+${overflow} ayakta`}
          </text>
        ) : null}
      </svg>
    </div>
  );
}
