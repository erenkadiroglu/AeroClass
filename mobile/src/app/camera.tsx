import { Stack, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { CameraPreview } from '@/components/CameraPreview';
import { Icon } from '@/components/Icon';
import { MetricChart } from '@/components/MetricChart';
import { Segmented } from '@/components/Segmented';
import { Txt } from '@/components/Txt';
import { cameraChecks, hostOf, type CheckState } from '@/domain/camera';
import { OCCUPANCY_STATE_TEXT, occupancyAgeMs, occupancyFreshness } from '@/domain/occupancy';
import { previewAvailability } from '@/domain/preview';
import { topics } from '@/domain/schema';
import type { Severity } from '@/domain/types';
import { useAppActive } from '@/hooks/useAppActive';
import { useNow } from '@/hooks/useNow';
import { useOccupancy } from '@/hooks/useOccupancy';
import { RANGES, type RangeKey } from '@/hooks/useSeries';
import { sendVisionCommand } from '@/services/runtime';
import { useLive } from '@/store/live';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { ago, num } from '@/utils/format';

/** Komut gönderildikten sonra servisin onayını (status/vision → paused) bekleme süresi */
const CONFIRM_TIMEOUT_MS = 8_000;

const CHECK_ICON: Record<CheckState, string> = {
  ok: 'check-circle',
  wait: 'progress-clock',
  fail: 'alert-circle',
  off: 'minus-circle-outline',
};

const CHECK_LABEL: Record<CheckState, string> = { ok: 'tamam', wait: 'bekleniyor', fail: 'sorun var', off: 'devre dışı' };

function Card({ children, style }: { children: React.ReactNode; style?: object }) {
  const c = useTheme();
  return <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }, style]}>{children}</View>;
}

function Row({ label, value, first }: { label: string; value: string; first?: boolean }) {
  const c = useTheme();
  return (
    <View style={[styles.tr, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
      <Txt variant="small" tone="dim">
        {label}
      </Txt>
      <Txt variant="smallStrong" tabular style={{ flexShrink: 1, textAlign: 'right' }}>
        {value}
      </Txt>
    </View>
  );
}

function LinkRow({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="link" style={({ pressed }) => [styles.link, { borderColor: c.line, opacity: pressed ? 0.7 : 1 }]}>
      <Icon name={icon} size={20} color={c.accent} />
      <Txt variant="bodyStrong" style={{ flex: 1 }}>
        {label}
      </Txt>
      <Icon name="chevron-right" size={20} color={c.textFaint} />
    </Pressable>
  );
}

export default function CameraScreen() {
  const c = useTheme();
  const router = useRouter();
  const now = useNow(1000);
  const occ = useOccupancy();
  const vision = useLive((s) => s.nodes.vision);
  const connection = useLive((s) => s.connection);
  const source = useSettings((s) => s.source);
  const mqtt = useSettings((s) => s.mqtt);

  // Gönderilen ama servisin henüz onaylamadığı tercih (true = duraklat)
  const [pending, setPending] = useState<{ paused: boolean; at: number }>();
  const [error, setError] = useState<string>();
  // Canlı görüntü yalnızca kullanıcı açınca bağlanır (pil, işlemci ve gizlilik için); ekrandan çıkınca kapanır.
  const [previewOpen, setPreviewOpen] = useState(false);
  const [range, setRange] = useState<RangeKey>('30m');
  const appActive = useAppActive();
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
          : 'Servis şu an kapalı. Tercihiniz broker\'da saklandı; servis açıldığında uygulanacak.',
      );
    }
  }, [now, pending, vision?.online]);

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
  // Sayım duraklatılınca ya da servis kapanınca açık görüntü de kapanır.
  useEffect(() => {
    if (!previewReady) setPreviewOpen(false);
  }, [previewReady]);
  const firstProblem = checks.find((x) => x.state === 'fail');

  const shownPaused = pending ? pending.paused : servicePaused;
  const canCommand = connection === 'online';
  const toggle = (counting: boolean) => {
    setError(undefined);
    const paused = !counting;
    if (sendVisionCommand({ paused })) setPending({ paused, at: Date.now() });
    else setError('Komut gönderilemedi: broker bağlantısı yok.');
  };

  const stateSeverity: Severity | undefined = live ? 'good' : occ.state === 'paused' || occ.state === 'waiting' ? undefined : 'warning';
  const stateColor = stateSeverity ? c.status[stateSeverity] : c.textDim;
  const checkColor = (s: CheckState) => (s === 'ok' ? c.status.good : s === 'fail' ? c.status.critical : s === 'wait' ? c.status.warning : c.textFaint);

  const roi = vision?.roi === undefined ? '—' : vision.roi ? 'Çizilmiş (yalnızca bu alan)' : 'Tüm görüntü';

  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={styles.pad}>
      <Stack.Screen options={{ title: 'Kişi sayımı' }} />
      <Txt tone="dim" style={{ marginBottom: space.md }}>
        Tapo C200 kamera ve YOLO ile anonim kişi sayısı. Görüntü bilgisayarda işlenir, yalnızca sayı gönderilir.
      </Txt>

      {source === 'simulation' ? (
        <View style={[styles.note, { backgroundColor: c.raised }]}>
          <Icon name="flask-outline" size={18} color={c.textDim} />
          <Txt variant="small" tone="dim" style={{ flex: 1 }}>
            Simülasyon modundasınız; değerler örnektir. Gerçek kamera için Ayarlar › Veri kaynağı › Canlı (MQTT).
          </Txt>
        </View>
      ) : null}

      {/* Özet */}
      <Card>
        <View style={styles.heroTop}>
          <Icon name={live ? 'cctv' : occ.state === 'paused' ? 'pause-circle-outline' : 'cctv-off'} size={22} color={stateColor} />
          <Txt variant="smallStrong" color={stateColor}>
            {OCCUPANCY_STATE_TEXT[occ.state]}
          </Txt>
          {/* "Canlı" zaten yazıyorsa tekrarlama; yalnızca son veri gecikince "12 sn önce" göster */}
          {o && occ.state !== 'paused' && !(live && freshness === 'canlı') ? (
            <Txt variant="small" tone="faint" style={{ marginLeft: 'auto' }}>
              {freshness}
            </Txt>
          ) : null}
        </View>
        <View style={styles.heroNum} accessible accessibilityLabel={live ? `Odada ${occ.people} kişi` : 'Kişi sayısı bilinmiyor'}>
          <Txt variant="display" tabular>
            {live ? num(occ.people ?? 0) : '—'}
          </Txt>
          <Txt variant="title" tone="dim">
            {' '}
            kişi
          </Txt>
        </View>
        <Txt variant="small" tone="dim" style={{ marginTop: space.sm }}>
          {live
            ? 'Anlık sayı; tek karelik titremeler süzülür'
            : occ.state === 'paused'
              ? 'Kamera görüntüsü işlenmiyor, kişi sayısı gönderilmiyor. Açmak için aşağıdaki anahtarı kullanın.'
              : firstProblem
                ? firstProblem.detail
                : 'Kişi sayısı geldiğinde burada görünecek.'}
        </Txt>
        {live && occ.lowLight ? (
          <View style={[styles.note, { backgroundColor: c.statusSoft.warning, marginTop: space.md, marginBottom: 0 }]}>
            <Icon name="weather-night" size={18} color={c.status.warning} />
            <Txt variant="small" style={{ flex: 1 }}>
              Işık az; kamera gece görüşünde. Sayı güvenilir olmayabilir.
            </Txt>
          </View>
        ) : null}
      </Card>

      {/* Kişi sayısının zaman içindeki değişimi (ayrı ekrana gitmeden) */}
      <Txt variant="heading" style={styles.h}>
        Kişi sayısı grafiği
      </Txt>
      <Txt variant="small" tone="dim" style={{ marginTop: -space.xs, marginBottom: space.md }}>
        Sınıftaki kişi sayısının zaman içindeki değişimi
      </Txt>
      <View style={{ marginBottom: space.md }}>
        <Segmented accessibilityLabel="Zaman aralığı" value={range} onChange={setRange} options={RANGES.map(({ value, label }) => ({ value, label }))} />
      </View>
      <MetricChart metric="people" range={range} height={200} bare />

      {/* Canlı görüntü (yalnızca yerel ağ) */}
      <Txt variant="heading" style={styles.h}>
        Canlı görüntü
      </Txt>
      <Card>
        {preview.kind !== 'ready' ? (
          <View style={styles.previewNote}>
            <Icon name={preview.kind === 'paused' ? 'pause-circle-outline' : 'cctv-off'} size={22} color={c.textDim} />
            <Txt variant="small" tone="dim" style={{ flex: 1 }}>
              {preview.reason}
            </Txt>
          </View>
        ) : previewOpen ? (
          <View style={{ gap: space.md }}>
            {appActive ? <CameraPreview viewUrl={preview.viewUrl} host={preview.host} allowFullscreen /> : null}
            <View style={styles.previewBar}>
              <Txt variant="micro" tone="faint" style={{ flex: 1 }}>
                Yerel ağdan doğrudan · {preview.host} · kaydedilmez
              </Txt>
              <Pressable
                onPress={() => setPreviewOpen(false)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.smallBtn, { borderColor: c.line, opacity: pressed ? 0.7 : 1 }]}
              >
                <Icon name="close" size={16} color={c.text} />
                <Txt variant="smallStrong">Kapat</Txt>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={{ gap: space.md }}>
            <Pressable
              onPress={() => setPreviewOpen(true)}
              accessibilityRole="button"
              accessibilityHint="Sınıftaki kameranın görüntüsünü kişi kutularıyla birlikte gösterir"
              style={({ pressed }) => [styles.openBtn, { backgroundColor: c.accent, opacity: pressed ? 0.8 : 1 }]}
            >
              <Icon name="cctv" size={20} color={c.bg} />
              <Txt variant="bodyStrong" color={c.bg}>
                Canlı görüntüyü aç
              </Txt>
            </Pressable>
            <Txt variant="small" tone="dim">
              Kamera görüntüsü, modelin bulduğu kişiler kutu içinde olacak şekilde gösterilir. Görüntü buluta gitmez;
              telefon sınıftaki bilgisayarla aynı Wi-Fi ağındayken açılır.
            </Txt>
          </View>
        )}
      </Card>

      {/* Kontrol */}
      <Txt variant="heading" style={styles.h}>
        Sayım
      </Txt>
      <Card>
        <View style={styles.switchRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt variant="bodyStrong">Kamera ile kişi sayımı</Txt>
            <Txt variant="small" tone="dim">
              {shownPaused
                ? 'Kapalı: görüntü işlenmez, sayı gönderilmez.'
                : 'Açık: görüntü bilgisayarda işlenir, yalnızca kişi sayısı gönderilir.'}
            </Txt>
          </View>
          {pending ? <ActivityIndicator color={c.accent} /> : null}
          <Switch
            value={!shownPaused}
            onValueChange={toggle}
            disabled={!canCommand || !!pending}
            trackColor={{ true: c.accent, false: c.line }}
            thumbColor={c.surface}
            accessibilityLabel="Kamera ile kişi sayımı"
            accessibilityHint={canCommand ? 'Sayımı açar veya duraklatır' : 'Broker bağlantısı yokken değiştirilemez'}
          />
        </View>
        {pending ? (
          <Txt variant="small" tone="dim" style={{ marginTop: space.sm }}>
            Servisin onayı bekleniyor…
          </Txt>
        ) : null}
        {error ? (
          <Txt variant="small" color={c.status.warning} style={{ marginTop: space.sm }}>
            {error}
          </Txt>
        ) : null}
        {!canCommand ? (
          <Txt variant="small" tone="faint" style={{ marginTop: space.sm }}>
            Değiştirmek için broker bağlantısı gerekli.
          </Txt>
        ) : null}
        <Txt variant="micro" tone="faint" style={{ marginTop: space.md }}>
          Tercih broker'da saklanır; bilgisayar yeniden başlasa da korunur. Sınav, görüşme gibi durumlarda sayımı
          buradan duraklatabilirsiniz.
        </Txt>
      </Card>

      {/* Teşhis */}
      <Txt variant="heading" style={styles.h}>
        Bağlantı durumu
      </Txt>
      <Card style={{ paddingVertical: space.sm }}>
        {checks.map((x, i) => (
          <View
            key={x.id}
            style={[styles.check, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}
            accessible
            accessibilityLabel={`${x.title}: ${CHECK_LABEL[x.state]}. ${x.detail}`}
          >
            <Icon name={CHECK_ICON[x.state]} size={22} color={checkColor(x.state)} />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt variant="bodyStrong" tone={x.state === 'off' ? 'faint' : undefined}>
                {x.title}
              </Txt>
              <Txt variant="small" tone={x.state === 'fail' ? undefined : 'dim'} color={x.state === 'fail' ? c.status.critical : undefined}>
                {x.detail}
              </Txt>
            </View>
          </View>
        ))}
      </Card>

      {/* Ayrıntılar */}
      <Txt variant="heading" style={styles.h}>
        Ölçüm ayrıntıları
      </Txt>
      <View style={[styles.table, { borderColor: c.line, backgroundColor: c.surface }]}>
        <Row first label="Model" value={vision?.fw ?? '—'} />
        <Row label="İşlem hızı" value={live && o?.fps !== undefined ? `${num(o.fps, 1)} kare/sn` : '—'} />
        <Row label="Tespit güveni" value={live && o?.confidence !== undefined ? `%${num(o.confidence * 100)}` : '—'} />
        <Row label="Görüntü" value={!live ? '—' : occ.lowLight ? 'Az ışık / gece görüşü' : 'Normal'} />
        <Row label="Sayım alanı" value={roi} />
        <Row label="Kamera" value={o?.source ?? '—'} />
        <Row label="Konu" value={topics(mqtt.prefix, mqtt.roomId).occupancy} />
      </View>

      <View style={{ gap: space.sm, marginTop: space.lg }}>
        {checks[0]?.state !== 'ok' ? <LinkRow icon="lan-connect" label="Bağlantı ayarları" onPress={() => router.navigate('/settings')} /> : null}
        <LinkRow icon="face-recognition" label="Kamera analizi: durum, ifade, yorgunluk" onPress={() => router.push('/camera-analysis')} />
      </View>

      {/* Gizlilik */}
      <View style={[styles.privacy, { borderColor: c.line }]}>
        <Icon name="shield-lock-outline" size={22} color={c.accent} />
        <View style={{ flex: 1, gap: 4 }}>
          <Txt variant="smallStrong">Gizlilik</Txt>
          <Txt variant="small" tone="dim">
            Kamera görüntüsü buluta (broker'a) hiç gönderilmez ve hiçbir yerde kaydedilmez. Görüntü sınıftaki bilgisayarda
            anlık işlenir; internete yalnızca anonim kişi sayısı çıkar. Canlı görüntü yalnızca okulun yerel ağında, erişim
            anahtarıyla ve siz açtığınızda gösterilir. Sayımı duraklatmak görüntüyü de kapatır.
          </Txt>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pad: { padding: space.lg, paddingBottom: space.xxl * 2 },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.lg },
  note: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.md, marginBottom: space.lg },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  heroNum: { flexDirection: 'row', alignItems: 'baseline', marginTop: space.sm },
  h: { marginTop: space.xl, marginBottom: space.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  check: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingVertical: space.md },
  table: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  tr: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingHorizontal: space.md, paddingVertical: space.sm },
  link: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, minHeight: 48, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  previewNote: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  previewBar: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  openBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, minHeight: 48, borderRadius: radius.md },
  smallBtn: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md, minHeight: 36, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  privacy: { flexDirection: 'row', gap: space.md, marginTop: space.xl, padding: space.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
});
