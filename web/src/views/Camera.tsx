import { useEffect, useState } from 'react';

import { cameraChecks, hostOf, type CheckState } from '@/domain/camera';
import { OCCUPANCY_STATE_TEXT, occupancyAgeMs, occupancyFreshness } from '@/domain/occupancy';
import { previewAvailability } from '@/domain/preview';
import { topics } from '@/domain/schema';
import { useNow } from '@/hooks/useNow';
import { useOccupancy } from '@/hooks/useOccupancy';
import { RANGES, type RangeKey } from '@/hooks/useSeries';
import { useLive } from '@/store/live';
import { ago, num } from '@/utils/format';

import { CameraPreview } from '~/components/CameraPreview';
import { Icon } from '~/components/Icon';
import { ConnectionBadge, Section, Segmented } from '~/components/ui';
import { sendVisionCommand } from '~/services/runtime';
import { useSettings } from '~/store/settings';

import { MetricChart } from './Trends';

/** Komut gönderildikten sonra servisin onayını (status/vision → paused) bekleme süresi */
const CONFIRM_TIMEOUT_MS = 8_000;

const CHECK_ICON: Record<CheckState, string> = { ok: 'check-circle', wait: 'progress-clock', fail: 'alert-circle', off: 'minus-circle-outline' };
const CHECK_COLOR: Record<CheckState, string> = { ok: 'var(--good)', wait: 'var(--warning)', fail: 'var(--critical)', off: 'var(--text-faint)' };
const CHECK_LABEL: Record<CheckState, string> = { ok: 'tamam', wait: 'bekleniyor', fail: 'sorun var', off: 'devre dışı' };

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="list-row kv">
      <span className="t-small dim">{label}</span>
      <span className="t-small strong tabular">{value}</span>
    </div>
  );
}

/** Sayımı açma / duraklatma. Ekran, komutu değil servisin `status/vision` ile verdiği onayı gösterir. */
export function useVisionToggle() {
  const now = useNow(1000);
  const vision = useLive((s) => s.nodes.vision);
  const connection = useLive((s) => s.connection);
  const [pending, setPending] = useState<{ paused: boolean; at: number }>();
  const [error, setError] = useState<string>();
  const servicePaused = !!vision?.paused;

  useEffect(() => {
    if (pending && servicePaused === pending.paused) setPending(undefined);
  }, [pending, servicePaused]);
  useEffect(() => {
    if (pending && now - pending.at > CONFIRM_TIMEOUT_MS) {
      setPending(undefined);
      setError(
        vision?.online
          ? 'Servisten onay gelmedi. Servis güncel sürüm mü? Bilgisayardaki servisi yeniden başlatıp tekrar deneyin.'
          : "Servis şu an kapalı. Tercihiniz broker'da saklandı; servis açıldığında uygulanacak.",
      );
    }
  }, [now, pending, vision?.online]);

  const toggle = (counting: boolean) => {
    setError(undefined);
    const paused = !counting;
    if (sendVisionCommand({ paused })) setPending({ paused, at: Date.now() });
    else setError('Komut gönderilemedi: broker bağlantısı yok.');
  };

  return { paused: pending ? pending.paused : servicePaused, pending: !!pending, error, canCommand: connection === 'online', toggle };
}

export function CountingSwitch() {
  const v = useVisionToggle();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <span style={{ flex: 1 }}>
          <span className="strong">Kamera ile kişi sayımı</span>
          <br />
          <span className="t-small dim">
            {v.paused ? 'Kapalı: görüntü işlenmez, sayı gönderilmez.' : 'Açık: görüntü bilgisayarda işlenir, yalnızca kişi sayısı gönderilir.'}
          </span>
        </span>
        {v.pending ? <span className="spinner" aria-label="Onay bekleniyor" /> : null}
        <input
          type="checkbox"
          className="switch"
          aria-label="Kamera ile kişi sayımı"
          checked={!v.paused}
          disabled={!v.canCommand || v.pending}
          onChange={(e) => v.toggle(e.target.checked)}
        />
      </label>
      {v.pending ? <span className="t-small dim">Servisin onayı bekleniyor…</span> : null}
      {v.error ? (
        <span className="t-small" style={{ color: 'var(--warning)' }}>
          {v.error}
        </span>
      ) : null}
      {!v.canCommand ? <span className="t-small faint">Değiştirmek için broker bağlantısı gerekli.</span> : null}
    </div>
  );
}

/**
 * Kişi sayımı ve kamera (mobildeki `camera` ekranı): anlık sayı, canlı görüntü, sayımı duraklatma,
 * uçtan uca bağlantı teşhisi ve ölçüm ayrıntıları.
 */
export function Camera() {
  const now = useNow(1000);
  const occ = useOccupancy();
  const vision = useLive((s) => s.nodes.vision);
  const connection = useLive((s) => s.connection);
  const source = useSettings((s) => s.source);
  const mqtt = useSettings((s) => s.mqtt);
  // Canlı görüntü yalnızca kullanıcı açınca bağlanır; sayfadan çıkınca kapanır.
  const [previewOpen, setPreviewOpen] = useState(false);
  const [range, setRange] = useState<RangeKey>('30m');

  const o = occ.occupancy;
  const live = occ.state === 'live';
  const freshness = o ? occupancyFreshness(o, now, ago) : '';
  const checks = cameraChecks({
    source,
    connection,
    brokerHost: hostOf(mqtt.url),
    vision,
    view: occ,
    lastAgeS: o ? occupancyAgeMs(o, now) / 1000 : undefined,
  });
  const preview = previewAvailability({ source, connection, vision, view: occ });
  const previewReady = preview.kind === 'ready';
  useEffect(() => {
    if (!previewReady) setPreviewOpen(false);
  }, [previewReady]);
  const firstProblem = checks.find((x) => x.state === 'fail');

  const stateColor = live ? 'var(--good)' : occ.state === 'paused' || occ.state === 'waiting' ? 'var(--text-dim)' : 'var(--warning)';
  const roi = vision?.roi === undefined ? '—' : vision.roi ? 'Çizilmiş (yalnızca bu alan)' : 'Tüm görüntü';

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="t-title">Kişi sayımı</h1>
          <div className="dim">Tapo C200 kamera ve YOLO ile anonim kişi sayısı</div>
        </div>
        <ConnectionBadge />
      </header>

      {source === 'simulation' ? (
        <div className="note" style={{ marginBottom: 20 }}>
          <Icon name="flask-outline" size={18} color="var(--text-dim)" />
          <span className="t-small dim">Simülasyon modundasınız; değerler örnektir. Gerçek kamera için Ayarlar › Veri kaynağı › Canlı (MQTT).</span>
        </div>
      ) : null}

      <div className="grid dash-top" style={{ alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Icon name={live ? 'cctv' : occ.state === 'paused' ? 'pause-circle-outline' : 'cctv-off'} size={22} color={stateColor} />
              <span className="t-small strong" style={{ color: stateColor }}>
                {OCCUPANCY_STATE_TEXT[occ.state]}
              </span>
              {o && occ.state !== 'paused' && !(live && freshness === 'canlı') ? (
                <span className="t-small faint" style={{ marginLeft: 'auto' }}>
                  {freshness}
                </span>
              ) : null}
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 8 }} aria-label={live ? `Odada ${occ.people} kişi` : 'Kişi sayısı bilinmiyor'}>
              <span className="t-display tabular">{live ? num(occ.people ?? 0) : '—'}</span>
              <span className="t-title dim">kişi</span>
            </div>
            <p className="t-small dim" style={{ margin: '10px 0 0' }}>
              {live
                ? 'Anlık sayı; tek karelik titremeler süzülür'
                : occ.state === 'paused'
                  ? 'Kamera görüntüsü işlenmiyor, kişi sayısı gönderilmiyor. Açmak için aşağıdaki anahtarı kullanın.'
                  : firstProblem
                    ? firstProblem.detail
                    : 'Kişi sayısı geldiğinde burada görünecek.'}
            </p>
            {live && occ.lowLight ? (
              <div className="note warn" style={{ marginTop: 12 }}>
                <Icon name="weather-night" size={18} color="var(--warning)" />
                <span className="t-small">Işık az; kamera gece görüşünde. Sayı güvenilir olmayabilir.</span>
              </div>
            ) : null}
          </div>

          <Section
            title="Kişi sayısı grafiği"
            hint="Sınıftaki kişi sayısının zaman içindeki değişimi; altta en düşük, ortalama ve en yüksek"
            right={<Segmented label="Zaman aralığı" value={range} onChange={setRange} options={RANGES.map(({ value, label }) => ({ value, label }))} />}
          >
            <MetricChart metric="people" range={range} height={220} link={false} bare />
          </Section>

          <Section title="Canlı görüntü" hint="Görüntü buluta gitmez; yalnızca sınıftaki yerel ağdan, siz açtığınızda gösterilir">
            <div className="card">
              {preview.kind !== 'ready' ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <Icon name={preview.kind === 'paused' ? 'pause-circle-outline' : 'cctv-off'} size={22} color="var(--text-dim)" />
                  <span className="t-small dim">{preview.reason}</span>
                </div>
              ) : previewOpen ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <CameraPreview viewUrl={preview.viewUrl} host={preview.host} />
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="t-micro faint" style={{ flex: 1 }}>
                      Yerel ağdan doğrudan · {preview.host} · kaydedilmez
                    </span>
                    <button className="btn small" onClick={() => setPreviewOpen(false)}>
                      <Icon name="close" size={16} /> Kapat
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                  <button className="btn primary" onClick={() => setPreviewOpen(true)}>
                    <Icon name="cctv" size={18} /> Canlı görüntüyü aç
                  </button>
                  <span className="t-small dim" style={{ flex: 1, minWidth: 240 }}>
                    Modelin bulduğu kişiler kutu içinde gösterilir. Bu cihaz sınıftaki bilgisayarla aynı ağda olmalıdır.
                  </span>
                </div>
              )}
            </div>
          </Section>

          <Section title="Sayım">
            <div className="card">
              <CountingSwitch />
              <p className="t-micro faint" style={{ margin: '12px 0 0' }}>
                Tercih broker'da saklanır; bilgisayar yeniden başlasa da korunur. Sınav, görüşme gibi durumlarda sayımı buradan duraklatabilirsiniz.
              </p>
            </div>
          </Section>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          <Section title="Bağlantı durumu" hint="Zincir yukarıdan aşağı okunur; ilk sorunlu halka arızanın kaynağıdır">
            <div className="card flush">
              {checks.map((x) => (
                <div key={x.id} className="list-row" style={{ display: 'flex', gap: 12, padding: '14px 18px' }} aria-label={`${x.title}: ${CHECK_LABEL[x.state]}. ${x.detail}`}>
                  <Icon name={CHECK_ICON[x.state]} size={22} color={CHECK_COLOR[x.state]} />
                  <div style={{ flex: 1 }}>
                    <div className={`strong${x.state === 'off' ? ' faint' : ''}`}>{x.title}</div>
                    <div className="t-small" style={{ color: x.state === 'fail' ? 'var(--critical)' : 'var(--text-dim)' }}>
                      {x.detail}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Ölçüm ayrıntıları">
            <div className="card" style={{ paddingTop: 4, paddingBottom: 4 }}>
              <Row label="Model" value={vision?.fw ?? '—'} />
              <Row label="İşlem hızı" value={live && o?.fps !== undefined ? `${num(o.fps, 1)} kare/sn` : '—'} />
              <Row label="Tespit güveni" value={live && o?.confidence !== undefined ? `%${num(o.confidence * 100)}` : '—'} />
              <Row label="Görüntü" value={!live ? '—' : occ.lowLight ? 'Az ışık / gece görüşü' : 'Normal'} />
              <Row label="Sayım alanı" value={roi} />
              <Row label="Kamera" value={o?.source ?? '—'} />
              <Row label="Konu" value={topics(mqtt.prefix, mqtt.roomId).occupancy} />
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {checks[0]?.state !== 'ok' ? (
                <a className="btn small" href="#/ayarlar">
                  <Icon name="lan-connect" size={16} /> Bağlantı ayarları
                </a>
              ) : null}
            </div>
          </Section>

          <div className="card" style={{ display: 'flex', gap: 14, background: 'var(--accent-soft)', borderColor: 'transparent', boxShadow: 'none' }}>
            <Icon name="shield-lock-outline" size={22} color="var(--accent)" />
            <div>
              <div className="t-small strong">Gizlilik</div>
              <div className="t-small dim">
                Kamera görüntüsü buluta (broker'a) hiç gönderilmez ve hiçbir yerde kaydedilmez. Görüntü sınıftaki bilgisayarda anlık işlenir; internete
                yalnızca anonim kişi sayısı çıkar. Canlı görüntü yalnızca okulun yerel ağında, erişim anahtarıyla ve siz açtığınızda gösterilir. Sayımı
                duraklatmak görüntüyü de kapatır.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
