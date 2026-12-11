import type { Severity } from '@/domain/types';

/**
 * Tasarım dili: "kara tahta ve tebeşir".
 * Koyu tema bir sınıf tahtasının yeşilimsi arduvaz tonundan, metinler tebeşir beyazından gelir.
 * Durum renkleri renkli tebeşirleri andırır ve her zaman simge + metinle birlikte kullanılır
 * (renk körlüğünde de ayırt edilebilmesi için durum yalnızca renkle anlatılmaz).
 */
export interface Palette {
  scheme: 'dark' | 'light';
  bg: string;
  surface: string;
  raised: string;
  line: string;
  text: string;
  textDim: string;
  textFaint: string;
  accent: string;
  onAccent: string;
  chalk: string;
  status: Record<Severity, string>;
  statusSoft: Record<Severity, string>;
  /** Çok serili grafikler (Sol/Orta/Sağ düğüm, karşılaştırma) için birbirinden ayrılan çizgi renkleri */
  series: [string, string, string];
}

export const dark: Palette = {
  scheme: 'dark',
  bg: '#18231F',
  surface: '#1F2D28',
  raised: '#273831',
  line: '#34483F',
  text: '#EEF1EA',
  textDim: '#B0BDB5',
  textFaint: '#7F9188',
  accent: '#8EC5E8',
  onAccent: '#0F1E27',
  chalk: '#DDE3DA',
  series: ['#8EC5E8', '#C6A6F0', '#E8B07E'],
  status: { good: '#7FD1A8', warning: '#EBCB6B', serious: '#F0904F', critical: '#F26D9C' },
  statusSoft: {
    good: 'rgba(127,209,168,0.14)',
    warning: 'rgba(235,203,107,0.14)',
    serious: 'rgba(240,144,79,0.16)',
    critical: 'rgba(242,109,156,0.18)',
  },
};

export const light: Palette = {
  scheme: 'light',
  bg: '#F2F5F3',
  surface: '#FFFFFF',
  raised: '#F5F8F6',
  line: '#DCE4DF',
  text: '#13201B',
  textDim: '#4A5C54',
  // Beyaz zeminde küçük yazı için en az 4.5:1 kontrast (WCAG AA)
  textFaint: '#66776F',
  accent: '#1D6796',
  onAccent: '#FFFFFF',
  chalk: '#2E4038',
  series: ['#1D6796', '#7E4FB0', '#A85A12'],
  status: { good: '#1C8556', warning: '#9A7300', serious: '#C4480F', critical: '#B8215F' },
  statusSoft: {
    good: 'rgba(28,133,86,0.10)',
    warning: 'rgba(154,115,0,0.11)',
    serious: 'rgba(196,72,15,0.11)',
    critical: 'rgba(184,33,95,0.11)',
  },
};

export const font = {
  regular: 'Archivo_400Regular',
  medium: 'Archivo_500Medium',
  semibold: 'Archivo_600SemiBold',
  bold: 'Archivo_700Bold',
  condensed: 'Archivo_600SemiBold',
} as const;

/** Tip ölçeği (pt). Satır yüksekliği ≈ 1.3×; büyük rakamlar sıkı tutulur. */
export const type = {
  display: { fontFamily: font.bold, fontSize: 56, lineHeight: 58, letterSpacing: -1.5 },
  title: { fontFamily: font.semibold, fontSize: 24, lineHeight: 30, letterSpacing: -0.3 },
  heading: { fontFamily: font.semibold, fontSize: 17, lineHeight: 22 },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 21 },
  bodyStrong: { fontFamily: font.medium, fontSize: 15, lineHeight: 21 },
  small: { fontFamily: font.regular, fontSize: 13, lineHeight: 18 },
  smallStrong: { fontFamily: font.medium, fontSize: 13, lineHeight: 18 },
  micro: { fontFamily: font.medium, fontSize: 11, lineHeight: 14, letterSpacing: 0.2 },
  value: { fontFamily: font.semibold, fontSize: 26, lineHeight: 30, letterSpacing: -0.5 },
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 6, md: 10, lg: 16 } as const;

export const SEVERITY_LABEL: Record<Severity, string> = {
  good: 'İyi',
  warning: 'Dikkat',
  serious: 'Uyarı',
  critical: 'Kritik',
};

export const SEVERITY_ICON: Record<Severity, string> = {
  good: 'check-circle',
  warning: 'alert-circle-outline',
  serious: 'alert',
  critical: 'alert-octagon',
};
