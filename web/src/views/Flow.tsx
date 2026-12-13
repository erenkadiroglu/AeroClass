import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';

import { hostOf } from '@/domain/camera';
import type { Channel, FlowMessage } from '@/domain/types';
import type { NodeSummary } from '@/domain/nodes';
import { useNodes } from '@/hooks/useNodes';
import { useNow } from '@/hooks/useNow';
import { useLive, type ChannelStats } from '@/store/live';
import { ago, bytes, clock, duration, num } from '@/utils/format';

import { Icon } from '~/components/Icon';
import { ConnectionBadge } from '~/components/ui';
import { useSettings } from '~/store/settings';

type Pt = [number, number];

const VB_W = 720;
const VB_H = 250;
/** Solda üç ESP32 düğümü ortak bir hatla broker'a bağlanır; sağda kamera → kişi sayımı zinciri. */
const NODE_ROWS = [10, 70, 130];
const NODE_BOX = { x: 10, w: 200, h: 50 };
const BUS_X = 235;
const NODE = {
  camera: { x: 510, y: 10, w: 200, h: 54 },
  vision: { x: 510, y: 120, w: 200, h: 54 },
  broker: { x: 260, y: 65, w: 200, h: 54 },
  app: { x: 260, y: 186, w: 200, h: 54 },
};

const nodeChain = (y: number): Pt[] => [
  [NODE_BOX.x + NODE_BOX.w, y + NODE_BOX.h / 2],
  [BUS_X, y + NODE_BOX.h / 2],
  [BUS_X, 92],
  [260, 92],
  [360, 119],
  [360, 186],
];

const CHAINS: Record<'occupancy' | 'command', Pt[]> = {
  occupancy: [
    [610, 64],
    [610, 120],
    [510, 147],
    [460, 92],
    [360, 119],
    [360, 186],
  ],
  // Panelden görüntü işleme servisine giden komut (sayımı duraklat / sürdür)
  command: [
    [390, 186],
    [390, 119],
    [460, 105],
    [510, 160],
  ],
};

const CHANNEL_LABEL: Record<Channel, string> = { telemetry: 'Ölçümler', occupancy: 'Kişi sayımı', status: 'Cihaz durumu', event: 'Olay / özet', command: 'Komut' };
const CHANNEL_ICON: Record<Channel, string> = { telemetry: 'chip', occupancy: 'cctv', status: 'lan-connect', event: 'bell-outline', command: 'console-line' };

const rate = (s: ChannelStats, now: number) => s.recent.filter((t) => now - t < 10_000).length / 10;
const pathOf = (pts: Pt[]) => pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x},${y}`).join('');

/** Her yeni mesajda zincir boyunca bir kez akan nokta. */
function Packet({ chain, trigger, color }: { chain: Pt[]; trigger: number; color: string }) {
  const ref = useRef<SVGAnimateMotionElement>(null);
  // SMIL zaman referansı (`id.begin`) yalnızca harf ve rakam içeren kimliklerle çalışır.
  const id = `pk${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  useEffect(() => {
    if (trigger && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) ref.current?.beginElement();
  }, [trigger]);
  return (
    <circle r={5} fill={color} opacity={0}>
      <animateMotion id={id} ref={ref} dur="1.1s" begin="indefinite" path={pathOf(chain)} fill="freeze" />
      <animate attributeName="opacity" values="1;1;0" keyTimes="0;0.85;1" dur="1.1s" begin={`${id}.begin`} fill="freeze" />
    </circle>
  );
}

function FlowDiagram() {
  const now = useNow(1000);
  const stats = useLive((s) => s.stats);
  const nodes = useLive((s) => s.nodes);
  const sensorNodes = useNodes();
  const connection = useLive((s) => s.connection);
  const occupancy = useLive((s) => s.occupancy);
  const source = useSettings((s) => s.source);
  const url = useSettings((s) => s.mqtt.url);
  // Yalnız eski tek düğümlü (v1) cihaz varsa ortadaki satıra yerleşir.
  const rows = sensorNodes.length === 1 ? [NODE_ROWS[1]!] : NODE_ROWS;
  const placed = sensorNodes.slice(0, 3).map((n, i) => ({ n, y: rows[i]! }));
  const onlineCount = sensorNodes.filter((n) => n.state === 'online').length;
  const visOn = !!nodes.vision?.online;
  // Kamera durumu servisten gelir; eski servis sürümleri bu alanı göndermez (o zaman nötr gösterilir).
  const cam = visOn ? nodes.vision?.camera : undefined;
  const camOn = cam === undefined ? undefined : cam === 'ok';
  const tele = stats.telemetry;
  const occ = stats.occupancy;
  const cmd = stats.command;

  const nodeSub = (n: NodeSummary) => {
    if (n.state === 'waiting') return 'Bekleniyor';
    if (n.state === 'offline') return `Bağlantı yok${n.receivedAt ? ` · ${ago(n.receivedAt, now)}` : ''}`;
    const rssi = n.telemetry?.rssi;
    return `${ago(n.receivedAt, now)}${rssi !== undefined ? ` · ${num(rssi)} dBm` : ''}`;
  };

  const box = (key: string, n: { x: number; y: number; w: number; h: number }, title: string, sub: string, online?: boolean) => {
    const stroke = online === undefined ? 'var(--line)' : online ? 'var(--good)' : 'var(--critical)';
    return (
      <g key={key}>
        <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={10} fill="var(--raised)" stroke={stroke} strokeWidth={online === undefined ? 1 : 1.6} />
        {online !== undefined ? <circle cx={n.x + 16} cy={n.y + 20} r={4} fill={stroke} /> : null}
        <text x={n.x + (online !== undefined ? 28 : 14)} y={n.y + 24} fontSize={14} fill="var(--text)" fontWeight={600}>
          {title}
        </text>
        <text x={n.x + 14} y={n.y + 43} fontSize={11} fill="var(--text-dim)">
          {sub}
        </text>
      </g>
    );
  };

  const edge = (pts: Pt[], dashed = false, color = 'var(--text-faint)') => (
    <path key={pathOf(pts)} d={pathOf(pts)} stroke={color} strokeWidth={1.5} strokeDasharray={dashed ? '5 5' : undefined} fill="none" />
  );

  return (
    <div className="card" style={{ padding: 12 }}>
      <svg
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        width="100%"
        role="img"
        aria-label={`Veri akışı. ${sensorNodes.length} sensör düğümünden ${onlineCount} tanesi çevrimiçi, görüntü işleme ${visOn ? 'çevrimiçi' : 'çevrimdışı'}${camOn === false ? ', kamera görüntüsü yok' : ''}, broker ${connection === 'online' ? 'bağlı' : 'bağlı değil'}.`}
        style={{ display: 'block' }}
      >
        {placed.map(({ y }) => edge(nodeChain(y).slice(0, 2)))}
        {placed.length
          ? edge([
              [BUS_X, placed[0]!.y + NODE_BOX.h / 2],
              [BUS_X, Math.max(92, placed.at(-1)!.y + NODE_BOX.h / 2)],
            ])
          : null}
        {edge(nodeChain(0).slice(2, 4))}
        {edge(nodeChain(0).slice(4, 6))}
        {edge(CHAINS.occupancy.slice(0, 2))}
        {edge(CHAINS.occupancy.slice(2, 4))}
        {edge(CHAINS.command.slice(0, 2), true, 'var(--accent)')}
        {edge(CHAINS.command.slice(2, 4), true, 'var(--accent)')}
        {placed.map(({ n, y }) =>
          box(n.id, { ...NODE_BOX, y }, n.def ? `ESP32 · ${n.label}` : n.label, nodeSub(n), n.state === 'waiting' ? undefined : n.state === 'online'),
        )}
        {box('camera', NODE.camera, 'Tapo C200 kamera', cam === 'no_signal' ? 'Görüntü gelmiyor' : cam === 'connecting' ? 'Bağlanılıyor…' : 'RTSP, yerel ağ', camOn)}
        {box(
          'vision',
          NODE.vision,
          'Kişi sayımı (YOLO)',
          !visOn
            ? 'Veri yok'
            : nodes.vision?.paused
              ? 'Duraklatıldı (panelden)'
              : camOn === false
                ? 'Çalışıyor, kamera bekleniyor'
                : `${occupancy?.fps ? `${num(occupancy.fps, 1)} kare/sn, ` : ''}${ago(occ.lastTs, now)}`,
          visOn,
        )}
        {box('broker', NODE.broker, 'MQTT broker', source === 'simulation' ? 'Simülasyon (tarayıcı içi)' : hostOf(url), connection === 'online')}
        {box('app', NODE.app, 'AeroClass web paneli', `${num(tele.count + occ.count + stats.status.count)} mesaj alındı, ${num(cmd.count)} komut`)}
        {placed.map(({ n, y }) => (
          <Packet key={n.id} chain={nodeChain(y)} trigger={n.receivedAt ?? 0} color="var(--chalk)" />
        ))}
        <Packet chain={CHAINS.occupancy} trigger={occ.count} color="var(--chalk)" />
        <Packet chain={CHAINS.command} trigger={cmd.count} color="var(--accent)" />
      </svg>
    </div>
  );
}

function pretty(payload: string) {
  try {
    return JSON.stringify(JSON.parse(payload), null, 2);
  } catch {
    return payload;
  }
}

const MessageRow = memo(function MessageRow({ m }: { m: FlowMessage }) {
  const [open, setOpen] = useState(false);
  const out = m.direction === 'out';
  return (
    <button
      className="list-row"
      onClick={() => setOpen((o) => !o)}
      aria-expanded={open}
      style={{ display: 'block', width: '100%', textAlign: 'left', border: 0, background: 'none', padding: '10px 18px' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Icon name={out ? 'arrow-up-thin' : 'arrow-down-thin'} size={18} color={out ? 'var(--accent)' : 'var(--text-dim)'} />
        <span className="t-micro dim tabular" style={{ width: 58 }}>
          {clock(m.ts)}
        </span>
        <Icon name={CHANNEL_ICON[m.channel]} size={15} color="var(--text-dim)" />
        <span className="t-small strong" style={{ flexShrink: 0 }}>
          {m.title ?? CHANNEL_LABEL[m.channel]}
          {out ? ' (gönderildi)' : ''}
        </span>
        <span className="t-small dim" style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={m.detail}>
          {m.detail ?? ''}
        </span>
        <span className="t-micro faint" style={{ flexShrink: 1, minWidth: 0, maxWidth: '40%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={m.topic}>
          {m.topic}
        </span>
        {!m.valid ? (
          <span className="t-micro" style={{ color: 'var(--critical)' }}>
            Şemaya uymuyor
          </span>
        ) : (
          <span className="t-micro faint tabular">{m.bytes} B</span>
        )}
      </div>
      <pre
        className="mono dim"
        style={{ margin: '4px 0 0 28px', whiteSpace: open ? 'pre-wrap' : 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', wordBreak: 'break-all' }}
      >
        {open ? pretty(m.payload) : m.payload}
      </pre>
    </button>
  );
});

type Filter = 'all' | Channel;
const FILTERS: Filter[] = ['all', 'telemetry', 'occupancy', 'status', 'event', 'command'];

export function Flow() {
  const now = useNow(1000);
  const [filter, setFilter] = useState<Filter>('all');
  const messages = useLive((s) => s.messages);
  const stats = useLive((s) => s.stats);
  const paused = useLive((s) => s.paused);
  const setPaused = useLive((s) => s.setPaused);
  const since = useLive((s) => s.connectedSince);

  const data = useMemo(() => (filter === 'all' ? messages : messages.filter((m) => m.channel === filter)), [messages, filter]);
  const all = Object.values(stats);
  const total = all.reduce((s, x) => s + x.count, 0);
  const totalBytes = all.reduce((s, x) => s + x.bytes, 0);
  const invalid = all.reduce((s, x) => s + x.invalid, 0);
  const perSec = all.reduce((s, x) => s + rate(x, now), 0);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="t-title">Veri akışı</h1>
          <div className="dim">Cihazlardan gelen her MQTT mesajı gerçek zamanlı</div>
        </div>
        <ConnectionBadge />
      </header>

      <FlowDiagram />

      <div className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, marginTop: 16 }}>
        {[
          ['Mesaj/sn', num(perSec, 1)],
          ['Toplam', num(total)],
          ['Veri', bytes(totalBytes)],
          ['Süre', since ? duration((now - since) / 1000) : '—'],
        ].map(([label, value]) => (
          <div key={label}>
            <div className="t-micro dim">{label}</div>
            <div className="t-value tabular">{value}</div>
          </div>
        ))}
      </div>
      {invalid > 0 ? (
        <p className="t-small" style={{ color: 'var(--serious)' }}>
          {invalid} mesaj veri sözleşmesine uymadığı için yok sayıldı. Ayrıntı için mesaja tıklayın.
        </p>
      ) : null}

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '28px 0 12px', flexWrap: 'wrap' }}>
        <h2 className="t-heading" style={{ flex: 1 }}>
          Mesaj günlüğü
        </h2>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {FILTERS.map((f) => (
            <button key={f} className={`btn small${f === filter ? ' primary' : ''}`} onClick={() => setFilter(f)} aria-pressed={f === filter}>
              {f === 'all' ? 'Tümü' : CHANNEL_LABEL[f]}
            </button>
          ))}
        </div>
        <button className="btn small" onClick={() => setPaused(!paused)}>
          <Icon name={paused ? 'play' : 'pause'} size={16} />
          {paused ? 'Sürdür' : 'Duraklat'}
        </button>
      </div>
      <div className="card flush flow-log" tabIndex={0} aria-label="Mesaj günlüğü (kaydırılabilir)">
        {data.length ? (
          data.slice(0, 120).map((m) => <MessageRow key={m.id} m={m} />)
        ) : (
          <div className="t-small faint" style={{ padding: 18 }}>
            Henüz mesaj yok. Bağlantı kurulduğunda mesajlar burada akacak.
          </div>
        )}
      </div>
    </div>
  );
}
