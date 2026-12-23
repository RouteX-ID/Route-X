import React, { useState } from 'react';
import { CheckCircle2, XCircle, AlertTriangle, Eye, EyeOff, Check, RefreshCw, Activity, Copy, SlidersHorizontal } from 'lucide-react';
import { Badge } from '../common/Badge';
import { statusKonfigurasiTool } from './statusTool';
import { Button } from '../common/Button';
import { Drawer } from '../common/Drawer';
import { kelasSegmen, kelasTrekSegmen } from '../common/kelasSegmen';
import { Select } from '../common/Select';
import type { CLITool, Model, RoutingRule } from '../../types';
import type { ToolConfig, DiagStatus, ComboOption } from './types';
import { getToolCompleteSnippet, labelKategoriCli, labelStrategiRute } from './types';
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
  // Draf menyimpang dari keadaan host terakhir: hanya saat itu Terapkan
  // menjadi aksi utama berwarna.
  belumDiterapkan?: boolean;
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
  belumDiterapkan = false,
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
            // label "Latensi" di sisi kanan kotak diagnostik.
            status: diag.status === 200 ? '200 OK' : String(diag.status),
          })
      : diag.kunci
        ? t(diag.kunci, diag.nilai)
        : diag.message;
  const [showKey, setShowKey] = useState(false);
  const [aturTerbuka, setAturTerbuka] = useState(false);
  const completeSnippet = getToolCompleteSnippet(tool, config, models, userApiKey, publicBaseURL);
  // B-1586: snippet kosong berarti tool tidak punya permukaan env
  // (atau tidak didukung gateway) — kotak snippet dan tombol Salin
  // snippet tidak ditampilkan; Terapkan ke CLI (jalur berkas) tetap
  // ditawarkan.
  const punyaSnippet = completeSnippet !== '';
  // Pratinjau mengikuti tombol mata: nilai kunci tersamar selama kunci
  // disembunyikan. Yang disalin selalu cuplikan utuh.
  const kunciEfektif = config.apiKey || userApiKey;
  const snippetTampil =
    showKey || !kunciEfektif
      ? completeSnippet
      : getToolCompleteSnippet(tool, { ...config, apiKey: '••••••••' }, models, '', publicBaseURL);
  // Kejujuran katalog: tool yang secara arsitektur tidak dapat
  // diarahkan ke gateway ditampilkan apa adanya — tanpa tawaran
  // Configure, snippet, atau tombol Terapkan yang akan mengklaim
  // dukungan yang tidak ada.
  const tidakDidukung = tool.gateway_supported === false;
  const statusTool = statusKonfigurasiTool(tool);

  // B-692 (Fase 35): gerbang Terapkan PER MODE atas sumber
  // models — pada mode model_only target yang akan dikirim
  // berasal dari daftar model; saat sumber itu gagal pada
  // Pindai Ulang, target di kartu bisa basi, jadi Terapkan
  // dibekukan. Mode routing/combo tidak memakai daftar model
  // untuk targetnya dan tidak ikut dibekukan.
  // B-712 (Fase 36): simetri pasangannya — target mode
  // routing/combo berasal dari sumber rules.
  // Tahap 4: target kosong juga terkunci. Alasannya tampil sebagai
  // teks, bukan tooltip pada tombol nonaktif.
  const sumberTargetGagal = config.mode === 'model_only' ? modelsGagal : rulesGagal;
  const alasanTerkunci = sumberTargetGagal
    ? t(config.mode === 'model_only' ? 'cli.terapkanTerkunciModel' : 'cli.terapkanTerkunciAturan')
    : !config.target
      ? t('cli.terapkanTerkunciTarget')
      : null;
  // Di drawer, kotak target sudah menyatakan sumbernya gagal dimuat.
  const alasanTampil = aturTerbuka && sumberTargetGagal ? null : alasanTerkunci;

  // B-1084: label mode kanonis — sama dengan getRuleMode
  // (components/routing/types.ts): satu mode, satu label
  // di kartu CLI, kartu aturan, drawer, dan panduan.
  const modeLabels: Record<ToolConfig['mode'], string> = {
    model_only: t('cli.modeModelSaja'),
    routing: t('cli.modePeruteanCerdas'),
    combo: t('cli.modeCombo'),
  };
  const penjelasanMode: Record<ToolConfig['mode'], string> = {
    model_only: t('cli.modeModelTitle'),
    routing: t('cli.modePeruteanTitle'),
    combo: t('cli.modeComboTitle'),
  };

  const tombolMode = (mode: ToolConfig['mode'], label: string) => (
    <button
      type="button"
      aria-pressed={config.mode === mode}
      onClick={() => onModeChange(tool.id, mode)}
      className={`${kelasSegmen(config.mode === mode, 'min-h-[44px] sm:pointer-fine:min-h-[30px]')} flex-1`}
    >
      {label}
    </button>
  );

  const kotakKosong = (pesan: string) => (
    <p className="p-3 rounded-lg bg-bg-surface-2/50 border border-border/60 text-xs text-amber-300">{pesan}</p>
  );

  const tombolTerapkan = (
    <Button
      variant={belumDiterapkan ? 'primary' : 'secondary'}
      size="sm"
      className="max-sm:flex-1 justify-center"
      disabled={isApplying || alasanTerkunci !== null}
      isLoading={isApplying}
      onClick={() => onApply(tool.id)}
    >
      {isApplying ? t('cli.menerapkan') : t('cli.terapkanKeCli')}
    </Button>
  );

  // Uji sambungan inferensi nyata: berbiaya, karena itu nonaktif selama
  // uji sebelumnya berjalan (B-1027).
  const tombolUji = (
    <Button
      variant="secondary"
      size="sm"
      className="max-sm:flex-1 justify-center"
      onClick={() => onTestConnection(tool)}
      disabled={diag?.testing}
      isLoading={diag?.testing}
      icon={<Activity className="w-3.5 h-3.5" aria-hidden="true" />}
      aria-label={t('cli.ujiSambunganAria', { nama: tool.name })}
    >
      {t('cli.uji')}
    </Button>
  );

  const adaUmpanBalik = Boolean(successMsg || warningMsg || diag || konflikPindai || alasanTampil);
  // B-969: umpan-balik apply + hasil diagnostik muncul (dan pesan
  // sukses hilang) asinkron — semuanya live region sopan. Tampil di
  // tempat operator bekerja: di drawer selagi terbuka, selain itu di
  // barisnya.
  const umpanBalik = adaUmpanBalik && (
    <div className="space-y-2 min-w-0">
      {/* CL01: konflik pindai ulang — bedakan nilai host terbaru dari
          draf yang akan dikirim Terapkan, tanpa mengganti pilihan
          operator diam-diam. */}
      {konflikPindai && (
        <p role="status" className="text-xs text-amber-300 leading-relaxed">
          {t('cli.konflikPindaiUlang', {
            nilai: `${modeLabels[konflikPindai.mode]} (${konflikPindai.target})`,
          })}
        </p>
      )}

      {alasanTampil && <p className="text-xs text-text-muted leading-relaxed">{alasanTampil}</p>}

      {successMsg && (
        <div role="status" aria-live="polite" className="text-xs text-emerald-400 flex items-start gap-1.5">
          <Check className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
          {/* T-05: pola judul + isi S-04. */}
          <span>
            <span className="font-semibold">{t('cli.konfigurasiCliDisimpan')}</span>{' '}
            {t(successMsg.kunci, successMsg.nilai)}
          </span>
        </div>
      )}

      {warningMsg && (
        <div role="status" aria-live="polite" className="text-xs text-amber-300 flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            {t('cli.konfigurasiBelumTerverifikasi', {
              pesan: t(warningMsg.kunci, warningMsg.nilai),
            })}
          </span>
        </div>
      )}

      {diag && (
        <div
          role="status"
          aria-live="polite"
          className={`text-xs flex items-start gap-1.5 ${
            diag.testing ? 'text-text-muted' : diag.ok ? 'text-emerald-400' : 'text-red-400'
          }`}
        >
          {diag.testing ? (
            <RefreshCw className="w-3.5 h-3.5 mt-0.5 shrink-0 animate-spin" aria-hidden="true" />
          ) : diag.ok ? (
            <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
          ) : (
            <XCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
          )}
          {/* B-1207: pesan diagnostik tampil utuh (membungkus), tidak
              dipotong. */}
          <span className="min-w-0 break-words">
            {diag.testing ? t('cli.mengujiSambunganInferensi') : pesanDiag}
          </span>
          {diag.latency !== undefined && !diag.testing && (
            <span className="ml-auto font-mono tabular-nums whitespace-nowrap shrink-0">
              {t('cli.latensiMs', { ms: diag.latency })}
            </span>
          )}
        </div>
      )}
    </div>
  );

  return (
    <article className="p-3 sm:px-5 sm:py-4 grid gap-x-6 gap-y-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto] lg:items-center">
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <h3 className="text-sm font-semibold text-text-primary tracking-tight truncate min-w-0">{tool.name}</h3>
          {tidakDidukung ? (
            <Badge variant="neutral" className="shrink-0">
              {t('cli.tidakDapatDiarahkan')}
            </Badge>
          ) : statusTool === 'terkonfigurasi-routex' ? (
            <Badge variant="success" className="shrink-0">
              {t('cli.terarahKeRoutexBadge')}
            </Badge>
          ) : statusTool === 'belum-dikonfigurasi' ? (
            <Badge variant="warn" className="shrink-0">
              {t('cli.terpasangBelumDikonfigurasiBadge')}
            </Badge>
          ) : (
            <Badge variant="neutral" className="shrink-0">
              {t('cli.belumAda')}
            </Badge>
          )}
        </div>
        <p className="mt-1 text-xs text-text-muted leading-relaxed">
          {labelKategoriCli(tool.category)} · {tool.description}
        </p>
      </div>

      {tidakDidukung ? (
        // Alasan jujur untuk tool yang tidak dapat diarahkan ke gateway.
        <p className="text-xs text-text-muted leading-relaxed lg:col-span-2">
          {tool.unsupported_reason || t('cli.alatTidakDapatDiarahkan')}
        </p>
      ) : (
        <>
          <div className="min-w-0 text-xs">
            <p className="text-text-secondary break-words">
              {modeLabels[config.mode]}
              {config.target && <span className="font-mono text-text-primary"> ({config.target})</span>}
            </p>
            {belumDiterapkan && <p className="mt-1 text-label text-amber-300">{t('cli.drafBelumDiterapkan')}</p>}
          </div>

          <div className="flex items-center gap-2 flex-wrap lg:justify-end">
            {tombolTerapkan}
            {tombolUji}
            <Button
              variant="ghost"
              size="sm"
              className="max-sm:flex-1 justify-center"
              onClick={() => setAturTerbuka(true)}
              icon={<SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />}
              aria-haspopup="dialog"
              aria-label={t('cli.bukaKonfigurasiTarget', { nama: tool.name })}
            >
              {t('cli.ubah')}
            </Button>
          </div>

          {!aturTerbuka && umpanBalik && <div className="lg:col-span-3 min-w-0">{umpanBalik}</div>}

          <Drawer
            isOpen={aturTerbuka}
            onClose={() => setAturTerbuka(false)}
            lebar="lebar"
            title={tool.name}
            subtitle={labelKategoriCli(tool.category)}
            footer={
              <>
                {tombolTerapkan}
                {tombolUji}
                <Button variant="ghost" size="sm" onClick={() => setAturTerbuka(false)} className="ml-auto">
                  {t('umum.tutup')}
                </Button>
              </>
            }
          >
            <div className="space-y-5">
              {umpanBalik}

              <div>
                {/* B-938: judul grup mode, BUKAN <label> — grup tiga
                    tombol aria-pressed bukan satu kontrol labelable. */}
                <span className="text-xs font-medium text-text-secondary block mb-1.5">
                  {t('cli.modeKonfigurasi')}
                </span>
                <div className={kelasTrekSegmen}>
                  {tombolMode('model_only', t('cli.modeModelTombol'))}
                  {tombolMode('routing', t('cli.modePeruteanTombol'))}
                  {tombolMode('combo', t('cli.modeComboTombol'))}
                </div>
                <p className="mt-1.5 text-label text-text-muted">{penjelasanMode[config.mode]}</p>
              </div>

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
                        label: `${m.display_name || m.model_id}${m.family ? ` (${m.family})` : ''}`,
                      }))}
                    />
                  ) : (
                    kotakKosong(modelsGagal ? t('cli.daftarModelGagalKatalog') : t('cli.belumAdaModelKatalog'))
                  ))}

                {config.mode === 'routing' &&
                  (rules.length > 0 ? (
                    <Select
                      id={`cli-target-${tool.id}`}
                      value={config.target}
                      onChange={(val) => onTargetChange(tool.id, val)}
                      options={rules.map((r) => ({
                        value: r.name,
                        label: `${r.name} (${labelStrategiRute(r.strategy)})`,
                      }))}
                    />
                  ) : (
                    kotakKosong(rulesGagal ? t('cli.daftarAturanGagal') : t('cli.belumAdaAturanPerutean'))
                  ))}

                {config.mode === 'combo' &&
                  (dynamicComboOptions.length > 0 ? (
                    <Select
                      id={`cli-target-${tool.id}`}
                      value={config.target}
                      onChange={(val) => onTargetChange(tool.id, val)}
                      options={dynamicComboOptions}
                    />
                  ) : (
                    kotakKosong(rulesGagal ? t('cli.daftarAturanComboGagal') : t('cli.belumAdaAturanCombo'))
                  ))}
              </div>

              {/* Kunci API Khusus Tool (Opsional) */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label htmlFor={`cli-apikey-${tool.id}`} className="text-xs font-medium text-text-secondary">
                    {t('cli.kunciApiKhusus')}
                  </label>
                  <span className="text-label text-text-muted">
                    {config.apiKey ? t('cli.kustom') : userApiKey ? t('cli.memakaiGlobal') : t('cli.opsional')}
                  </span>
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
                    className="w-full bg-bg-surface-2 border border-border rounded-md px-3 py-1 min-h-[44px] sm:pointer-fine:min-h-[38px] text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none font-mono pr-12 sm:pointer-fine:pr-8"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey(!showKey)}
                    aria-pressed={showKey}
                    className="absolute right-[1px] top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] sm:pointer-fine:min-h-0 sm:pointer-fine:min-w-0 sm:pointer-fine:h-7 sm:pointer-fine:w-7 inline-flex items-center justify-center text-text-muted hover:text-white cursor-pointer"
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

              {/* Cuplikan terminal — hanya bila tool punya permukaan env
                  (B-1586). Satu kontrol salin per tool (B-1673). */}
              {punyaSnippet && (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-xs font-medium text-text-secondary">{t('cli.cuplikanTerminal')}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="min-w-[44px]"
                      aria-label={
                        copiedKey === `snippet-${tool.id}`
                          ? t('cli.variabelTersalinAria', { nama: tool.name })
                          : t('cli.salinVariabelAria', { nama: tool.name })
                      }
                      onClick={() => onCopy(completeSnippet, `snippet-${tool.id}`)}
                      icon={
                        copiedKey === `snippet-${tool.id}` ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        )
                      }
                    >
                      {copiedKey === `snippet-${tool.id}` ? t('cli.tersalin') : t('cli.salin')}
                    </Button>
                  </div>
                  <pre className="bg-bg-surface-2/50 border border-border/60 rounded-lg p-3 text-xs font-mono text-text-secondary whitespace-pre-wrap break-all">
                    {snippetTampil}
                  </pre>
                </div>
              )}

              <p className="text-label text-text-muted leading-relaxed">
                {t('cli.terapkanTitle')} {t('cli.ujiSambunganTitle')}
              </p>
            </div>
          </Drawer>
        </>
      )}
    </article>
  );
};
