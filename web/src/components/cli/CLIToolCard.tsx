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
  successMsg: string | undefined;
  warningMsg?: string | undefined;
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
    model_only: 'Model Saja',
    routing: 'Perutean Cerdas',
    combo: 'Failover & Kaskade Combo',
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
      <div className="space-y-3.5">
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
              <span className="text-[11px] font-mono text-text-muted block truncate">
                {labelKategoriCli(tool.category)}
              </span>
            </div>
          </div>

          {/* Status Badge Minimalis */}
          <div className="shrink-0 pt-0.5">
            {tidakDidukung ? (
              <Badge variant="warn" className="gap-1 font-medium">
                <AlertTriangle className="w-3 h-3" />
                Tidak Dapat Diarahkan ke Gateway
              </Badge>
            ) : statusKonfigurasiTool(tool) === 'terkonfigurasi-routex' ? (
              <Badge variant="lime" className="gap-1 font-medium">
                <CheckCircle2 className="w-3 h-3" />
                Terarah ke Route-X
              </Badge>
            ) : statusKonfigurasiTool(tool) === 'belum-dikonfigurasi' ? (
              <Badge variant="warn" className="gap-1 font-medium">
                <AlertTriangle className="w-3 h-3" />
                Terpasang · Belum Dikonfigurasi
              </Badge>
            ) : (
              <Badge variant="neutral" className="gap-1 text-text-muted">
                <XCircle className="w-3 h-3" />
                Belum Ada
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
            {tool.unsupported_reason ||
              'Alat ini tidak dapat diarahkan ke gateway Route-X.'}
          </p>
        )}

        {/* Box Command 1-Baris Siap Salin di Kartu Muka */}
        {!tidakDidukung && punyaSnippet && (
        <div className="bg-bg-surface-2 p-2.5 rounded-inner border border-border flex items-center justify-between text-xs font-mono">
          <span className="truncate pr-2 text-text-secondary select-all font-mono">
            {completeSnippet.split('\n')[0] || `export ${tool.env_var_api_key || 'API_KEY'}=...`}
          </span>
          <button
            type="button"
            onClick={() => onCopy(completeSnippet, `snippet-${tool.id}`)}
            className="p-1 min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded text-text-muted hover:text-white hover:bg-bg-surface-3 transition-colors cursor-pointer shrink-0"
            title="Salin perintah lengkap"
            aria-label={`Salin perintah untuk ${tool.name}`}
          >
            {copiedKey === `snippet-${tool.id}` ? (
              <Check className="w-3.5 h-3.5 text-accent-text" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
        )}

        {/* Ringkasan Konfigurasi Aktif */}
        {!tidakDidukung && (
        <div className="flex items-center justify-between text-xs font-mono text-text-muted pt-0.5">
          <span className="truncate">
            Mode:{' '}
            <strong className="text-text-secondary font-medium">
              {modeLabels[config.mode]}
            </strong>
            {config.target ? ` (${config.target})` : ''}
          </span>
          <button
            type="button"
            onClick={() => setIsConfigOpen(!isConfigOpen)}
            className="inline-flex items-center gap-1 min-h-[28px] text-[11px] text-text-muted hover:text-white transition-colors cursor-pointer ml-2 shrink-0"
            aria-label={isConfigOpen ? "Ciutkan konfigurasi target" : "Buka konfigurasi target"}
            aria-expanded={isConfigOpen}
          >
            <span>{isConfigOpen ? 'Tutup' : 'Ubah'}</span>
            {isConfigOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </div>
        )}

        {/* Collapsible Accordion: Konfigurasi Target & Mode */}
        {!tidakDidukung && isConfigOpen && (
          <div className="space-y-3 pt-3 border-t border-border animate-fade-in">
              <div>
                {/* B-938: judul grup mode, BUKAN <label> — grup tiga
                    tombol aria-pressed bukan satu kontrol labelable,
                    jadi <span> berkelas identik (pola B-831). */}
                <span className="text-xs font-medium text-text-secondary block mb-1.5">
                  Mode Konfigurasi:
                </span>
                <div className="grid grid-cols-3 gap-2 p-1 bg-bg-surface-2 rounded-nav border border-border">
                  <button
                    type="button"
                    aria-pressed={config.mode === 'model_only'}
                    onClick={() => onModeChange(tool.id, 'model_only')}
                    className={`text-[11px] py-1 px-1.5 min-h-[28px] rounded font-medium transition-all cursor-pointer ${
                      config.mode === 'model_only'
                        ? 'bg-bg-surface-3 text-white font-semibold'
                        : 'text-text-muted hover:text-white'
                    }`}
                    title="Terusan langsung ke satu model tanpa failover"
                  >
                    1. Model
                  </button>

                  <button
                    type="button"
                    aria-pressed={config.mode === 'routing'}
                    onClick={() => onModeChange(tool.id, 'routing')}
                    className={`text-[11px] py-1 px-1.5 min-h-[28px] rounded font-medium transition-all cursor-pointer ${
                      config.mode === 'routing'
                        ? 'bg-bg-surface-3 text-white font-semibold'
                        : 'text-text-muted hover:text-white'
                    }`}
                    title="Perutean failover dinamis ke aturan rute"
                  >
                    2. Routing
                  </button>

                  <button
                    type="button"
                    aria-pressed={config.mode === 'combo'}
                    onClick={() => onModeChange(tool.id, 'combo')}
                    className={`text-[11px] py-1 px-1.5 min-h-[28px] rounded font-medium transition-all cursor-pointer ${
                      config.mode === 'combo'
                        ? 'bg-bg-surface-3 text-white font-semibold'
                        : 'text-text-muted hover:text-white'
                    }`}
                    title="Failover & Kaskade Combo Cerdas (Hemat/Cepat → Cadangan Unggulan)"
                  >
                    3. Combo
                  </button>
                </div>
              </div>

              {/* Target Selector Dropdown Sesuai Mode */}
              <div>
                <label htmlFor={`cli-target-${tool.id}`} className="text-xs font-medium text-text-secondary block mb-1.5">
                  {config.mode === 'model_only' && 'Target Model:'}
                  {config.mode === 'routing' && 'Target Aturan Perutean:'}
                  {config.mode === 'combo' && 'Target Failover & Kaskade Combo Cerdas:'}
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
                    <div className="p-2.5 rounded bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-400">
                      {modelsGagal
                        ? 'Daftar model gagal dimuat — katalog belum dapat dipastikan kosong.'
                        : 'Belum ada model terdaftar di katalog.'}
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
                    <div className="p-2.5 rounded bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-400">
                      {rulesGagal
                        ? 'Daftar aturan perutean gagal dimuat — belum dapat dipastikan kosong.'
                        : 'Belum ada aturan perutean terdaftar di basis data.'}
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
                      <div className="p-2 rounded bg-bg-surface-2 border border-border text-[11px] font-mono space-y-1">
                        <div className="text-text-muted flex items-center justify-between">
                          <span>Alur Kaskade:</span>
                          <span className="text-text-primary font-medium">Auto-Failover</span>
                        </div>
                        <div className="flex items-center gap-1.5 overflow-x-auto py-0.5">
                          <span className="px-1.5 py-0.5 rounded bg-bg-surface-3 border border-border text-white whitespace-nowrap">
                            {tool.name}
                          </span>
                          <span className="text-text-muted">➔</span>
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 whitespace-nowrap">
                            Tier 1 (Cepat)
                          </span>
                          <span className="text-text-muted">➔</span>
                          <span className="px-1.5 py-0.5 rounded bg-bg-surface-1 border border-border text-text-secondary whitespace-nowrap">
                            Tier 2 (Unggulan)
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-2.5 rounded bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-400">
                      {rulesGagal
                        ? 'Daftar aturan perutean gagal dimuat — combo belum dapat dipastikan kosong.'
                        : 'Belum ada aturan combo bertingkat.'}
                    </div>
                  ))}
              </div>

              {/* Kunci API Khusus Tool (Opsional) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor={`cli-apikey-${tool.id}`} className="text-[11px] font-medium text-text-muted flex items-center gap-1">
                    <Key className="w-3 h-3 text-accent-text" />
                    Kunci API Khusus:
                  </label>
                  {config.apiKey ? (
                    <span className="text-[11px] text-accent-text font-mono font-medium">Kustom</span>
                  ) : userApiKey ? (
                    <span className="text-[11px] text-emerald-400 font-mono">Memakai Global</span>
                  ) : (
                    <span className="text-[11px] text-text-muted font-mono">Opsional</span>
                  )}
                </div>
                <div className="relative">
                  <input
                    id={`cli-apikey-${tool.id}`}
                    type={showKey ? 'text' : 'password'}
                    autoComplete="off"
                    placeholder={
                      userApiKey
                        ? 'Memakai kunci global'
                        : `Isi ${tool.env_var_api_key || 'Kunci API'}…`
                    }
                    value={config.apiKey}
                    onChange={(e) => onApiKeyChange(tool.id, e.target.value)}
                    className="w-full bg-bg-surface-2 border border-border rounded px-2.5 py-1 min-h-[28px] text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono pr-8"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey(!showKey)}
                    aria-pressed={showKey}
                    className="absolute right-[1px] top-1/2 -translate-y-1/2 h-7 w-7 inline-flex items-center justify-center text-text-muted hover:text-white cursor-pointer"
                    title={showKey ? 'Sembunyikan' : 'Tampilkan'}
                    aria-label={showKey ? "Sembunyikan kunci API" : "Tampilkan kunci API"}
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
          <div role="status" aria-live="polite" className="p-2 rounded bg-accent/10 border border-accent/30 text-[11px] font-mono text-accent-text flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5 flex-shrink-0" />
            {/* T-05: pola judul + isi S-04 — banner sukses konfigurasi
                kini berjudul tetap, isi pesan dari pemanggil tidak
                berubah. */}
            <span>
              <span className="font-semibold">Konfigurasi CLI Disimpan.</span>{' '}
              {successMsg}
            </span>
          </div>
        )}

        {warningMsg && (
          <div role="status" aria-live="polite" className="p-2 rounded bg-amber-500/10 border border-amber-500/30 text-[11px] font-mono text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
            <span>{warningMsg}</span>
          </div>
        )}

        {/* Hasil Live Diagnostics */}
        {diag && (
          <div
            role="status"
            aria-live="polite"
            className={`p-2 rounded text-[11px] font-mono flex items-center justify-between gap-1.5 border ${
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
              <span className="truncate" title={diag.testing ? undefined : diag.message}>
                {diag.testing ? 'Menguji sambungan inferensi…' : diag.message}
              </span>
            </div>
            {diag.latency !== undefined && !diag.testing && (
              // B-1070: tanpa opacity-80 — redaman itu menjatuhkan
              // teks red-400 cabang gagal ke 3,99:1 di atas tint
              // red-500/10 (di bawah AA 4,5:1); penuh 5,48:1,
              // sama dengan warna pesan di kotak ini. Dikunci di
              // kontras-token.spec.ts.
              <span className="text-[11px] font-bold">{diag.latency}ms</span>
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
                  ? 'Daftar model gagal dimuat — terapkan dibekukan sampai daftar model terukur lagi'
                  : 'Daftar aturan perutean gagal dimuat — terapkan dibekukan sampai daftar aturan terukur lagi'
                : 'Simpan preferensi dan sinkronkan langsung ke berkas konfigurasi host'
            }
          >
            {isApplying ? (
              <>
                <RefreshCw className="w-3 h-3 animate-spin mr-1.5" />
                Menerapkan…
              </>
            ) : (
              'Terapkan ke CLI'
            )}
          </Button>

          {/* Tombol Uji Sambungan Inferensi Real */}
          <button
            type="button"
            onClick={() => onTestConnection(tool)}
            disabled={diag?.testing}
            title="Uji sambungan inferensi nyata (token uji) ke endpoint Route-X"
            className="min-h-[44px] sm:min-h-[36px] px-2.5 rounded-inner bg-bg-surface-2 hover:bg-bg-surface-3 border border-border text-xs text-text-secondary hover:text-white transition-all flex items-center gap-1 font-mono cursor-pointer"
          >
            {diag?.testing ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-accent-text" />
            ) : (
              <>
                <Activity className="w-3.5 h-3.5 text-accent-text" />
                <span className="text-[11px]">Uji</span>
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
            title="Salin variabel lingkungan terminal lengkap"
            aria-label={copiedKey === `snippet-${tool.id}` ? `Variabel lingkungan ${tool.name} tersalin` : `Salin variabel lingkungan ${tool.name}`}
            onClick={() => onCopy(completeSnippet, `snippet-${tool.id}`)}
          >
            {copiedKey === `snippet-${tool.id}` ? (
              <>
                <Check className="w-3.5 h-3.5 text-accent-text" />
                <span className="hidden sm:inline">Tersalin</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-text-muted" />
                <span className="hidden sm:inline">Salin</span>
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
