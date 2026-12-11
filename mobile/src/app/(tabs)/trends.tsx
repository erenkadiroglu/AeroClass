import { useState } from 'react';
import { View } from 'react-native';

import { ConnectionBadge } from '@/components/ConnectionBadge';
import { MetricChart } from '@/components/MetricChart';
import { Screen } from '@/components/Screen';
import { Segmented } from '@/components/Segmented';
import { Txt } from '@/components/Txt';
import { METRIC_ORDER } from '@/domain/metrics';
import { useOccupancy } from '@/hooks/useOccupancy';
import { RANGES, type RangeKey } from '@/hooks/useSeries';
import { useLive } from '@/store/live';
import { space } from '@/theme/tokens';

export default function Trends() {
  const [range, setRange] = useState<RangeKey>('5m');
  const t = useLive((s) => s.telemetry);
  const occ = useOccupancy();
  const ev = useLive((s) => s.evaluation);
  const values = { co2: t?.co2, temp: t?.temp, hum: t?.hum, noise: t?.noise, lux: t?.lux, people: occ.people };

  return (
    <Screen title="Grafikler" subtitle="Grafiğe dokunup kaydırarak değerleri okuyun" right={<ConnectionBadge />}>
      <View style={{ marginTop: space.md, marginBottom: space.lg }}>
        <Segmented accessibilityLabel="Zaman aralığı" value={range} onChange={setRange} options={RANGES.map(({ value, label }) => ({ value, label }))} />
      </View>
      {range === '24h' ? (
        <Txt variant="small" tone="dim" style={{ marginBottom: space.md }}>
          24 saatlik görünüm dakikalık ortalamalardan çizilir; uygulama kapatılsa da telefonda saklanır.
        </Txt>
      ) : null}
      <View style={{ gap: space.md }}>
        {METRIC_ORDER.map((k) => (
          <MetricChart key={k} metric={k} range={range} value={values[k]} severity={ev?.metric[k]} />
        ))}
      </View>
    </Screen>
  );
}
