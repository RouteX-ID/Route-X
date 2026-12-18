import React, { useState } from 'react';
import {
  Terminal,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Key,
  Eye,
  EyeOff,
  Check,
  RefreshCw,
  Activity,
  Copy,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { Badge } from '../common/Badge';
import { statusKonfigurasiTool } from './statusTool';
import { Button } from '../common/Button';
import { Select } from '../common/Select';
import type { CLITool, Model, RoutingRule } from '../../types';
import type { ToolConfig, DiagStatus, ComboOption } from './types';
import { getToolCompleteSnippet, labelKategoriCli } from './types';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import type { NilaiInterpolasi } from '../../lib/bahasa/inti';

export interface CLIToolCardProps {
  tool: CLITool;
  config: ToolConfig;
  models: Model[];
  rules: RoutingRule[];
  dynamicComboOptions: ComboOption[];
  // B-512: penanda sumber pendamping yang GAGAL dimuat di halaman
  // (B-225). Daftar kosong dari sumber yang gagal BUKAN katalog
  // kosong — klaim definitif "belum ada … terdaftar" digerbang
  // penanda ini supaya tidak bertabrakan dengan banner kegagalan
  // halaman di layar yang sama.
  modelsGagal?: boolean;
  rulesGagal?: boolean;
  userApiKey: string;
  publicBaseURL: string;
  isApplying: boolean;
  // CL01 (B-1930): pasangan host terbaru yang bertabrakan dengan
  // draf operator pada pindai ulang; draf dipertahankan.
  konflikPindai?: { mode: ToolConfig['mode']; target: string };
  // Pesan apply disimpan pemanggil sebagai kunci+nilai agar ikut
  // saklar bahasa (pola PR-I2/I4).
  successMsg: { kunci: KunciBahasa; nilai?: Record<string, string> } | undefined;
  warningMsg?: { kunci: KunciBahasa; nilai?: NilaiInterpolasi } | undefined;
  diag: DiagStatus | undefined;
  copiedKey: string | null;
  onModeChange: (toolId: string, mode: 'model_only' | 'routing' | 'combo') => void;
  onTargetChange: (toolId: string, target: string) => void;
  onApiKeyChange: (toolId: string, apiKey: string) => void;
  onApply: (toolId: string) => void;
  onTestConnection: (tool: CLITool) => void;
  onCopy: (text: string, key: string) => void;
}

export const CLIToolCard: React.FC<CLIToolCardProps> = ({
  tool,
  config,
  models,
  rules,
  dynamicComboOptions,
  modelsGagal = false,
  rulesGagal = false,
  userApiKey,
  publicBaseURL,
  isApplying,
  konflikPindai,
  successMsg,
  warningMsg,
  diag,
  copiedKey,
  onModeChange,
  onTargetChange,
  onApiKeyChange,
  onApply,
  onTestConnection,
  onCopy,
}) => {
  const { t } = useBahasa();
  // Pesan diagnostik dirender dari keadaan, bukan teks beku:
  // sukses dari latency, galat frontend dari kunci, galat hulu
  // mentah apa adanya (Blacksmith ronde 1 PR #170 temuan 5).
  const pesanDiag = !diag
    ? undefined
    : diag.ok
      ? diag.status === undefined
        ? // Tanpa status tidak ada angka yang boleh ditampilkan —
          // label polos, bukan "200 OK" karangan.
          t('cli.terhubung')
        : t('cli.terhubungStatus', {
            // B-1932: status sebenarnya; "OK" hanya untuk 200.
            // CL06 (B-1953): tanpa angka latensi di kalimat — satu
            // label durasi di sisi kanan kotak diagnostik.
            status: diag.status === 200 ? '200 OK' : String(diag.status),
          })
      : diag.kunci
        ? t(diag.kunci, diag.nilai)
        : diag.message;
  const [showKey, setShowKey] = useState(false);
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const completeSnippet = getToolCompleteSnippet(tool, config, models, userApiKey, publicBaseURL);
  // B-1586: snippet kosong berarti tool tidak punya permukaan env
  // (atau tidak didukung gateway) — kotak snippet dan tombol Salin
  // snippet tidak ditampilkan; Terapkan ke CLI (jalur berkas) tetap
  // ditawarkan.
  const punyaSnippet = completeSnippet !== '';
  // Kejujuran katalog: tool yang secara arsitektur tidak dapat
  // diarahkan ke gateway ditampilkan apa adanya — tanpa tawaran
  // Configure, snippet, atau tombol Terapkan yang akan mengklaim
  // dukungan yang tidak ada.
  const tidakDidukung = tool.gateway_supported === false;

  // B-692 (Fase 35): gerbang Terapkan PER MODE atas sumber
  // models — pada mode model_only target yang akan dikirim
  // berasal dari daftar model; saat sumber itu gagal pada
  // Pindai Ulang, target di kartu bisa basi/tidak terlihat
  // operator (daftar tertukar kotak galat), jadi Terapkan
  // dibekukan. Mode routing/combo tidak memakai daftar model
  // untuk targetnya dan tidak ikut dibekukan.
  // B-712 (Fase 36): simetri pasangannya — target mode
  // routing/combo berasal dari sumber rules; saat rules gagal,
  // Terapkan mode itu dibekukan dengan alasan yang sama.
  const terapkanTerkunci =
    (config.mode === 'model_only' && modelsGagal) ||
    ((config.mode === 'routing' || config.mode === 'combo') && rulesGagal);

  // B-1084: label mode kanonis — sama dengan getRuleMode
  // (components/routing/types.ts): satu mode, satu label
  // di kartu CLI, kartu aturan, drawer, dan panduan.
  const modeLabels: Record<'model_only' | 'routing' | 'combo', string> = {
    model_only: t('cli.modeModelSaja'),
    routing: t('cli.modePeruteanCerdas'),
    combo: t('cli.modeCombo'),
  };

  return (
    <div
      key={tool.id}
      // B-1064: redaman opacity-75 utuh pada kartu belum terpasang
      // DIHAPUS — kompositnya menjatuhkan teks redup ke ±3,9:1 di atas
      // bg-base (di bawah AA 4,5:1). Keadaan belum terpasang sudah
      // dikodekan lencana "Belum Ada" + ikon redup; teks kini token
      // PENUH: redup 6,00:1, sekunder 9,05:1, primer 15,03:1 di atas
      // bg-base (dikunci kontras-token.spec.ts B-1064).
      className="py-5 flex flex-col justify-between"
    >
      <div className="space-y-3">
        {/* Header Kartu: Icon, Nama, Kategori & Status Badge */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-inner flex items-center justify-center shrink-0 border ${
                tool.installed
                  ? 'bg-bg-surface-2 border-border text-text-primary'
                  : 'bg-bg-surface-3 border-border text-text-muted'
              }`}
            >
              <Terminal className="w-5 h-5 text-accent-text" />
            </div>
            <div className="truncate">
              <h3 className="text-base font-semibold text-text-primary tracking-tight truncate">
                {tool.name}
              </h3>
              <span className="text-label font-mono text-text-muted block truncate">
                {labelKategoriCli(tool.category)}
              </span>
            </div>
          </div>

          {/* Status Badge Minimalis */}
          <div className="shrink-0 pt-0.5">
            {tidakDidukung ? (
              <Badge variant="warn" className="gap-1 font-medium">
                <AlertTriangle className="w-3 h-3" />
                {t('cli.tidakDapatDiarahkan')}
              </Badge>
            ) : statusKonfigurasiTool(tool) === 'terkonfigurasi-routex' ? (
              <Badge variant="lime" className="gap-1 font-medium">
                <CheckCircle2 className="w-3 h-3" />
                {t('cli.terarahKeRoutexBadge')}
              </Badge>
            ) : statusKonfigurasiTool(tool) === 'belum-dikonfigurasi' ? (
              <Badge variant="warn" className="gap-1 font-medium">
                <AlertTriangle className="w-3 h-3" />
                {t('cli.terpasangBelumDikonfigurasiBadge')}
              </Badge>
            ) : (
              <Badge variant="neutral" className="gap-1 text-text-muted">
                <XCircle className="w-3 h-3" />
                {t('cli.belumAda')}
              </Badge>
            )}
          </div>
        </div>

        {/* Deskripsi Singkat */}
        <p className="text-xs text-text-secondary line-clamp-2 leading-relaxed" title={tool.description}>
          {tool.description}
        </p>

        {/* Alasan jujur untuk tool yang tidak dapat diarahkan ke gateway */}
        {tidakDidukung && (
          <p className="text-xs text-text-muted leading-relaxed">
            {tool.unsupported_reason || t('cli.alatTidakDapatDiarahkan')}
          </p>
        )}

        {/* Box Command 1-Baris Siap Salin di Kartu Muka.
            B-1673: kotak ini TANPA tombol salin sendiri — dulu ada
            dua kontrol salin untuk cuplikan yang sama (ikon di kotak
            ini + tombol "Salin" di bar aksi bawah); satu-satunya
            kontrol salin kini tombol berlabel di bar aksi
            (aria-label dinamis B-1669). Teks tetap select-all. */}
        {!tidakDidukung && punyaSnippet && (
        <div className="bg-bg-surface-2 p-2.5 rounded-inner border border-border flex items-center justify-between text-xs font-mono">
          <span className="truncate pr-2 text-text-secondary select-all font-mono">
            {completeSnippet.split('\n')[0] || `export ${tool.env_var_api_key || 'API_KEY'}=...`}
          </span>
        </div>
        )}

        {/* Ringkasan Konfigurasi Aktif */}
        {!tidakDidukung && (
        <div className="flex items-center justify-between text-xs font-mono text-text-muted pt-0.5">
          <span className="truncate">
            {t('cli.modeLabel')}{' '}
            <strong className="text-text-secondary font-medium">
              {modeLabels[config.mode]}
            </strong>
            {config.target ? ` (${config.target})` : ''}
          </span>
          <button
            type="button"
            onClick={() => setIsConfigOpen(!isConfigOpen)}
            className="inline-flex items-center gap-1 min-h-[28px] text-label text-text-muted hover:text-white transition-colors cursor-pointer ml-2 shrink-0"
            aria-label={isConfigOpen ? t('cli.ciutkanKonfigurasiTarget') : t('cli.bukaKonfigurasiTarget')}
            aria-expanded={isConfigOpen}
          >
            <span>{isConfigOpen ? t('umum.tutup') : t('cli.ubah')}</span>
            {isConfigOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </div>
        )}

        {/* CL01: konflik pindai ulang dekat ringkasan — bedakan
            nilai host terbaru dari draf yang akan dikirim Terapkan,
            tanpa mengganti pilihan operator diam-diam. */}
        {!tidakDidukung && konflikPindai && (
          <p
            role="status"
            className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-inner p-2.5 leading-relaxed"
          >
            {t('cli.konflikPindaiUlang', {
              nilai: `${modeLabels[konflikPindai.mode]} (${konflikPindai.target})`,
            })}
          </p>
        )}

        {/* Collapsible Accordion: Konfigurasi Target & Mode */}
        {!tidakDidukung && isConfigOpen && (
          <div className="space-y-3 pt-3 border-t border-border animate-fade-in">
              <div>
                {/* B-938: judul grup mode, BUKAN <label> — grup tiga
                    tombol aria-pressed bukan satu kontrol labelable,
                    jadi <span> berkelas identik (pola B-831). */}
                <span className="text-xs font-medium text-text-secondary block mb-1.5">
                  {t('cli.modeKonfigurasi')}
                </span>
                <div className="grid grid-cols-3 gap-2 p-1 bg-bg-surface-2 rounded-nav border border-border">
                  <button
                    type="button"
                    aria-pressed={config.mode === 'model_only'}
                    onClick={() => onModeChange(tool.id, 'model_only')}
                    className={`text-label py-1 px-1.5 min-h-[28px] rounded font-medium transition-all cursor-pointer ${
                      config.mode === 'model_only'
                        ? 'bg-bg-surface-3 text-white font-semibold'
                        : 'text-text-muted hover:text-white'
                    }`}
                    title={t('cli.modeModelTitle')}
                  >
                    {t('cli.modeModelTombol')}
                  </button>

                  <button
                    type="button"
                    aria-pressed={config.mode === 'routing'}
                    onClick={() => onModeChange(tool.id, 'routing')}
                    className={`text-label py-1 px-1.5 min-h-[28px] rounded font-medium transition-all cursor-pointer ${
                      config.mode === 'routing'
                        ? 'bg-bg-surface-3 text-white font-semibold'
                        : 'text-text-muted hover:text-white'
                    }`}
                    title={t('cli.modePeruteanTitle')}
                  >
                    {t('cli.modePeruteanTombol')}
                  </button>

                  <button
                    type="button"
                    aria-pressed={config.mode === 'combo'}
                    onClick={() => onModeChange(tool.id, 'combo')}
                    className={`text-label py-1 px-1.5 min-h-[28px] rounded font-medium transition-all cursor-pointer ${
                      config.mode === 'combo'
                        ? 'bg-bg-surface-3 text-white font-semibold'
                        : 'text-text-muted hover:text-white'
                    }`}
                    title={t('cli.modeComboTitle')}
                  >
                    {t('cli.modeComboTombol')}
                  </button>
                </div>
              </div>

              {/* Target Selector Dropdown Sesuai Mode */}
              <div>
                <label htmlFor={`cli-target-${tool.id}`} className="text-xs font-medium text-text-secondary block mb-1.5">
                  {config.mode === 'model_only' && t('cli.targetModel')}
                  {config.mode === 'routing' && t('cli.targetAturanPerutean')}
                  {config.mode === 'combo' && t('cli.targetCombo')}
                </label>

                {config.mode === 'model_only' &&
                  (models.length > 0 ? (
                    <Select
                      id={`cli-target-${tool.id}`}
                      value={config.target}
                      onChange={(val) => onTargetChange(tool.id, val)}
                      options={models.map((m) => ({
                        value: m.model_id,
                        label: `${m.display_name || m.model_id} (${m.family || 'universal'})`,
                      }))}
                    />
                  ) : (
                    <div className="p-2.5 rounded bg-amber-500/10 border border-amber-500/20 text-label text-amber-400">
                      {modelsGagal
                        ? t('cli.daftarModelGagalKatalog')
                        : t('cli.belumAdaModelKatalog')}
                    </div>
                  ))}

                {config.mode === 'routing' &&
                  (rules.length > 0 ? (
                    <Select
                      id={`cli-target-${tool.id}`}
                      value={config.target}
                      onChange={(val) => onTargetChange(tool.id, val)}
                      options={rules.map((r) => ({
                        value: r.name,
                        label: `${r.name} (${r.strategy})`,
                      }))}
                    />
                  ) : (
                    <div className="p-2.5 rounded bg-amber-500/10 border border-amber-500/20 text-label text-amber-400">
                      {rulesGagal
                        ? t('cli.daftarAturanGagal')
                        : t('cli.belumAdaAturanPerutean')}
                    </div>
                  ))}

                {config.mode === 'combo' &&
                  (dynamicComboOptions.length > 0 ? (
                    <div className="space-y-2">
                      <Select
                        id={`cli-target-${tool.id}`}
                        value={config.target}
                        onChange={(val) => onTargetChange(tool.id, val)}
                        options={dynamicComboOptions}
                      />
                      <div className="p-2 rounded bg-bg-surface-2 border border-border text-label font-mono space-y-1">
                        <div className="text-text-muted flex items-center justify-between">
                          <span>{t('cli.alurKaskade')}</span>
                          <span className="text-text-primary font-medium">Auto-Failover</span>
                        </div>
                        <div className="flex items-center gap-1.5 overflow-x-auto py-0.5">
                          <span className="px-1.5 py-0.5 rounded bg-bg-surface-3 border border-border text-white whitespace-nowrap">
                            {tool.name}
                          </span>
                          <span className="text-text-muted">➔</span>
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 whitespace-nowrap">
                            {config.target || t('cli.comboTerpilih')}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-2.5 rounded bg-amber-500/10 border border-amber-500/20 text-label text-amber-400">
                      {rulesGagal
                        ? t('cli.daftarAturanComboGagal')
                        : t('cli.belumAdaAturanCombo')}
                    </div>
                  ))}
              </div>

              {/* Kunci API Khusus Tool (Opsional) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor={`cli-apikey-${tool.id}`} className="text-label font-medium text-text-muted flex items-center gap-1">
                    <Key className="w-3 h-3 text-accent-text" />
                    {t('cli.kunciApiKhusus')}
                  </label>
                  {config.apiKey ? (
                    <span className="text-label text-accent-text font-mono font-medium">{t('cli.kustom')}</span>
                  ) : userApiKey ? (
                    <span className="text-label text-emerald-400 font-mono">{t('cli.memakaiGlobal')}</span>
                  ) : (
                    <span className="text-label text-text-muted font-mono">{t('cli.opsional')}</span>
                  )}
                </div>
                <div className="relative">
                  <input
                    id={`cli-apikey-${tool.id}`}
                    type={showKey ? 'text' : 'password'}
                    autoComplete="off"
                    placeholder={
                      userApiKey
                        ? t('cli.memakaiKunciGlobal')
                        : t('cli.isiKunciPlaceholder', {
                            variabel: tool.env_var_api_key || t('cli.kunciApiPlaceholder'),
                          })
                    }
                    value={config.apiKey}
                    onChange={(e) => onApiKeyChange(tool.id, e.target.value)}
                    className="w-full bg-bg-surface-2 border border-border rounded px-2.5 py-1 min-h-[44px] sm:min-h-[38px] text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono pr-12 sm:pr-8"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey(!showKey)}
                    aria-pressed={showKey}
                    className="absolute right-[1px] top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 inline-flex items-center justify-center text-text-muted hover:text-white cursor-pointer"
                    title={showKey ? t('cli.sembunyikan') : t('cli.tampilkan')}
                    aria-label={showKey ? t('cli.sembunyikanKunciApi') : t('cli.tampilkanKunciApi')}
                  >
                    {showKey ? (
                      <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
          </div>
        )}
      </div>

      {/* Action Buttons & Real Live Diagnostics */}
      {!tidakDidukung && (
      <div className="mt-4 pt-3 border-t border-border space-y-2">
        {/* B-969: umpan-balik apply + hasil diagnostik muncul (dan
            pesan sukses hilang) asinkron — semuanya live region sopan
            role="status" + aria-live="polite" (pola DashboardHero/
            BackupTab) agar terumumkan ke teknologi bantu. */}
        {successMsg && (
          <div role="status" aria-live="polite" className="p-2 rounded bg-accent/10 border border-accent/30 text-label font-mono text-accent-text flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5 flex-shrink-0" />
            {/* T-05: pola judul + isi S-04 — banner sukses konfigurasi
                kini berjudul tetap, isi pesan dari pemanggil tidak
                berubah. */}
            <span>
              <span className="font-semibold">{t('cli.konfigurasiCliDisimpan')}</span>{' '}
              {t(successMsg.kunci, successMsg.nilai)}
            </span>
          </div>
        )}

        {warningMsg && (
          <div role="status" aria-live="polite" className="p-2 rounded bg-amber-500/10 border border-amber-500/30 text-label font-mono text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
            <span>
              {t('cli.konfigurasiBelumTerverifikasi', {
                pesan: t(warningMsg.kunci, warningMsg.nilai),
              })}
            </span>
          </div>
        )}

        {/* Hasil Live Diagnostics */}
        {diag && (
          <div
            role="status"
            aria-live="polite"
            className={`p-2 rounded text-label font-mono flex items-center justify-between gap-1.5 border ${
              diag.testing
                ? 'bg-bg-surface-2 border-border text-text-muted'
                : diag.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : 'bg-red-500/10 border-red-500/30 text-red-400'
            }`}
          >
            <div className="flex items-center gap-1.5 truncate">
              {diag.testing ? (
                <RefreshCw className="w-3 h-3 animate-spin text-accent-text" />
              ) : diag.ok ? (
                <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0 text-emerald-400" />
              ) : (
                <XCircle className="w-3.5 h-3.5 flex-shrink-0 text-red-400" />
              )}
              {/* B-1207: pesan diagnostik terpotong tanpa jalur baca penuh —
                  kotak ini bukan elemen interaktif dan tidak ada tampilan
                  lain yang menggema pesannya, jadi span membawa title ==
                  pesan penuh (pola B-890); saat testing title kosong. */}
              <span className="truncate" title={diag.testing ? undefined : pesanDiag}>
                {diag.testing ? t('cli.mengujiSambunganInferensi') : pesanDiag}
              </span>
            </div>
            {diag.latency !== undefined && !diag.testing && (
              // B-1070: tanpa opacity-80 — redaman itu menjatuhkan
              // teks red-400 cabang gagal ke 3,99:1 di atas tint
              // red-500/10 (di bawah AA 4,5:1); penuh 5,48:1,
              // sama dengan warna pesan di kotak ini. Dikunci di
              // kontras-token.spec.ts.
              <span className="text-label font-bold whitespace-nowrap shrink-0">{diag.latency} ms</span>
            )}
          </div>
        )}

        {!tidakDidukung && (
        <div className="flex items-center gap-2">
          {/* Tombol Terapkan ke CLI */}
          <Button
            variant="primary"
            size="sm"
            className="flex-1 text-xs min-h-[44px] sm:min-h-[36px] font-semibold cursor-pointer"
            disabled={isApplying || terapkanTerkunci}
            onClick={() => onApply(tool.id)}
            title={
              terapkanTerkunci
                ? config.mode === 'model_only'
                  ? t('cli.terapkanTerkunciModel')
                  : t('cli.terapkanTerkunciAturan')
                : t('cli.terapkanTitle')
            }
          >
            {isApplying ? (
              <>
                <RefreshCw className="w-3 h-3 animate-spin mr-1.5" />
                {t('cli.menerapkan')}
              </>
            ) : (
              t('cli.terapkanKeCli')
            )}
          </Button>

          {/* Tombol Uji Sambungan Inferensi Real */}
          <button
            type="button"
            onClick={() => onTestConnection(tool)}
            disabled={diag?.testing}
            title={t('cli.ujiSambunganTitle')}
            aria-label={t('cli.ujiSambunganAria', { nama: tool.name })}
            className="min-h-[44px] sm:min-h-[36px] px-2.5 rounded-inner bg-bg-surface-2 hover:bg-bg-surface-3 border border-border text-xs text-text-secondary hover:text-white transition-all flex items-center gap-1 font-mono cursor-pointer"
          >
            {diag?.testing ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-accent-text" aria-hidden="true" />
            ) : (
              <>
                <Activity className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
                <span className="text-label">{t('cli.uji')}</span>
              </>
            )}
          </button>

          {/* Tombol Salin Snippet Shell — hanya bila tool punya
              permukaan env (B-1586). */}
          {punyaSnippet && (
          <Button
            variant="secondary"
            size="sm"
            className="min-h-[44px] sm:min-h-[36px] min-w-[44px] sm:min-w-0 px-2.5 text-xs gap-1 font-mono text-text-primary cursor-pointer"
            title={t('cli.salinVariabelTitle')}
            aria-label={copiedKey === `snippet-${tool.id}` ? t('cli.variabelTersalinAria', { nama: tool.name }) : t('cli.salinVariabelAria', { nama: tool.name })}
            onClick={() => onCopy(completeSnippet, `snippet-${tool.id}`)}
          >
            {copiedKey === `snippet-${tool.id}` ? (
              <>
                <Check className="w-3.5 h-3.5 text-accent-text" />
                <span className="hidden sm:inline">{t('cli.tersalin')}</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-text-muted" />
                <span className="hidden sm:inline">{t('cli.salin')}</span>
              </>
            )}
          </Button>
          )}
        </div>
        )}
      </div>
      )}
    </div>
  );
};
