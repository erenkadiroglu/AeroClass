import Constants from 'expo-constants';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, TextInput, View } from 'react-native';

import { connectionLabel } from '@/components/ConnectionBadge';
import { Icon } from '@/components/Icon';
import { Screen } from '@/components/Screen';
import { Section } from '@/components/Section';
import { Segmented } from '@/components/Segmented';
import { Txt } from '@/components/Txt';
import { OCCUPANCY_STATE_TEXT } from '@/domain/occupancy';
import { brokerWarnings, normalizeMqtt } from '@/domain/broker';
import { parseConnectParams } from '@/domain/connectLink';
import { DEFAULT_SENSOR_ROOT, FW_SCHEMA_VERSION, sensorTopics } from '@/domain/firmware';
import { CONTRACT_VERSION, topics } from '@/domain/schema';
import { THRESHOLD_FIELDS } from '@/domain/thresholds';
import { currentScenario, setScenario } from '@/services/runtime';
import { SCENARIOS, type Scenario } from '@/services/simulation/engine';
import { useOccupancy } from '@/hooks/useOccupancy';
import type { MqttConfig } from '@/services/datasource/types';
import { useLive } from '@/store/live';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';
import { font, radius, space } from '@/theme/tokens';
import { num } from '@/utils/format';

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  secure,
  hint,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  secure?: boolean;
  hint?: string;
}) {
  const c = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Txt variant="smallStrong" tone="dim">
        {label}
      </Txt>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={c.textFaint}
        secureTextEntry={secure}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={label}
        style={[styles.input, { color: c.text, borderColor: c.line, backgroundColor: c.raised, fontFamily: font.regular }]}
      />
      {hint ? (
        <Txt variant="micro" tone="faint">
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

function Stepper({ label, value, unit, onChange, step, min, max, first }: { first?: boolean; label: string; value: number; unit: string; onChange: (v: number) => void; step: number; min: number; max: number }) {
  const c = useTheme();
  const btn = (icon: string, delta: number, a11y: string) => (
    <Pressable
      onPress={() => onChange(Math.min(max, Math.max(min, Math.round((value + delta) * 10) / 10)))}
      accessibilityRole="button"
      accessibilityLabel={`${label} ${a11y}`}
      hitSlop={6}
      style={[styles.stepBtn, { borderColor: c.line }]}
    >
      <Icon name={icon} size={18} color={c.text} />
    </Pressable>
  );
  return (
    <View style={[styles.stepRow, { borderTopColor: c.line }, first && { borderTopWidth: 0, paddingTop: 0 }]}>
      <Txt style={{ flex: 1 }}>{label}</Txt>
      {btn('minus', -step, 'azalt')}
      <Txt variant="bodyStrong" tabular style={{ minWidth: 86, textAlign: 'center' }}>
        {num(value, step < 1 ? 1 : 0)} {unit}
      </Txt>
      {btn('plus', step, 'artır')}
    </View>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  const c = useTheme();
  return <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>{children}</View>;
}

function Button({ label, onPress, primary, icon }: { label: string; onPress: () => void; primary?: boolean; icon?: string }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: primary ? c.accent : 'transparent', borderColor: primary ? c.accent : c.line, opacity: pressed ? 0.8 : 1 },
      ]}
    >
      {icon ? <Icon name={icon} size={18} color={primary ? c.onAccent : c.text} /> : null}
      <Txt variant="bodyStrong" color={primary ? c.onAccent : c.text}>
        {label}
      </Txt>
    </Pressable>
  );
}

export default function Settings() {
  const c = useTheme();
  const router = useRouter();
  const occ = useOccupancy();
  const s = useSettings();
  const connection = useLive((x) => x.connection);
  const detail = useLive((x) => x.connectionDetail);
  const [draft, setDraft] = useState<MqttConfig>(s.mqtt);
  const [room, setRoom] = useState(s.roomName);
  const [scenario, setScenarioState] = useState<Scenario | undefined>(currentScenario());

  useEffect(() => setDraft(s.mqtt), [s.mqtt]);

  // Web panelindeki QR kod okutulunca (aeroclass://settings?url=…) bağlantı bilgileri buraya dolar.
  // Şifre bağlantıda yoktur: aynı sunucu ve kullanıcıysa kayıtlı şifre korunur, değilse elle girilir.
  const params = useLocalSearchParams();
  const [imported, setImported] = useState(false);
  useEffect(() => {
    const p = parseConnectParams(params);
    if (!p) return;
    const same = p.url === s.mqtt.url && (p.username ?? s.mqtt.username) === s.mqtt.username;
    setDraft((d) => ({ ...d, ...p, password: same ? s.mqtt.password : '' }));
    setImported(true);
    router.setParams({ url: undefined, user: undefined, root: undefined, prefix: undefined, room: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.url, params.user]);
  useEffect(() => {
    setScenarioState(currentScenario());
  }, [s.source, connection]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(s.mqtt);
  const warnings = brokerWarnings(draft);
  const tp = topics(draft.prefix || 'aeroclass', draft.roomId || 'sinif-101');
  const st = sensorTopics(draft.sensorRoot || DEFAULT_SENSOR_ROOT);
  const statusColor = connection === 'online' ? c.status.good : connection === 'error' || connection === 'offline' ? c.status.critical : c.status.warning;

  return (
    <Screen title="Ayarlar" subtitle="Bağlantı, sınırlar ve görünüm">
      {imported && dirty ? (
        <View style={[styles.warn, { backgroundColor: c.raised, marginBottom: space.lg }]} accessibilityRole="alert">
          <View style={styles.warnRow}>
            <Icon name="qrcode-scan" size={16} color={c.accent} />
            <Txt variant="small" style={{ flex: 1 }}>
              Bağlantı bilgileri web panelden alındı. Aşağıda “EMQX Cloud bağlantısı” bölümünde şifreyi girip “Kaydet” düğmesine basın.
            </Txt>
          </View>
        </View>
      ) : null}
      <Section title="Veri kaynağı" hint="Donanım hazır olduğunda Canlı moda geçin">
        <Segmented
          accessibilityLabel="Veri kaynağı"
          value={s.source}
          onChange={s.setSource}
          options={[
            { value: 'simulation', label: 'Simülasyon' },
            { value: 'mqtt', label: 'Canlı (MQTT)' },
          ]}
        />
        <View style={styles.status}>
          <View style={[styles.dot, { backgroundColor: statusColor }]} />
          <Txt variant="smallStrong">{connectionLabel(connection, s.source)}</Txt>
          {detail && connection !== 'online' ? (
            <Txt variant="small" tone="dim" style={{ flex: 1 }} numberOfLines={2}>
              {detail}
            </Txt>
          ) : null}
        </View>
      </Section>

      {s.source === 'simulation' ? (
        <Section title="Demo senaryoları" hint="Sunumda uygulamanın tepkilerini göstermek için bir durum seçin">
          <Card>
            {SCENARIOS.map((sc, i) => {
              const active = scenario === sc.key;
              return (
                <Pressable
                  key={sc.key}
                  onPress={() => {
                    setScenario(sc.key);
                    setScenarioState(sc.key);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  style={[styles.scenario, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}
                >
                  <Icon name={active ? 'radiobox-marked' : 'radiobox-blank'} size={20} color={active ? c.accent : c.textFaint} />
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyStrong">{sc.label}</Txt>
                    <Txt variant="small" tone="dim">
                      {sc.description}
                    </Txt>
                  </View>
                </Pressable>
              );
            })}
          </Card>
        </Section>
      ) : null}

      <Section title="EMQX Cloud bağlantısı" hint="Uygulama EMQX'e şifreli WebSocket (wss://, port 8084) ile bağlanır">
        <Card>
          <View style={{ gap: space.md }}>
            <Field
              label="Broker adresi"
              value={draft.url}
              onChangeText={(url) => setDraft((d) => ({ ...d, url: url.trim() }))}
              placeholder="wss://ADRES:8084/mqtt"
              hint="EMQX konsolu › Overview › MQTT Address. Örnek: wss://xxxxxxxx.ala.eu-central-1.emqxsl.com:8084/mqtt"
            />
            <Field
              label="Sensör konu kökü (3 ESP32)"
              value={draft.sensorRoot}
              onChangeText={(sensorRoot) => setDraft((d) => ({ ...d, sensorRoot: sensorRoot.trim() }))}
              placeholder={DEFAULT_SENSOR_ROOT}
              hint="Düğüm yazılımındaki MQTT_KOK/SINIF_ID"
            />
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <View style={{ flex: 1 }}>
                <Field label="Kişi sayımı öneki" value={draft.prefix} onChangeText={(prefix) => setDraft((d) => ({ ...d, prefix: prefix.trim() }))} />
              </View>
              <View style={{ flex: 1 }}>
                <Field label="Sınıf kimliği" value={draft.roomId} onChangeText={(roomId) => setDraft((d) => ({ ...d, roomId: roomId.trim() }))} />
              </View>
            </View>
            <Field label="Kullanıcı adı (EMQX Cloud'da zorunlu)" value={draft.username ?? ''} onChangeText={(username) => setDraft((d) => ({ ...d, username }))} />
            <Field label="Şifre (EMQX Cloud'da zorunlu)" value={draft.password ?? ''} onChangeText={(password) => setDraft((d) => ({ ...d, password }))} secure />
            {warnings.length ? (
              <View style={[styles.warn, { backgroundColor: c.statusSoft.warning }]} accessibilityRole="alert">
                {warnings.map((w) => (
                  <View key={w} style={styles.warnRow}>
                    <Icon name="alert-outline" size={16} color={c.status.warning} />
                    <Txt variant="small" style={{ flex: 1 }}>
                      {w}
                    </Txt>
                  </View>
                ))}
              </View>
            ) : null}
            <View style={[styles.topics, { backgroundColor: c.raised }]}>
              <Txt variant="micro" tone="dim">
                Dinlenen başlıklar
              </Txt>
              <Txt variant="micro" tabular>
                {st.all}
                {'  ← Sol, Orta, Sağ düğümleri'}
                {'\n'}
                {tp.occupancy}
                {'\n'}
                {tp.visionStatus}
              </Txt>
              <Txt variant="micro" tone="dim" style={{ marginTop: 4 }}>
                Gönderilen komutlar
              </Txt>
              <Txt variant="micro" tabular>
                {tp.visionCommand}
              </Txt>
            </View>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              {dirty ? <Button label="Vazgeç" onPress={() => setDraft(s.mqtt)} /> : null}
              <View style={{ flex: 1 }}>
                <Button
                  primary
                  icon="lan-connect"
                  label={s.source === 'mqtt' ? 'Kaydet ve bağlan' : 'Kaydet ve canlı moda geç'}
                  onPress={() => {
                    s.setMqtt(normalizeMqtt(draft));
                    s.setSource('mqtt');
                  }}
                />
              </View>
            </View>
          </View>
        </Card>
      </Section>

      <Section title="Kişi sayımı (kamera)" hint="Sayımı açıp kapatın, bağlantıyı adım adım kontrol edin">
        <Pressable
          onPress={() => router.push('/camera')}
          accessibilityRole="button"
          accessibilityLabel={`Kamera ve kişi sayımı: ${OCCUPANCY_STATE_TEXT[occ.state]}`}
          style={({ pressed }) => [styles.card, styles.navRow, { backgroundColor: c.surface, borderColor: c.line, opacity: pressed ? 0.8 : 1 }]}
        >
          <Icon name={occ.state === 'live' ? 'cctv' : occ.state === 'paused' ? 'pause-circle-outline' : 'cctv-off'} size={24} color={occ.state === 'live' ? c.status.good : c.textDim} />
          <View style={{ flex: 1 }}>
            <Txt variant="bodyStrong">Kamera ve kişi sayımı</Txt>
            <Txt variant="small" tone="dim">
              {OCCUPANCY_STATE_TEXT[occ.state]}
              {occ.people !== undefined ? ` · ${occ.people} kişi` : ''}
            </Txt>
          </View>
          <Icon name="chevron-right" size={22} color={c.textFaint} />
        </Pressable>
      </Section>

      <Section title="Sınıf">
        <Card>
          <Field
            label="Sınıf adı"
            value={room}
            onChangeText={setRoom}
            hint="Panelin başlığında görünür"
          />
          {room !== s.roomName ? (
            <View style={{ marginTop: space.md }}>
              <Button label="Adı kaydet" onPress={() => s.setRoomName(room.trim() || 'Sınıf')} />
            </View>
          ) : null}
        </Card>
      </Section>

      <Section
        title="Sınırlar"
        hint="Uyarı ve önerilerin hangi değerlerde verileceği"
        right={
          <Pressable onPress={s.resetThresholds} hitSlop={8} accessibilityRole="button">
            <Txt variant="smallStrong" tone="accent">
              Varsayılan
            </Txt>
          </Pressable>
        }
      >
        <Card>
          {THRESHOLD_FIELDS.map((f, i) => (
            <View key={f.key}>
              <Stepper first={i === 0} label={f.label} unit={f.unit} value={s.thresholds[f.key]} step={f.step} min={f.min} max={f.max} onChange={(v) => s.setThreshold(f.key, v)} />
            </View>
          ))}
        </Card>
      </Section>

      <Section title="Bildirimler">
        <Card>
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong">Uyarı bildirimleri</Txt>
              <Txt variant="small" tone="dim">
                Havasız, çok gürültülü veya konforsuz ortamda telefona bildirim gönderir.
              </Txt>
            </View>
            <Switch
              value={s.notifications}
              onValueChange={s.setNotifications}
              trackColor={{ true: c.accent, false: c.line }}
              thumbColor={c.surface}
              accessibilityLabel="Uyarı bildirimleri"
            />
          </View>
        </Card>
      </Section>

      <Section title="Görünüm">
        <Segmented
          accessibilityLabel="Tema"
          value={s.theme}
          onChange={s.setTheme}
          options={[
            { value: 'light', label: 'Aydınlık' },
            { value: 'dark', label: 'Koyu' },
            { value: 'system', label: 'Sistem' },
          ]}
        />
      </Section>

      <Section title="Hakkında">
        <Card>
          <Txt variant="bodyStrong">AeroClass</Txt>
          <Txt variant="small" tone="dim">
            Akıllı sınıf ortam izleme sistemi. Üç ESP32 sensör düğümü (Sol, Orta, Sağ), kamera ile kişi sayımı ve EMQX Cloud (MQTT) üzerinden gerçek zamanlı izleme.
          </Txt>
          <View style={[styles.about, { borderTopColor: c.line }]}>
            <Txt variant="small" tone="dim">
              Sürüm
            </Txt>
            <Txt variant="smallStrong">{Constants.expoConfig?.version ?? '1.0.0'}</Txt>
          </View>
          <View style={[styles.about, { borderTopColor: c.line }]}>
            <Txt variant="small" tone="dim">
              Veri şeması
            </Txt>
            <Txt variant="smallStrong">
              Düğümler FW {FW_SCHEMA_VERSION} · Kişi sayımı v{CONTRACT_VERSION}
            </Txt>
          </View>
          <View style={[styles.about, { borderTopColor: c.line }]}>
            <Txt variant="small" tone="dim">
              Geliştiren
            </Txt>
            <Txt variant="smallStrong">Eren KADİROĞLU</Txt>
          </View>
        </Card>
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  status: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.lg },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 10, fontSize: 15 },
  topics: { borderRadius: radius.md, padding: space.md, gap: 2 },
  warn: { borderRadius: radius.md, padding: space.md, gap: space.sm },
  warnRow: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, minHeight: 44, paddingHorizontal: space.lg, borderRadius: radius.md, borderWidth: 1 },
  scenario: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth },
  stepBtn: { width: 36, height: 36, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  about: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: space.sm, marginTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth },
});
