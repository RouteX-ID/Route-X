import React, { useEffect, useState } from 'react';
import type { CircuitBreakerStatus, Model, Provider, RoutingRule } from '../../types';
import { keadaanMuat, teksHitungKeadaan } from '../../lib/keadaanMuat';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { QueryError } from '../common/QueryError';
import { PenandaDataTerakhir } from '../common/PenandaDataTerakhir';
import {
  ZapOff,
  ShieldCheck,
  RefreshCw,
  CheckCircle2,
  RotateCcw,
  AlertTriangle,
  Radio,
} from 'lucide-react';
import { localeAktif, t as terjemah } from '../../lib/bahasa/inti';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export interface CircuitBreakersPanelProps {
  breakers: CircuitBreakerStatus[];
  providers: Provider[];
  // Rule + katalog model dari halaman Routing (sudah dimuat di sana) untuk
  // gema konfigurasi efektif per breaker — tanpa endpoint baru (R2 Fase 2).
  rules: RoutingRule[];
  models: Model[];
  isBreakersLoading: boolean;
  breakersError: string | null;
  loadBreakers: () => Promise<void>;
  handleResetBreaker: (providerId: string, model: string) => Promise<void>;
  // B-1090 (Putaran #21 K-01): kunci "provider:model" breaker yang
  // sedang direset (konfirmasi/reset berjalan) — tombol "Pulihkan
  // Sirkuit" breaker itu nonaktif selama pending, mengikuti pola
  // isToggling/isDeleting di halaman induk.
  resettingBreakerKey?: string | null;
  // B-449: daftar provider (sumber terpisah dari breaker) gagal
  // dimuat halaman induk — chip hitungan provider belum terukur.
  providersGagal?: boolean;
  // B-491: daftar rule/model (sumber terpisah lain) gagal dimuat —
  // label "Bawaan server" di panel ini diturunkan dari rule/model
  // itu, jadi kegagalannya membuat label itu belum terukur, bukan
  // klaim definitif tentang bawaan server.
  rulesGagal?: boolean;
  modelsGagal?: boolean;
}

// Konfigurasi efektif yang ditampilkan untuk satu breaker: rule aktif
// prioritas tertinggi yang cakupannya memuat provider breaker ini dan
// (bila rule membatasi model) model breaker ini. Ini GEMA untuk dibaca
// operator, bukan sumber kebenaran mesin: pada runtime, rule dicocokkan
// per request (model + API key + kapabilitas), jadi label "+n rule lain"
// menandai bila ada rule lain yang juga mencakup pasangan ini.
export interface KonfigurasiEfektif {
  rule: RoutingRule;
  jumlahRuleLain: number;
}

export function konfigurasiEfektif(
  breaker: CircuitBreakerStatus,
  rules: RoutingRule[],
  models: Model[],
): KonfigurasiEfektif | null {
  const mencakup = rules.filter((r) => {
    if (!r.enabled) return false;
    const cakupanProvider = r.providers ?? [];
    if (cakupanProvider.length > 0 && !cakupanProvider.some((p) => p.provider_id === breaker.provider_id)) {
      return false;
    }
    if (r.match_model_id) {
      // Rule khusus model hanya mendefinisikan breaker model itu.
      if (!breaker.model) return false;
      const model = models.find((m) => m.id === r.match_model_id);
      if (!model || model.model_id !== breaker.model) return false;
    }
    return true;
  });
  if (mencakup.length === 0) return null;
  // FE-05 (issue #49): backend mengurutkan priority MENAIK
  // (angka terkecil menang); pengurutan menurun lama menampilkan
  // konfigurasi milik aturan berprioritas TERENDAH.
  const terurut = [...mencakup].sort(
    (a, b) => a.priority - b.priority || (a.created_at ?? '').localeCompare(b.created_at ?? ''),
  );
  return { rule: terurut[0], jumlahRuleLain: terurut.length - 1 };
}

// Format durasi terbuka rule: milidetik → label ringkas yang terbaca.
export function labelDurasiBuka(ms: number): string {
  if (!ms || ms <= 0) return terjemah('perutean.durasiDetik', { jumlah: 0 });
  if (ms < 1000) return `${ms} ms`;
  const dtk = Math.round(ms / 1000);
  if (dtk < 60) return terjemah('perutean.durasiDetik', { jumlah: dtk });
  return terjemah('perutean.durasiMenit', {
    jumlah: (dtk / 60).toFixed(dtk % 60 === 0 ? 0 : 1),
  });
}

export const CircuitBreakersPanel: React.FC<CircuitBreakersPanelProps> = ({
  breakers,
  providers,
  rules,
  models,
  isBreakersLoading,
  breakersError,
  loadBreakers,
  handleResetBreaker,
  resettingBreakerKey = null,
  providersGagal = false,
  rulesGagal = false,
  modelsGagal = false,
}) => {
  const { t, tJamak } = useBahasa();
  // FE-20 (ronde 2 PR #62): 'unknown' berarti state Redis gagal
  // dibaca, BUKAN bukti sirkuit terganggu — pisahkan hitungannya
  // dari sirkuit yang benar-benar terganggu (open/half_open),
  // supaya ringkasan tidak mengklaim "Sirkuit Terganggu" untuk
  // keadaan yang belum terukur.
  // Ronde 3 PR #62: kriteria "belum terukur" di sini disamakan
  // dengan statusDikenal kartu di bawah — segala state di luar
  // open/half_open/closed ikut terhitung, bukan hanya literal
  // 'unknown'. Versi lama fail-open: backend yang mengembalikan
  // state baru (mis. 'degraded') sendirian membuat klaimSehat
  // benar dan panel menampilkan hijau "Semua Beroperasi Normal".
  const totalAbnormalBreakers = breakers.filter(
    (b) => b.state === 'open' || b.state === 'half_open',
  ).length;
  const totalUnknownBreakers = breakers.filter(
    (b) => b.state !== 'open' && b.state !== 'half_open' && b.state !== 'closed',
  ).length;
  // B-312: klaim sehat hanya sah dari data yang benar-benar tiba.
  // Array kosong saat muatan pertama/penyegaran berjalan atau saat
  // fetch gagal berarti "belum diketahui", bukan "semua normal" —
  // daftar kosong dari respons SUKSES tetap sah sebagai sehat.
  const statusDiketahui = !isBreakersLoading && !breakersError;
  const klaimSehat =
    statusDiketahui && totalAbnormalBreakers === 0 && totalUnknownBreakers === 0;
  // B-555: klaim TERGANGGU pun hanya sah dari data terukur —
  // versi lama menggantungkan lencana "{n} Sirkuit Terganggu"
  // hanya pada hitungan daftar, jadi saat refetch GAGAL (daftar
  // lama dipertahankan halaman induk + breakersError terisi)
  // lencana merah definitif tetap tampil dari data basi, padahal
  // halaman yang sama menampilkan QueryError. Kini cabang itu
  // ikut statusDiketahui seperti klaim sehat B-312.
  const klaimTerganggu = statusDiketahui && totalAbnormalBreakers > 0;
  // FE-20 (ronde 2 PR #62): ada breaker yang belum terukur dan
  // tidak ada yang terganggu — ringkasan menyatakan belum
  // terukur, bukan sehat dan bukan terganggu.
  const klaimBelumTerukur =
    statusDiketahui && totalAbnormalBreakers === 0 && totalUnknownBreakers > 0;
  const tampilNetral =
    totalAbnormalBreakers === 0 && totalUnknownBreakers === 0 && !statusDiketahui;

  // Jam lokal untuk hitung mundur probe: berdetak tiap detik hanya selama
  // ada breaker yang menunggu probe, agar panel diam saat semua normal.
  const adaProbeMenunggu = breakers.some(
    (b) =>
      (b.state === 'open' || b.state === 'half_open') &&
      b.next_probe_at &&
      new Date(b.next_probe_at).getTime() > Date.now(),
  );
  const [sekarang, setSekarang] = useState<number>(() => Date.now());
  useEffect(() => {
    if (!adaProbeMenunggu) return;
    const id = setInterval(() => setSekarang(Date.now()), 1000);
    return () => clearInterval(id);
  }, [adaProbeMenunggu]);

  // Segarkan otomatis tiap 15 detik hanya selama ada breaker terganggu
  // atau belum terukur dan tab terlihat — panel tidak mem-polling
  // server saat semua sehat.
  useEffect(() => {
    if (totalAbnormalBreakers === 0 && totalUnknownBreakers === 0) return;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadBreakers();
      }
    }, 15000);
    return () => clearInterval(id);
  }, [totalAbnormalBreakers, totalUnknownBreakers, loadBreakers]);

  // Ambang bawaan pada banner sehat: dari rule global prioritas tertinggi
  // (tanpa cakupan provider/model), bukan angka karangan di UI.
  // B-518: angka ini hanya sah dari daftar yang segar — bila muat-ulang
  // rule gagal (rulesGagal), daftar ini BASI dan chip di bawah
  // menampilkannya sebagai netral '—', bukan angka definitif.
  const ruleGlobalTeratas = [...rules]
    .filter((r) => r.enabled && (r.providers ?? []).length === 0 && !r.match_model_id)
    .sort((a, b) => a.priority - b.priority || (a.created_at ?? '').localeCompare(b.created_at ?? ''))[0];

  return (
    <div className="pt-6 border-t border-border/40">
      <div className="rounded-card bg-bg-surface-1/40 border border-border/60 p-3 sm:p-5 shadow-sm space-y-4">
        {/* Header Row: Responsive & Unbroken on Mobile */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5 ${
                klaimTerganggu
                  ? 'bg-rose-500/10 text-rose-400 border border-rose-500/30 shadow-sm'
                  : klaimSehat
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 shadow-sm'
                    : 'bg-bg-surface-2 text-text-muted border border-border shadow-sm'
              }`}
            >
              {klaimTerganggu ? (
                <ZapOff className="w-5 h-5" aria-hidden="true" />
              ) : klaimSehat ? (
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              ) : isBreakersLoading ? (
                <RefreshCw className="w-5 h-5 animate-spin" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-text-primary tracking-tight">
                  {t('perutean.pemutusSirkuit')}
                </h3>
                {klaimTerganggu ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-400 border border-rose-500/30">
                    <span className="w-2 h-2 rounded-full bg-rose-400 animate-ping" aria-hidden="true" />
                    {tJamak('perutean.sirkuitTergangguSatu', 'perutean.sirkuitTergangguLain', totalAbnormalBreakers)}
                  </span>
                ) : klaimSehat ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
                    {t('perutean.semuaNormal')}
                  </span>
                ) : klaimBelumTerukur ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-bg-surface-2 text-text-muted border border-border">
                    <span className="w-2 h-2 rounded-full bg-text-muted" aria-hidden="true" />
                    {tJamak('perutean.sirkuitBelumTerukurSatu', 'perutean.sirkuitBelumTerukurLain', totalUnknownBreakers)}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-bg-surface-2 text-text-muted border border-border">
                    <span className="w-2 h-2 rounded-full bg-text-muted" aria-hidden="true" />
                    {isBreakersLoading ? t('perutean.memuatStatusSirkuit') : t('perutean.statusSirkuitTidakTersedia')}
                  </span>
                )}
              </div>
              <p className="text-xs text-text-secondary mt-0.5 leading-relaxed">
                {t('perutean.proteksiIsolasi')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto flex-shrink-0">
            <Button
              variant="secondary"
              size="sm"
              onClick={loadBreakers}
              isLoading={isBreakersLoading}
              className="min-h-[44px] sm:min-h-[34px] px-3 text-xs"
              aria-label={t('perutean.segarkanSirkuitAria')}
            >
              {!isBreakersLoading && <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />}
              {t('umum.segarkan')}
            </Button>
          </div>
        </div>

        {breakersError && <QueryError message={breakersError} onRetry={() => void loadBreakers()} />}

        {/* B-673: penanda per SUMBER DATA breakers itu sendiri —
            penanda B-668 halaman dikunci rulesError, jadi badan
            grid di bawah (satu-satunya cabang berisi saat error)
            wajib menyatakan datanya basi dari breakersError panel
            ini, bukan meminjam penanda sumber lain. */}
        {breakersError != null && breakers.length > 0 && (
          <PenandaDataTerakhir pesan={t('perutean.penandaSirkuitBasi')} />
        )}

        {/* Body: Unknown / Healthy State vs Tripped State */}
        {tampilNetral ? (
          <div className="pt-3 sm:pt-4 border-t border-border/40">
            <h4 className="text-xs font-bold text-text-primary">
              {isBreakersLoading ? t('perutean.memuatStatusSirkuitKecil') : t('perutean.statusSirkuitTidakTersediaKecil')}
            </h4>
            <p className="text-xs text-text-secondary mt-0.5 leading-relaxed max-w-xl">
              {isBreakersLoading
                ? t('perutean.statusSirkuitDimuat')
                : t('perutean.statusSirkuitGagal')}
            </p>
          </div>
        ) : breakers.length === 0 ||
          (totalAbnormalBreakers === 0 && totalUnknownBreakers === 0) ? (
          <div className="pt-3 sm:pt-4 border-t border-border/40 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 flex-shrink-0 mt-0.5">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-text-primary">
                  {t('perutean.seluruhSirkuitNormal')}
                </h4>
                <p className="text-xs text-text-secondary mt-0.5 leading-relaxed max-w-xl">
                  {t('perutean.proteksiAktif')}
                </p>
              </div>
            </div>

            {/* 3 Telemetry Chips */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 w-full md:w-auto flex-shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-border/40">
              <div className="px-3 py-2 text-center">
                <span className="text-[11px] text-text-muted block font-sans">{t('perutean.penyediaDipantau')}</span>
                <span className="text-xs font-bold font-mono text-text-primary">
                  {t('perutean.terhubungNilai', {
                    jumlah: teksHitungKeadaan(
                      keadaanMuat({ memuat: false, gagal: providersGagal, jumlah: providers.length }),
                      providers.length,
                    ),
                  })}
                </span>
              </div>
              <div className="px-3 py-2 text-center">
                <span className="text-[11px] text-text-muted block font-sans">{t('perutean.sirkuitTerputus')}</span>
                <span className="text-xs font-bold font-mono text-emerald-400">
                  {t('perutean.nolAman')}
                </span>
              </div>
              <div className="col-span-2 sm:col-span-1 px-3 py-2 text-center">
                <span className="text-[11px] text-text-muted block font-sans">{t('perutean.ambangIsolasi')}</span>
                {/* Polesan Q-03: nilai pasif — teks utama, bukan aksen. */}
                <span className="text-xs font-bold font-mono text-text-primary">
                  {ruleGlobalTeratas && !rulesGagal
                    ? t('perutean.ambangGagalSampel', { jumlah: ruleGlobalTeratas.failure_threshold })
                    : rulesGagal || modelsGagal
                      ? '—'
                      : t('perutean.bawaanServerKapital')}
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
            {breakers.map((b, idx) => {
              const provObj = providers.find((p) => p.id === b.provider_id);
              const providerName = provObj?.display_name || provObj?.name || b.provider_id;
              const isTrip = b.state === 'open';
              const isHalf = b.state === 'half_open';
              // FE-20 (issue #49, ronde 2 PR #62): pemetaan
              // fail-closed — hijau "Normal" hanya untuk state
              // yang dikenal ('closed'); segala nilai lain
              // (termasuk 'unknown' dan nilai baru dari backend)
              // jatuh ke netral "Tidak Diketahui", bukan ke hijau.
              // Bentuk ternary label di bawah dipertahankan
              // verbatim — penjaga korpus B-1121 menguncinya.
              const statusDikenal =
                b.state === 'open' || b.state === 'half_open' || b.state === 'closed';
              const konf = konfigurasiEfektif(b, rules, models);
              // B-511: bila daftar model GAGAL dimuat, rule
              // khusus-model yang cakupannya memuat breaker ini
              // tidak dapat dinilai sama sekali — rule generik
              // yang terpilih bisa jadi bukan pemenang
              // sesungguhnya (dengan daftar model terukur, rule
              // khusus-model berprioritas lebih tinggi akan
              // menang). Labelnya karena itu "belum terukur",
              // bukan angka definitif dari rule yang salah.
              // B-518: rulesGagal ikut serta TANPA syarat — konf
              // diturunkan dari daftar rule itu sendiri, jadi
              // daftar rule BASI (muat-ulang gagal dan daftar
              // sukses sebelumnya bertahan di state) membuat
              // setiap konf meragukan; gerbang B-511 lama hanya
              // menutup cabang daftar kosong, bukan cabang basi.
              const konfMeragukan =
                konf != null &&
                (rulesGagal ||
                  (modelsGagal &&
                    rules.some((r) => {
                      if (!r.enabled || !r.match_model_id) return false;
                      const cakupan = r.providers ?? [];
                      return (
                        cakupan.length === 0 ||
                        cakupan.some((p) => p.provider_id === b.provider_id)
                      );
                    })));
              const sisaProbeDtk = b.next_probe_at
                ? Math.max(0, Math.round((new Date(b.next_probe_at).getTime() - sekarang) / 1000))
                : null;
              // B-1090: breaker kartu ini sedang direset — tombol
              // pulihnya nonaktif selama pending.
              const sedangDireset = resettingBreakerKey === `${b.provider_id}:${b.model || ''}`;

              return (
                <div
                  key={idx}
                  className={`p-3 sm:p-5 rounded-xl border flex flex-col justify-between transition-colors shadow-sm ${
                    isTrip
                      ? 'bg-rose-500/5 border-rose-500/30'
                      : isHalf
                      ? 'bg-amber-500/5 border-amber-500/30'
                      : 'bg-bg-surface-2/40 border-border/60'
                  }`}
                  data-testid={`breaker-${b.provider_id}-${b.model || 'all'}`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[11px] text-text-muted font-sans uppercase tracking-wider block font-semibold">
                          {t('perutean.penyediaUpstream')}
                        </span>
                        <h4 className="text-xs font-bold text-text-primary truncate">
                          {providerName}
                        </h4>
                        {/* B-680: nama provider kartu ini diturunkan dari
                            sumber providers — bila refetch sumber itu
                            gagal, nama lama wajib berpenanda data
                            terakhir (pola B-674 RuleCard). Bila provider
                            tidak ada di daftar, yang tampil id mentah
                            dari sumber breakers sendiri: bukan data
                            basi, tanpa penanda. */}
                        {providersGagal && provObj && (
                          <p role="status" className="text-[11px] text-amber-300 flex items-start gap-1.5 mt-0.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden="true" />
                            <span>{t('perutean.namaPenyediaBasi')}</span>
                          </p>
                        )}
                        <span className="text-[11px] font-mono text-sky-300 block truncate font-medium">
                          {b.model || t('perutean.semuaModelPenyedia')}
                        </span>
                      </div>
                      {statusDikenal ? (
                        <Badge variant={isTrip ? 'error' : isHalf ? 'warn' : 'success'}>
                          {isTrip ? t('perutean.terisolasi') : isHalf ? t('perutean.ujiCoba') : t('perutean.normal')}
                        </Badge>
                      ) : (
                        <Badge variant="neutral">{t('perutean.tidakDiketahui')}</Badge>
                      )}
                    </div>

                    {/* B-1658: rincian teknis tanpa kotak berbingkai lagi —
                        satu tingkat kartu saja; pemisah cukup garis atas. */}
                    <div className="mt-3 pt-3 border-t border-border/40 text-xs space-y-1.5 font-mono">
                      <div className="flex justify-between items-center text-text-muted text-[11px]">
                        <span className="flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 text-rose-400" aria-hidden="true" />
                          {t('perutean.kegagalanKonsekutif')}
                        </span>
                        <span className={`font-bold px-1.5 py-0.5 rounded ${isTrip ? 'bg-rose-500/20 text-rose-300' : 'text-text-primary'}`}>
                          {b.failure_count ?? 0}x
                        </span>
                      </div>
                      {b.next_probe_at && (
                        <div className="flex justify-between items-center text-text-muted text-[11px]">
                          <span className="flex items-center gap-1">
                            <Radio className="w-3 h-3 text-amber-400" aria-hidden="true" />
                            {t('perutean.jadwalUjiProbe')}
                          </span>
                          <span className="text-amber-300 font-semibold">
                            {new Date(b.next_probe_at).toLocaleTimeString(localeAktif(), {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })}
                            {sisaProbeDtk !== null && (
                              <span className="text-text-muted font-normal">
                                {' '}
                                ({sisaProbeDtk > 0 ? t('perutean.detikLagi', { jumlah: sisaProbeDtk }) : t('perutean.segera')})
                              </span>
                            )}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between items-center text-text-muted text-[11px]">
                        <span className="flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3 text-sky-400" aria-hidden="true" />
                          {t('perutean.konfigurasiEfektif')}
                        </span>
                        <span className="text-text-primary font-semibold text-right">
                          {konf && !konfMeragukan
                            ? t('perutean.ambangKonfigurasi', {
                                sampel: konf.rule.failure_threshold,
                                jeda: labelDurasiBuka(konf.rule.open_duration_ms),
                                probe: konf.rule.half_open_probes,
                              })
                            : rulesGagal || modelsGagal
                              ? t('perutean.belumTerukurAturanModel')
                              : t('perutean.bawaanServer')}
                        </span>
                      </div>
                      {konf && !konfMeragukan && (
                        <div className="text-[11px] text-text-muted text-right">
                          {t('perutean.dariAturan', { nama: konf.rule.name })}
                          {konf.jumlahRuleLain > 0 &&
                            tJamak(
                              'perutean.aturanLainMencakupSatu',
                              'perutean.aturanLainMencakupLain',
                              konf.jumlahRuleLain,
                            )}
                        </div>
                      )}
                    </div>
                  </div>

                  {(b.state === 'open' || b.state === 'half_open') && (
                    <div className="mt-4 pt-3 border-t border-border/40">
                      <Button
                        variant="secondary"
                        size="sm"
                        className="w-full text-xs min-h-[44px] sm:min-h-[38px] border-border/70 hover:border-accent text-text-primary font-semibold"
                        onClick={() => handleResetBreaker(b.provider_id, b.model || '')}
                        disabled={breakersError != null || sedangDireset}
                        aria-busy={sedangDireset}
                        title={breakersError != null ? t('perutean.sirkuitBasiJudul') : undefined}
                        aria-label={t('perutean.pulihkanSirkuitAria', { nama: providerName })}
                      >
                        <RotateCcw className="w-3.5 h-3.5 mr-1.5 text-accent-text" aria-hidden="true" />
                        {t('perutean.pulihkanSirkuitSekarang')}
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
