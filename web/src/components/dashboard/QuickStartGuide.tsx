import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  X,
  Server,
  KeyRound,
  Terminal,
  Copy,
  Check,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Code2,
  Wrench,
  Coins,
  ShieldCheck,
  Cpu,
  CheckCircle2,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { copyTextToClipboard } from '../../utils/clipboard';
import { useToast } from '../../context/ToastContext';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { pesanGalatMentah } from '../../utils/error';
import { useStatusSalin } from '../../lib/useStatusSalin';
import {
  langkahBerikutnya,
  setupSelesaiPanduan,
  type LangkahPanduan,
  type StatusPanduan,
} from './quickstartStatus';

export interface QuickStartGuideProps {
  onNavigate: (path: string) => void;
  onDismiss?: () => void;
  // Keadaan ciut dikendalikan Dashboard (R1 Fase 2): Dashboard yang
  // memutuskan bawaan cerdas berbasis status setup dan memersistensikannya
  // lewat quickstartPrefs — komponen ini murni menampilkan.
  collapsed: boolean;
  onToggleCollapse: () => void;
  // D05: keadaan langkah dari data nyata Dashboard. Absen berarti
  // belum terukur (render langsung tanpa sumber) — tidak pernah
  // ditampilkan sebagai selesai maupun belum definitif.
  status?: StatusPanduan;
  // Model siap nyata dari katalog untuk cuplikan uji; null/absen
  // memakai placeholder, bukan nama model karangan.
  modelUji?: string | null;
}

type CodeTab = 'curl' | 'python' | 'typescript' | 'shell';

// B-1657: contoh kode WAJIB memakai origin tempat dasbor benar-benar
// disajikan (window.location.origin) — sebelumnya alamatnya tertulis
// mati ke localhost port 8080 sehingga contoh yang disalin pengguna
// dari instalasi mana pun (mis. domain publik) menunjuk ke mesin
// pengguna sendiri, bukan ke gateway-nya.
const buatCuplikan = (
  asal: string,
  kunciPlaceholder: string,
  labelShell: string,
  model: string,
): Record<CodeTab, { label: string; language: string; code: string }> => ({
  curl: {
    label: 'cURL',
    language: 'bash',
    code: `curl ${asal}/v1/chat/completions \\
  -H "Authorization: Bearer ${kunciPlaceholder}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${model}",
    "messages": [{"role": "user", "content": "Hello Route-X AI Gateway!"}]
  }'`,
  },
  python: {
    label: 'Python SDK',
    language: 'python',
    code: `from openai import OpenAI

client = OpenAI(
    base_url="${asal}/v1",
    api_key="${kunciPlaceholder}"
)

response = client.chat.completions.create(
    model="${model}",
    messages=[{"role": "user", "content": "Hello Route-X AI Gateway!"}]
)
print(response.choices[0].message.content)`,
  },
  typescript: {
    label: 'TypeScript',
    language: 'typescript',
    code: `import OpenAI from 'openai';

const client = new OpenAI({
  baseURL: '${asal}/v1',
  apiKey: '${kunciPlaceholder}',
});

const response = await client.chat.completions.create({
  model: '${model}',
  messages: [{ role: 'user', content: 'Hello Route-X AI Gateway!' }],
});
console.log(response.choices[0].message.content);`,
  },
  shell: {
    label: labelShell,
    language: 'bash',
    code: `export OPENAI_BASE_URL="${asal}/v1"
export ANTHROPIC_BASE_URL="${asal}"
export OPENAI_API_KEY="${kunciPlaceholder}"
export ANTHROPIC_API_KEY="${kunciPlaceholder}"`,
  },
});

export const QuickStartGuide: React.FC<QuickStartGuideProps> = ({
  onNavigate,
  onDismiss,
  collapsed,
  onToggleCollapse,
  status,
  modelUji,
}) => {
  const { toast } = useToast();
  const { t } = useBahasa();
  // B-1657: origin aktif tempat dasbor disajikan.
  const asal = window.location.origin;
  const kunciPlaceholder = t('dasbor.panduanKunciPlaceholder');
  const CODE_SNIPPETS = buatCuplikan(asal, kunciPlaceholder, t('dasbor.panduanVariabelShell'), modelUji || t('dasbor.panduanModelPlaceholder'));
  const [activeCodeTab, setActiveCodeTab] = useState<CodeTab>('curl');
  // Butir 12: indikator tersalin terikat tab/item yang disalin —
  // pindah tab/resep tidak mewarisi centang tab lain.
  const [codeCopiedTab, tandaiCodeCopied] = useStatusSalin<CodeTab | null>(null);
  const codeCopied = codeCopiedTab === activeCodeTab;

  const [selectedRecipe, setSelectedRecipe] = useState<'coding' | 'budget' | 'uptime' | null>(null);
  const [recipeCopiedId, tandaiRecipeCopied] = useStatusSalin<string | null>(null);
  const recipeCopied = recipeCopiedId !== null && recipeCopiedId === selectedRecipe;
  // Butir 15: janji salin tidak setState/toast sesudah unmount.
  const terpasangRef = useRef(true);
  useEffect(() => {
    terpasangRef.current = true;
    return () => {
      terpasangRef.current = false;
    };
  }, []);

  // B-1067: umpan-balik salin kini bert-toast (live region), sejajar
  // 7 situs salin lain (APIKeyCard, RequestInspectorModal,
  // copyWithFeedback Providers, dst.) — sebelumnya visual semata.
  // Klaim "Tersalin!" WAJIB menunggu hasil clipboard: state tersalin
  // hanya disetel SESUDAH promise salin berhasil; kegagalan dilaporkan
  // jujur lewat toast galat, tanpa klaim tersalin (Lane 5 temuan L).
  const handleCopyCodeSnippet = async (text: string, tab: CodeTab) => {
    try {
      await copyTextToClipboard(text);
      if (!terpasangRef.current) return;
      tandaiCodeCopied(tab);
      toast.success(t('dasbor.panduanCuplikanKodeDisalin'), t('dasbor.panduanDisalinJudul'));
    } catch (err: unknown) {
      if (!terpasangRef.current) return;
      toast.error(
        t('umum.gagalMenyalin', { pesan: pesanGalatMentah(err) }),
      );
    }
  };

  const handleCopyRecipeText = async (text: string, resep: string) => {
    try {
      await copyTextToClipboard(text);
      if (!terpasangRef.current) return;
      tandaiRecipeCopied(resep);
      toast.success(t('dasbor.panduanCuplikanResepDisalin'), t('dasbor.panduanDisalinJudul'));
    } catch (err: unknown) {
      if (!terpasangRef.current) return;
      toast.error(
        t('umum.gagalMenyalin', { pesan: pesanGalatMentah(err) }),
      );
    }
  };

  const dismissOnboarding = () => {
    onDismiss?.();
  };

  const toggleCollapse = () => {
    onToggleCollapse();
  };

  // D05: setup dan bukti respons pertama dinyatakan terpisah;
  // tepat satu langkah berikutnya disorot (aria-current="step").
  const statusEfektif: StatusPanduan = status ?? {
    penyediaAktif: null,
    modelSiap: null,
    aksesClient: null,
    buktiResponsPertama: null,
  };
  const setupSelesai = setupSelesaiPanduan(statusEfektif);
  const berikutnya = langkahBerikutnya(statusEfektif);
  const labelSetup =
    setupSelesai === true
      ? t('dasbor.panduanSetupSelesai')
      : setupSelesai === false
        ? t('dasbor.panduanSetupBelum')
        : t('dasbor.panduanSetupBelumTerukur');
  const labelBukti =
    statusEfektif.buktiResponsPertama === true
      ? t('dasbor.panduanBuktiTercatat')
      : statusEfektif.buktiResponsPertama === false
        ? t('dasbor.panduanBuktiBelum')
        : t('dasbor.panduanBuktiBelumTerukur');
  const langkah: {
    id: LangkahPanduan;
    nomor: number;
    judul: string;
    isi: string;
    tujuan: string;
    nilai: boolean | null;
    Ikon: typeof Server;
  }[] = [
    {
      id: 'penyedia',
      nomor: 1,
      judul: t('dasbor.panduanLangkah1Judul'),
      isi: t('dasbor.panduanLangkah1Isi'),
      tujuan: '/gateway/providers',
      nilai: statusEfektif.penyediaAktif,
      Ikon: Server,
    },
    {
      id: 'model',
      nomor: 2,
      judul: t('dasbor.panduanLangkahModelJudul'),
      isi: t('dasbor.panduanLangkahModelIsi'),
      tujuan: '/gateway/models',
      nilai: statusEfektif.modelSiap,
      Ikon: Cpu,
    },
    {
      id: 'client',
      nomor: 3,
      judul: t('dasbor.panduanLangkah2Judul'),
      isi: t('dasbor.panduanLangkah2Isi'),
      tujuan: '/access/keys',
      nilai: statusEfektif.aksesClient,
      Ikon: KeyRound,
    },
    {
      id: 'uji',
      nomor: 4,
      judul: t('dasbor.panduanLangkahUjiJudul'),
      isi: t('dasbor.panduanLangkahUjiIsi'),
      tujuan: '/access/cli',
      nilai: statusEfektif.buktiResponsPertama,
      Ikon: Terminal,
    },
  ];
  const labelStatusLangkah = (item: (typeof langkah)[number]): string => {
    if (item.id === berikutnya) {
      return item.nilai === null
        ? `${t('dasbor.panduanStatusBerikutnya')} — ${t('dasbor.panduanStatusBelumTerukur')}`
        : t('dasbor.panduanStatusBerikutnya');
    }
    if (item.nilai === true) return t('dasbor.panduanStatusSelesai');
    if (item.nilai === null) return t('dasbor.panduanStatusBelumTerukur');
    return t('dasbor.panduanStatusMenunggu');
  };

  // Tampilan ciut (Collapsed Compact Bar)
  if (collapsed) {
    return (
      <div className="min-h-[48px] sm:pointer-fine:min-h-0 sm:pointer-fine:h-10 px-3 sm:px-5 bg-bg-surface-1/40 border border-border/80 rounded-card flex items-center justify-between gap-2 sm:gap-4 text-xs transition-colors shadow-sm">
        {/* Refaktor UI/UX Des 2026: di 320px judul dulu terpotong jadi
            "Pandua…" — kini judul boleh dua baris dan tombol buka
            menyusut ke ikon (nama aksesibelnya tetap aria-label). */}
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-text-secondary shrink-0" aria-hidden="true" />
          <span className="text-text-primary font-medium line-clamp-2 sm:truncate" title={t('dasbor.panduanJudul')}>
            {t('dasbor.panduanJudul')}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleCollapse}
            aria-label={t('dasbor.panduanBuka')}
            aria-expanded={false}
            className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[44px] sm:pointer-fine:min-h-[28px] text-xs text-text-secondary hover:text-white bg-bg-surface-1 hover:bg-bg-surface-2 border border-border rounded-md transition-colors cursor-pointer"
          >
            <span className="hidden min-[400px]:inline">{t('dasbor.panduanBuka')}</span>
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={dismissOnboarding}
            aria-label={t('dasbor.panduanTutupAria')}
            className="text-text-muted hover:text-white p-1 rounded-md hover:bg-bg-surface-2 transition-colors cursor-pointer min-w-[44px] min-h-[44px] sm:pointer-fine:min-w-[28px] sm:pointer-fine:min-h-[28px] inline-flex items-center justify-center"
            title={t('dasbor.panduanTutupPermanen')}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="bg-bg-surface-1/40 border border-border/80 rounded-card p-3 sm:p-5 shadow-sm relative transition-colors">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-6 h-6 shrink-0 rounded bg-bg-surface-2 border border-border-hover/60 flex items-center justify-center text-text-secondary">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            </div>
            <h3 className="text-sm font-medium text-text-primary tracking-tight">
              {t('dasbor.panduanJudul')}
            </h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleCollapse}
              aria-label={t('dasbor.panduanCiutkan')}
              aria-expanded={true}
              className="inline-flex items-center gap-1 px-2 py-1 min-h-[44px] sm:pointer-fine:min-h-[28px] whitespace-nowrap text-xs text-text-secondary hover:text-white rounded-md hover:bg-bg-surface-2 transition-colors cursor-pointer"
              title={t('dasbor.panduanCiutkanTitle')}
            >
              <span>{t('dasbor.panduanCiutkan')}</span>
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={dismissOnboarding}
              aria-label={t('dasbor.panduanTutupAria')}
              className="text-text-muted hover:text-white p-1 rounded-md hover:bg-bg-surface-2 transition-colors cursor-pointer min-w-[44px] min-h-[44px] sm:pointer-fine:min-w-[28px] sm:pointer-fine:min-h-[28px] inline-flex items-center justify-center"
              title={t('dasbor.panduanTutupPermanen')}
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* D05: setup selesai dan bukti respons pertama adalah
            dua keadaan terpisah — keduanya dinyatakan apa adanya,
            termasuk belum terukur saat sumbernya gagal. */}
        <div className="flex flex-wrap items-center gap-2 mt-3" role="status">
          <span
            className={`inline-flex items-center gap-1.5 text-label px-2 py-1 rounded-md border ${
              setupSelesai === true
                ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10'
                : 'text-text-secondary border-border bg-bg-surface-2/50'
            }`}
          >
            {setupSelesai === true && <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
            {labelSetup}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 text-label px-2 py-1 rounded-md border ${
              statusEfektif.buktiResponsPertama === true
                ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10'
                : 'text-text-secondary border-border bg-bg-surface-2/50'
            }`}
          >
            {statusEfektif.buktiResponsPertama === true && (
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {labelBukti}
          </span>
          {berikutnya !== null && (
            <span className="text-label text-text-muted">
              {t('dasbor.panduanLangkahBerikutnya')}:{' '}
              {t('dasbor.panduanLangkah', {
                nomor: langkah.find((item) => item.id === berikutnya)?.nomor ?? 0,
              })}
            </span>
          )}
        </div>

        {/* 4 Step Cards — Lean Zinc Cards; tepat satu langkah
            berikutnya disorot (tint + chip aksen + aria-current).
            B-1658: ubin tanpa bingkai/latar sendiri di keadaan
            biasa; affordance klik dari tint hover. */}
        {/* Butir 13: langkah adalah daftar berurutan; aksi navigasi
            tombol asli pada judul langkah, aria-current pada li —
            bukan div role=button berisi h4+paragraf. Klik kartu
            tetap peningkatan pointer. */}
        <ol className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 max-sm:gap-0 max-sm:divide-y max-sm:divide-border/40 mt-4">
          {langkah.map((item) => {
            const disorot = item.id === berikutnya;
            return (
              <li
                key={item.id}
                aria-current={disorot ? 'step' : undefined}
                onClick={() => onNavigate(item.tujuan)}
                className={`p-3 sm:rounded-lg hover:bg-bg-surface-2/50 cursor-pointer transition-colors space-y-1.5 group ${
                  disorot ? 'bg-bg-surface-2/60' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-label font-mono px-1.5 py-0.5 rounded bg-bg-surface-2 text-text-secondary border border-border-hover/60 font-medium">
                    {t('dasbor.panduanLangkah', { nomor: item.nomor })}
                  </span>
                  <item.Ikon className="w-3.5 h-3.5 text-text-muted group-hover:text-text-secondary transition-colors" aria-hidden="true" />
                </div>
                <h4 className="text-xs font-medium text-text-primary group-hover:text-white transition-colors">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNavigate(item.tujuan);
                    }}
                    className="text-left min-h-[44px] sm:pointer-fine:min-h-[28px] inline-flex items-center cursor-pointer rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                  >
                    {item.judul}
                  </button>
                </h4>
                <p className="text-label text-text-secondary leading-relaxed">{item.isi}</p>
                <span
                  className={`inline-flex items-center gap-1 text-label px-1.5 py-0.5 rounded border ${
                    disorot
                      ? 'text-accent-text border-accent/40 bg-accent/10 font-medium'
                      : item.nilai === true
                        ? 'text-emerald-400 border-emerald-500/30'
                        : 'text-text-muted border-border'
                  }`}
                >
                  {item.nilai === true && !disorot && (
                    <Check className="w-3 h-3" aria-hidden="true" />
                  )}
                  {labelStatusLangkah(item)}
                </span>
              </li>
            );
          })}
        </ol>

        {/* Tab Kode Instan */}
        <div className="mt-4 pt-4 border-t border-border/80">
          {/* D05: syarat + biaya uji dinyatakan di muka; uji
              hanya berjalan atas pilihan eksplisit pengguna. */}
          <p className="text-label text-text-secondary leading-relaxed mb-3">
            {t('dasbor.panduanUjiSyaratBiaya')}
          </p>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2">
              <Code2 className="w-3.5 h-3.5 text-text-secondary" aria-hidden="true" />
              <span className="text-xs font-medium text-text-primary">
                {t('dasbor.panduanTabKodeJudul')}
              </span>
            </div>

            {/* B-1673: bungkus relatif + pudar tepi kanan di ponsel —
                tab ke-4 ("Variabel Shell") dulu terpotong 25px tanpa
                petunjuk apa pun bahwa baris ini bisa digeser
                (scrollbar disembunyikan). */}
            <div className="relative">
              <div role="tablist" aria-label={t('dasbor.panduanContohKodeAria')} className="flex items-center gap-2 overflow-x-auto p-0.5 rounded-md bg-bg-surface-2/50 border border-border/60 scrollbar-none">
                {(Object.keys(CODE_SNIPPETS) as CodeTab[]).map((tab, idx, semua) => (
                  <button
                    key={tab}
                    type="button"
                    role="tab" id={`quickstart-tab-${tab}`} aria-controls="quickstart-tabpanel" aria-selected={activeCodeTab === tab}
                    tabIndex={activeCodeTab === tab ? 0 : -1}
                    onClick={() => setActiveCodeTab(tab)}
                    onKeyDown={(e) => {
                      // Butir 13 pola APG: panah/Home/End memindah
                      // fokus sekaligus mengaktifkan tab tujuan.
                      const tujuan =
                        e.key === 'ArrowRight' ? semua[(idx + 1) % semua.length]
                        : e.key === 'ArrowLeft' ? semua[(idx - 1 + semua.length) % semua.length]
                        : e.key === 'Home' ? semua[0]
                        : e.key === 'End' ? semua[semua.length - 1]
                        : null;
                      if (tujuan) {
                        e.preventDefault();
                        setActiveCodeTab(tujuan);
                        document.getElementById(`quickstart-tab-${tujuan}`)?.focus();
                      }
                    }}
                    className={`px-2 py-0.5 min-h-[44px] sm:pointer-fine:min-h-[28px] inline-flex items-center whitespace-nowrap shrink-0 text-xs font-mono rounded transition-colors cursor-pointer ${
                      activeCodeTab === tab
                        ? 'bg-bg-surface-2 text-accent-text font-medium border border-accent/30'
                        : 'text-text-secondary hover:text-white border border-transparent'
                    }`}
                  >
                    {CODE_SNIPPETS[tab].label}
                  </button>
                ))}
              </div>
              <div
                className="pointer-events-none absolute inset-y-px right-px w-8 rounded-r-md bg-gradient-to-l from-bg-surface-2/50 to-transparent sm:hidden"
                aria-hidden="true"
              />
            </div>
          </div>

          <div role="tabpanel" id="quickstart-tabpanel" aria-labelledby={`quickstart-tab-${activeCodeTab}`} className="relative rounded-md bg-bg-base border border-border overflow-hidden font-mono text-xs">
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-border bg-bg-surface-1/60 text-label text-text-secondary">
              <span>{t('dasbor.panduanIntegrasiLabel', { label: CODE_SNIPPETS[activeCodeTab].label })}</span>
              <button
                type="button"
                onClick={() => handleCopyCodeSnippet(CODE_SNIPPETS[activeCodeTab].code, activeCodeTab)}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 min-h-[44px] sm:pointer-fine:min-h-[28px] rounded text-label text-text-secondary hover:text-white hover:bg-bg-surface-2 transition-colors cursor-pointer"
              >
                {codeCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    <span className="text-emerald-400">{t('dasbor.panduanTersalin')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('dasbor.panduanSalinKode')}</span>
                  </>
                )}
              </button>
            </div>
            <pre className="p-3 overflow-x-auto text-text-secondary leading-relaxed text-label scrollbar-thin">
              {CODE_SNIPPETS[activeCodeTab].code}
            </pre>
          </div>
        </div>

        {/* Strip Resep Cepat 1-Klik */}
        <div className="mt-4 pt-4 border-t border-border/80">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-medium text-text-secondary tracking-wide flex items-center gap-1.5 font-mono">
              <Sparkles className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
              {t('dasbor.panduanResepJudul')}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-sm:gap-0 max-sm:divide-y max-sm:divide-border/40">
            <button
              type="button"
              onClick={() => setSelectedRecipe('coding')}
              className="p-3 sm:rounded-lg hover:bg-bg-surface-2/50 transition-colors text-left group cursor-pointer"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-medium text-text-primary group-hover:text-white transition-colors inline-flex items-center gap-1.5">
                  <Wrench className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
                  {t('dasbor.panduanAsistenKode')}
                </span>
                <span className="text-label px-1.5 py-0.5 rounded bg-bg-surface-2 text-text-secondary border border-border-hover/60 font-mono">
                  Claude / Codex
                </span>
              </div>
              <p className="text-label text-text-secondary leading-relaxed">
                {t('dasbor.panduanAsistenKodeIsi')}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setSelectedRecipe('budget')}
              className="p-3 sm:rounded-lg hover:bg-bg-surface-2/50 transition-colors text-left group cursor-pointer"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-medium text-text-primary group-hover:text-white transition-colors inline-flex items-center gap-1.5">
                  <Coins className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
                  {t('dasbor.panduanHematBiaya')}
                </span>
                <span className="text-label px-1.5 py-0.5 rounded bg-bg-surface-2 text-text-secondary border border-border-hover/60 font-mono">
                  DeepSeek / Groq
                </span>
              </div>
              <p className="text-label text-text-secondary leading-relaxed">
                {t('dasbor.panduanHematBiayaIsi')}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setSelectedRecipe('uptime')}
              className="p-3 sm:rounded-lg hover:bg-bg-surface-2/50 transition-colors text-left group cursor-pointer"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-medium text-text-primary group-hover:text-white transition-colors inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
                  {t('dasbor.panduanAntiGangguan')}
                </span>
                <span className="text-label px-1.5 py-0.5 rounded bg-bg-surface-2 text-text-secondary border border-border-hover/60 font-mono">
                  {t('dasbor.panduanFailoverOtomatis')}
                </span>
              </div>
              <p className="text-label text-text-secondary leading-relaxed">
                {t('dasbor.panduanAntiGangguanIsi')}
              </p>
            </button>
          </div>
        </div>
      </div>

      {/* Modal Panduan Resep 1-Klik */}
      <Modal
        isOpen={!!selectedRecipe}
        onClose={() => setSelectedRecipe(null)}
        title={
          selectedRecipe === 'coding'
            ? t('dasbor.panduanResepCodingJudul')
            : selectedRecipe === 'budget'
            ? t('dasbor.panduanResepBudgetJudul')
            : t('dasbor.panduanResepUptimeJudul')
        }
        maxWidth="2xl"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button variant="ghost" size="sm" onClick={() => setSelectedRecipe(null)}>
              {t('umum.tutup')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                const target =
                  selectedRecipe === 'coding' ? '/access/cli' : '/gateway/routing';
                setSelectedRecipe(null);
                onNavigate(target);
              }}
              icon={<ChevronRight className="w-4 h-4" aria-hidden="true" />}
            >
              {selectedRecipe === 'coding' ? t('dasbor.panduanBukaPengaturanCli') : t('dasbor.panduanAturPerutean')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          {selectedRecipe === 'coding' && (
            <>
              <div className="p-3 rounded-lg bg-bg-surface-1 border border-border text-text-secondary leading-relaxed">
                {t('dasbor.panduanDuaProtokolAwal')}<strong>{t('dasbor.panduanDuaProtokol')}</strong>{t('dasbor.panduanDuaProtokolTengah')}
                <code className="font-mono text-text-primary">/v1/chat/completions</code>{t('dasbor.panduanDuaProtokolTengah2')}
                <code className="font-mono text-text-primary">/v1/messages</code>{t('dasbor.panduanDuaProtokolAkhir')}
              </div>

              <div className="space-y-2">
                <h3 className="font-medium text-text-primary">{t('dasbor.panduanParameterSambungan')}</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-label">
                  <div className="p-2.5 rounded-md bg-bg-surface-1 border border-border">
                    <span className="text-text-muted block text-label">{t('dasbor.panduanEndpointOpenAi')}</span>
                    <span className="text-text-primary">{asal}/v1</span>
                  </div>
                  <div className="p-2.5 rounded-md bg-bg-surface-1 border border-border">
                    <span className="text-text-muted block text-label">{t('dasbor.panduanEndpointAnthropic')}</span>
                    <span className="text-text-primary">{asal}</span>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-medium text-text-primary">{t('dasbor.panduanEksporShell')}</h3>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyRecipeText(
                        `export OPENAI_BASE_URL="${asal}/v1"\nexport ANTHROPIC_BASE_URL="${asal}"\nexport OPENAI_API_KEY="${kunciPlaceholder}"\nexport ANTHROPIC_API_KEY="${kunciPlaceholder}"`,
                        'coding',
                      )
                    }
                    className="inline-flex items-center gap-1 min-h-[44px] sm:pointer-fine:min-h-[28px] px-2 py-0.5 rounded hover:bg-bg-surface-2 text-label text-text-secondary hover:text-white font-mono cursor-pointer"
                  >
                    {recipeCopied ? (
                      <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>{recipeCopied ? t('dasbor.panduanTersalin') : t('dasbor.panduanSalinCuplikan')}</span>
                  </button>
                </div>
                <pre className="p-3 rounded-md bg-bg-surface-1 border border-border font-mono text-label text-text-secondary overflow-x-auto leading-relaxed">
{`export OPENAI_BASE_URL="${asal}/v1"
export ANTHROPIC_BASE_URL="${asal}"
export OPENAI_API_KEY="${kunciPlaceholder}"
export ANTHROPIC_API_KEY="${kunciPlaceholder}"`}
                </pre>
              </div>
            </>
          )}

          {selectedRecipe === 'budget' && (
            <>
              <div className="p-3 rounded-lg bg-bg-surface-1 border border-border text-text-secondary leading-relaxed">
                {t('dasbor.panduanHematIsiAwal')}<strong>90%</strong>{t('dasbor.panduanHematIsiAkhir')}
              </div>

              <div className="space-y-2">
                <h3 className="font-medium text-text-primary">{t('dasbor.panduanLangkahPenerapan')}</h3>
                <ol className="list-decimal list-inside space-y-1.5 text-text-secondary">
                  <li>
                    {t('dasbor.panduanBudgetLangkah1Awal')}<strong className="text-text-primary">{t('dasbor.panduanMenuPenyedia')}</strong>{t('dasbor.panduanBudgetLangkah1Akhir')}
                  </li>
                  <li>
                    {t('dasbor.panduanMenuPeruteanAwal')}<strong className="text-text-primary">{t('dasbor.panduanMenuPerutean')}</strong>{t('dasbor.panduanMenuPeruteanAkhir')}
                  </li>
                  <li>
                    {t('dasbor.panduanBudgetLangkah3')}
                  </li>
                </ol>
              </div>
            </>
          )}

          {selectedRecipe === 'uptime' && (
            <>
              <div className="p-3 rounded-lg bg-bg-surface-1 border border-border text-text-secondary leading-relaxed">
                {t('dasbor.panduanUptimeIsi')}
              </div>

              <div className="space-y-2">
                <h3 className="font-medium text-text-primary">{t('dasbor.panduanLangkahPengaktifan')}</h3>
                <ol className="list-decimal list-inside space-y-1.5 text-text-secondary">
                  <li>
                    {t('dasbor.panduanUptimeLangkah1')}
                  </li>
                  <li>
                    {t('dasbor.panduanMenuPeruteanAwal')}<strong className="text-text-primary">{t('dasbor.panduanMenuPerutean')}</strong>{t('dasbor.panduanMenuPeruteanAkhir')}
                  </li>
                  <li>
                    {t('dasbor.panduanUptimeLangkah3')}
                  </li>
                </ol>
              </div>
            </>
          )}
        </div>
      </Modal>
    </>
  );
};
