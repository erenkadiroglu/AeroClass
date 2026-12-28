import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  ANALYSIS_STALE_MS,
  analysisFlowDetail,
  analysisHeadline,
  analysisPreview,
  analysisView,
  dominant,
  parseAnalysis,
  parseAnalysisStatus,
  STATE_KEYS,
  type ClassAnalysis,
} from './classAnalysis';

const NOW = 1_797_013_000_000;
const expressions = { happy: 0.36, neutral: 0.45, surprised: 0.07, sad: 0.03, angry: 0.03, disgusted: 0.05 };
// Programın gönderdiği biçim (aeroclass-ml, canli/aeroclass.py → ozet)
const msg = {
  v: 1,
  ts: NOW / 1000,
  people: 3,
  faces: 2,
  measured: 2,
  states: { focused: 0.5, distracted: 0.5, sleepy: 0 },
  expressions,
  fatigue: 0.21,
  fps: 29.8,
};
const a = (over: Partial<ClassAnalysis> = {}): ClassAnalysis => ({ ...parseAnalysis(JSON.stringify(msg), NOW)!, ...over });
const status = { online: true, receivedAt: NOW, preview: { url: 'http://192.168.137.1:8091', token: 'Abc_def-123456789' } };

describe('kamera analizi: ayrıştırma', () => {
  it('programın özetini okur, saniye cinsinden zamanı çevirir', () => {
    const r = parseAnalysis(JSON.stringify(msg), NOW + 500);
    assert.equal(r?.people, 3);
    assert.equal(r?.ts, NOW);
    assert.equal(r?.receivedAt, NOW + 500);
    assert.deepEqual(r?.expressions, expressions);
  });

  it('zorunlu alan bozuksa özet geçersizdir; isteğe bağlı alan bozuksa yalnızca o alan atılır', () => {
    assert.equal(parseAnalysis(JSON.stringify({ ...msg, people: -1 })), null);
    assert.equal(parseAnalysis('{bozuk'), null);
    const r = parseAnalysis(JSON.stringify({ ...msg, states: { focused: 2 }, fatigue: 'yüksek', expressions: { happy: 1 } }));
    assert.equal(r?.people, 3);
    assert.equal(r?.states, undefined);
    assert.equal(r?.fatigue, undefined);
    assert.equal(r?.expressions, undefined);
  });

  it('boş sınıf: oranlar gönderilmez', () => {
    const r = parseAnalysis(JSON.stringify({ v: 1, ts: NOW / 1000, people: 0, faces: 0, measured: 0, fps: 30 }));
    assert.equal(r?.people, 0);
    assert.equal(analysisHeadline(r!).title, 'Kimse görünmüyor');
  });

  it('program durumu: önizleme adresi doğrulanır, bozuksa yalnızca o alan atılır', () => {
    assert.deepEqual(parseAnalysisStatus(JSON.stringify({ online: true, preview: status.preview }))?.preview, status.preview);
    const bad = parseAnalysisStatus(JSON.stringify({ online: true, preview: { url: 'javascript:alert(1)', token: 'Abc_def-123456' } }));
    assert.equal(bad?.online, true);
    assert.equal(bad?.preview, undefined);
    assert.equal(parseAnalysisStatus(JSON.stringify({ online: false }))?.online, false);
  });
});

describe('kamera analizi: panel metinleri', () => {
  it('eşitlikte sözleşmedeki sıra kazanır', () => {
    assert.equal(dominant(STATE_KEYS, { focused: 0.5, distracted: 0.5, sleepy: 0 }), 'focused');
    assert.equal(dominant(STATE_KEYS, { focused: 0.2, distracted: 0.3, sleepy: 0.5 }), 'sleepy');
  });

  it('birden çok kişi: baskın durumun yüzdesi', () => {
    const h = analysisHeadline(a());
    assert.equal(h.eyebrow, 'Sınıfın durumu');
    assert.equal(h.title, '%50 odaklanmış');
    assert.equal(h.note, 'Durumu ölçülen: 2 / 3 kişi');
  });

  it('tek kişi: durumun adı ve dağınıklığın nedeni', () => {
    const h = analysisHeadline(a({ people: 1, faces: 1, measured: 1, states: { focused: 0, distracted: 1, sleepy: 0 }, reason: 'phone' }));
    assert.equal(h.eyebrow, 'Kişinin durumu');
    assert.equal(h.title, 'Dikkati dağınık');
    assert.equal(h.note, 'Neden: telefon');
  });

  it('ölçüm yokken bekleme nedenleri', () => {
    const base = { measured: 0, states: undefined };
    assert.equal(analysisHeadline(a({ ...base, people: 1, learning: { people: 1, seconds: 51 } })).note, 'Kişinin normali öğreniliyor: 51 sn. Uykululuk ondan sonra söylenir.');
    assert.equal(analysisHeadline(a({ ...base, people: 2, lowLight: 2 })).note, '2 kişide ışık yetersiz: göz kırpmalar seçilemediği için uykululuk söylenmiyor.');
    assert.equal(analysisHeadline(a({ ...base, people: 2 })).title, 'Ölçülüyor');
  });

  it('veri akışı açıklaması', () => {
    assert.equal(analysisFlowDetail(JSON.stringify(msg)), '3 kişi · %50 odaklanmış');
    assert.equal(analysisFlowDetail('x'), undefined);
  });
});

describe('kamera analizi: ekran durumu ve görüntü', () => {
  const input = { source: 'mqtt' as const, connection: 'online' as const, now: NOW };

  it('taze özet canlı gösterilir, eskisi gösterilmez', () => {
    assert.equal(analysisView({ ...input, status, analysis: a() }).state, 'live');
    assert.equal(analysisView({ ...input, status, analysis: a(), now: NOW + ANALYSIS_STALE_MS + 1 }).state, 'stale');
    assert.equal(analysisView({ ...input, status }).state, 'waiting');
  });

  it('program kapalı, simülasyon ve bağlantısız durumlar', () => {
    assert.equal(analysisView({ ...input, status: { online: false, receivedAt: NOW }, analysis: a() }).state, 'offline');
    assert.equal(analysisView(input).state, 'offline');
    assert.equal(analysisView({ ...input, source: 'simulation' }).state, 'simulation');
    assert.equal(analysisView({ ...input, connection: 'connecting' }).state, 'no-broker');
  });

  it('canlı görüntü yalnızca program açıkken ve adres bildirildiyse', () => {
    const p = analysisPreview({ ...input, status });
    assert.equal(p.kind, 'ready');
    if (p.kind === 'ready') {
      assert.equal(p.viewUrl, 'http://192.168.137.1:8091/view?token=Abc_def-123456789');
      assert.equal(p.host, '192.168.137.1:8091');
    }
    assert.equal(analysisPreview({ ...input, status: { online: true, receivedAt: NOW } }).kind, 'unsupported');
    assert.equal(analysisPreview({ ...input, status: { online: false, receivedAt: NOW } }).kind, 'service-offline');
  });
});
