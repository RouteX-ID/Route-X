/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
    // B-915: berkas test tidak boleh menghidupkan utilitas CSS —
    // string kelas di spec (mis. text-black) melahirkan aturan mati
    // di bundle produksi.
    '!./src/**/*.spec.{js,ts,jsx,tsx}',
    '!./src/**/*.test.{js,ts,jsx,tsx}',
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        'bg-base': '#181818',
        'bg-sidebar': '#161616',
        'bg-surface': '#1C1C1C',
        'bg-surface-1': '#1F1F1F',
        'bg-surface-2': '#2A2A2A',
        'bg-surface-3': '#323232',
        'bg-drawer': '#1B1B1B',
        border: '#2A2A2A',
        'border-subtle': '#232323',
        'border-hover': '#3A3A3A',
        'border-glass': 'rgba(255, 255, 255, 0.08)',
        'border-glass-hover': 'rgba(255, 255, 255, 0.14)',
        'border-glass-active': '#4A4A4A',
        'text-primary': '#ECECEC',
        'text-secondary': '#B9B9B9',
        // #969696: >= 4.85:1 di atas semua permukaan tema (audit F8) —
        // #737373 lama hanya 3.0-3.7:1 dan gagal WCAG AA untuk teks kecil.
        'text-muted': '#969696',
        // B-1033: preflight Tailwind membangkitkan warna placeholder
        // dari theme(colors.gray.400) — bawaan #9ca3af (gray-400 stok)
        // melukis 38/65 input ber-placeholder yang tidak membawa
        // utilitas placeholder: (Sensus UI/UX #19 Lane 1). Selaraskan
        // gray-400 ke token text-muted; shade gray lain tidak dipakai
        // kelas produksi mana pun (terverifikasi sensus per-nama).
        gray: { 400: '#969696' },
        accent: {
          DEFAULT: '#0070E0',
          bg: '#1F1F1F',
          // B-853: #1A7FE6 lama hanya 4,02:1 di bawah teks putih —
          // gagal WCAG AA untuk label tombol utama 12–14px pada
          // keadaan hover. #0069D2 = 5,31:1 dan membentuk tangga
          // menurun yang koheren DEFAULT → hover → active.
          hover: '#0069D2',
          // #5BACE6: varian aksen KHUSUS TEKS (audit kontras axe Fase 3 P6) —
          // #0070E0 sebagai teks hanya 2,6–3,6:1 di permukaan gelap dan
          // gagal WCAG AA; #5BACE6 >= 4,87:1 di semua permukaan tema
          // termasuk latar bertinta aksen terburuk (#22384E).
          text: '#5BACE6',
          active: '#005BB8',
          glow: 'rgba(0, 112, 224, 0.3)',
          subtle: 'rgba(0, 112, 224, 0.12)',
        },
        cyan: {
          DEFAULT: '#4DA3E8',
          subtle: 'rgba(77, 163, 232, 0.12)',
          glow: 'rgba(77, 163, 232, 0.3)',
        },
        status: {
          success: '#3ECF8E',
          error: '#F26D6D',
          warn: '#F5B84C',
          info: '#5BACE6',
        },
        // Penyelarasan Fase 6 ke palet sampel Calm Console yang disetujui
        // pemilik repo: shade Tailwind yang dipakai kelas-kelas status di
        // seluruh komponen dipetakan ke keluarga pastel mockup (hijau mint
        // #3ECF8E, koral #F26D6D, kuning lembut #F5B84C, biru teks #5BACE6).
        emerald: { 300: '#7CE3B1', 400: '#3ECF8E', 500: '#2EB87E' },
        // B-815: shade dalam red/rose diperluas dengan turunan pastel yang
        // sama (200 lebih pucat dari 300; 600 menyamai red-600; 700–950
        // tangga gelap untuk resep tombol bahaya, bayangan toast, dan
        // aksen peringatan cache — nilai stok Tailwind terlalu jenuh
        // terhadap kunci Calm Console).
        red: {
          300: '#F6A8A8', 400: '#F26D6D', 500: '#E45757', 600: '#D64545',
          900: '#571B1B', 950: '#2E1010',
        },
        rose: {
          200: '#FAD1D1', 300: '#F6A8A8', 400: '#F26D6D', 500: '#E45757',
          600: '#D64545', 700: '#B23636', 800: '#822626', 900: '#571B1B',
          950: '#2E1010',
        },
        amber: { 200: '#FBE3B0', 300: '#FAD48F', 400: '#F5B84C', 500: '#F0A832' },
        sky: { 300: '#A5D8F7', 400: '#5BACE6', 500: '#3E94D8' },
        teal: { 400: '#3ECF8E' },
        green: { 400: '#3ECF8E' },
      },
      // B-1035: preflight membangkitkan warna batas reset
      // `border: 0 solid …` dari theme(borderColor.DEFAULT) — bawaan
      // stoknya gray-200 #e5e7eb, di luar tangga batas token. Arahkan
      // ke token border yang sama dengan colors.border di atas, agar
      // elemen pertama yang memakai kelas lebar batas tanpa warna
      // tampil berbingkai token, bukan abu terang stok.
      borderColor: {
        DEFAULT: '#2A2A2A',
      },
      // B-1034: variabel bawaan cincin --tw-ring-color dibangkitkan
      // dari theme(ringColor.DEFAULT) pada opasitas ring bawaan 50% —
      // bawaan stoknya blue-500 #3b82f6. Arahkan ke aksen token, agar
      // elemen pertama yang memakai ring tanpa kelas warna bercincin
      // aksen @ 50%, bukan biru stok.
      ringColor: {
        DEFAULT: '#0070E0',
      },
      borderRadius: {
        card: '12px',
        inner: '10px',
        nav: '10px',
        chip: '9999px',
        button: '9px',
      },
      boxShadow: {
        'elevation-glass': '0 4px 12px 0 rgba(0, 0, 0, 0.5), inset 0 1px 0 0 rgba(255, 255, 255, 0.05)',
        'glow-ai': '0 0 20px -3px rgba(0, 112, 224, 0.25)',
        'glow-accent': '0 0 24px -4px rgba(0, 112, 224, 0.35)',
        'glow-cyan': '0 0 24px -4px rgba(77, 163, 232, 0.35)',
        'glow-subtle': '0 0 16px -2px rgba(0, 112, 224, 0.15)',
        'glow-emerald': '0 0 20px -3px rgba(16, 185, 129, 0.25)',
        'glow-purple': '0 0 20px -3px rgba(0, 112, 224, 0.25)',
        'glow-rose': '0 0 20px -3px rgba(244, 63, 94, 0.25)',
        'glow-amber': '0 0 20px -3px rgba(245, 158, 11, 0.25)',
        'surface-elevated': '0 4px 16px -4px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(39, 39, 42, 0.8)',
        card: '0 1px 3px 0 rgba(0, 0, 0, 0.4), 0 1px 2px -1px rgba(0, 0, 0, 0.4)',
        drawer: '-18px 0 36px rgba(0, 0, 0, 0.35)',
        glass: '0 4px 16px 0 rgba(0, 0, 0, 0.4)',
      },
      backgroundImage: {
        'glass-gradient': 'linear-gradient(135deg, rgba(255, 255, 255, 0.03) 0%, rgba(255, 255, 255, 0.01) 100%)',
        'shimmer-gradient': 'linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.06), transparent)',
        'aurora-radial': 'radial-gradient(ellipse 60% 40% at 50% 0%, rgba(255, 255, 255, 0.04), transparent 70%)',
        'radial-ambient': 'radial-gradient(ellipse 50% 30% at 50% 100%, rgba(255, 255, 255, 0.03), transparent 70%)',
        'radial-card': 'radial-gradient(circle at 50% 50%, rgba(255, 255, 255, 0.02), transparent 80%)',
      },
      // B-1904 R3: token label 11px — menggantikan utilitas arbitrer
      // ukuran label (629 pemakaian) dengan nama token tunggal. Nilai
      // string berarti hanya font-size, persis deklarasi utilitas
      // arbitrer lama (tanpa line-height), jadi nol perubahan visual.
      fontSize: {
        label: '11px',
      },
      fontFamily: {
        sans: ['"Noto Sans"', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
      keyframes: {
        'toast-progress': {
          from: { width: '100%' },
          to: { width: '0%' },
        },
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(4px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        // Pengganti kelas mati ala tailwindcss-animate (audit3 B-008):
        // plugin itu tidak terpasang, jadi `animate-in fade-in/zoom-in-95/
        // slide-in-from-*` selama ini no-op. Keyframes di bawah memberi
        // semantik yang sama dengan pola config yang sudah ada.
        'opacity-in': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        'zoom-in': {
          from: { opacity: '0', transform: 'scale(0.95)' },
          to: { opacity: '1', transform: 'scale(1)' },
        },
        'slide-in-right': {
          from: { opacity: '0', transform: 'translateX(32px)' },
          to: { opacity: '1', transform: 'translateX(0)' },
        },
        'sheet-up': {
          from: { opacity: '0', transform: 'translateY(28px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'pulse-subtle': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.6' },
        },
        'ping-subtle': {
          '75%, 100%': { transform: 'scale(1.8)', opacity: '0' },
        },
        'pulse-glow': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.6' },
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
      },
      animation: {
        'toast-progress': 'toast-progress linear forwards',
        'fade-in': 'fade-in 0.15s cubic-bezier(0.16, 1, 0.3, 1) forwards',
        'opacity-in': 'opacity-in 0.2s ease-out forwards',
        'zoom-in': 'zoom-in 0.15s cubic-bezier(0.16, 1, 0.3, 1) forwards',
        'slide-in-right': 'slide-in-right 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards',
        'sheet-up': 'sheet-up 0.28s cubic-bezier(0.16, 1, 0.3, 1) forwards',
        'pulse-subtle': 'pulse-subtle 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'ping-subtle': 'ping-subtle 2s cubic-bezier(0, 0, 0.2, 1) infinite',
        'pulse-glow': 'pulse-glow 2s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        shimmer: 'shimmer 2.5s infinite',
      },
    },
  },
  plugins: [],
};
