import { useEffect } from 'react';

import { useNow } from '@/hooks/useNow';
import { useLive } from '@/store/live';
import { ago, clock } from '@/utils/format';

import { Icon } from '~/components/Icon';
import { AdviceList } from '~/components/panels';
import { ConnectionBadge, Section, sevColor, StatusTag } from '~/components/ui';

export function Alerts() {
  const now = useNow(5000);
  const alerts = useLive((s) => s.alerts);
  const advice = useLive((s) => s.evaluation?.advice ?? []);
  const markRead = useLive((s) => s.markAlertsRead);
  const clear = useLive((s) => s.clearAlerts);

  // Sayfa açıkken gelen uyarılar da okunmuş sayılır, menüdeki rozet temizlenir.
  useEffect(() => {
    markRead();
  }, [alerts.length, markRead]);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="t-title">Uyarılar</h1>
          <div className="dim">Anlık durum ve geçmiş bildirimler</div>
        </div>
        <ConnectionBadge />
      </header>

      <div className="grid two-col" style={{ alignItems: 'start' }}>
        <Section title="Şu anki durum" hint={`${advice.length} etkin geri bildirim`}>
          {advice.length ? <AdviceList items={advice} /> : <div className="dim">Değerlendirme için veri bekleniyor.</div>}
        </Section>

        <Section
          title="Geçmiş"
          hint="Kötü ve kritik durumlar birkaç saniye sürerse kaydedilir; aynı uyarı 10 dakikada bir tekrarlanır"
          right={
            alerts.length ? (
              <button className="link-btn t-small" onClick={clear}>
                Temizle
              </button>
            ) : undefined
          }
        >
          {alerts.length === 0 ? (
            <div className="card" style={{ borderStyle: 'dashed', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: 32, textAlign: 'center' }}>
              <Icon name="bell-off-outline" size={28} color="var(--text-faint)" />
              <span className="dim">Kayıtlı uyarı yok. Ortam bir eşiği aştığında burada ve tarayıcı bildirimi olarak görünecek.</span>
            </div>
          ) : (
            <div className="card flush">
              {alerts.map((a) => (
                <div key={a.id} className="list-row" style={{ display: 'flex', gap: 12, padding: '14px 18px' }}>
                  <Icon name={a.icon} size={20} color={sevColor(a.severity)} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                      <span className="strong" style={{ flex: 1 }}>
                        {a.title}
                      </span>
                      <StatusTag severity={a.severity} compact />
                    </div>
                    <div className="t-small dim">{a.detail}</div>
                    <div className="t-micro faint tabular">
                      {clock(a.ts)} ({ago(a.ts, now)})
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>
      </div>
    </div>
  );
}
