import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

/**
 * Web paneli, mobil uygulamanın platformdan bağımsız katmanlarını (domain, simülasyon, MQTT veri kaynağı,
 * canlı durum deposu) doğrudan `../mobile/src` içinden kullanır. Böylece iki istemci aynı veri sözleşmesini
 * ve aynı değerlendirme kurallarını paylaşır.
 */
const appSrc = fileURLToPath(new URL('../mobile/src', import.meta.url));
const webSrc = fileURLToPath(new URL('./src', import.meta.url));
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  // `../mobile/src` dosyaları için de bu yapılandırma kullanılsın; aksi halde Vite mobilin Expo'ya bağlı
  // tsconfig'ini okumaya çalışır (app/node_modules kurulu değilse derleme durur).
  tsconfig: './tsconfig.json',
  resolve: {
    alias: [
      // Paylaşılan kod (ör. `hooks/useSeries`) ayarları `@/store/settings`'ten okur. Web'de bu, mobilin
      // AsyncStorage'lı deposu değil web'in kendi deposudur; böylece eşikler web Ayarlar'ından gelir ve
      // derleme mobilin paketlerine (node_modules) ihtiyaç duymaz.
      { find: /^@\/store\/settings$/, replacement: `${webSrc}/store/settings.ts` },
      { find: /^@\//, replacement: `${appSrc}/` },
      { find: /^~\//, replacement: `${webSrc}/` },
    ],
    // `../mobile/src` içindeki dosyalar da bağımlılıkları web'in node_modules klasöründen alsın.
    dedupe: ['react', 'react-dom', 'zustand', 'zod', 'mqtt'],
  },
  server: {
    host: true,
    port: 5173,
    fs: { allow: ['..'] },
  },
  preview: { host: true, port: 4173 },
  // Paketin büyük kısmı mqtt.js; panel tek sayfa olduğu için bölmeye gerek yok.
  build: { chunkSizeWarningLimit: 900 },
});
