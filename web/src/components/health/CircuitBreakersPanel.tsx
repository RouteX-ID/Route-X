import React, { useEffect, useId, useState } from 'react';
import type { CircuitBreakerStatus, Model, Provider, RoutingRule } from '../../types';
import { keadaanMuat, teksHitungKeadaan } from '../../lib/keadaanMuat';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { QueryError } from '../common/QueryError';
import { PenandaDataTerakhir } from '../common/PenandaDataTerakhir';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';
import { localeAktif, t as terjemah } from '../../lib/bahasa/inti';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { kelasPanelKesehatan } from './kelas';

// Panel "Pemutus Sirkuit" (Refaktor UI/UX Des 2026): pindah dari
// halaman Perutean ke Kesehatan Sistem — keadaan sirkuit adalah
// kesehatan operasional, bukan konfigurasi rute — dan dirombak ke
// bahasa Calm Console: SATU panel, tanpa ubin ikon 40px, tanpa pil
// berdenyut (animate-ping), tanpa bayangan, dan tanpa kartu per
// breaker di dalam panel (panel-dalam-panel). Breaker yang abnormal
// kini baris padat berpemisah garis rambut. Seluruh gerbang kejujuran
// lama (B-312, B-449, B-491, B-511, B-518, B-555, B-673, B-680,
// B-1090, FE-20) dipertahankan apa adanya.

export interface CircuitBreakersPanelProps {
  breakers: CircuitBreakerStatus[];
  providers: Provider[];
  // Rule + katalog model untuk gema konfigurasi efektif per breaker —
  // tanpa endpoint baru (R2 Fase 2).
  rules: RoutingRule[];
  models: Model[];
  isBreakersLoading: boolean;
  breakersError: string | null;
  loadBreakers: () => Promise<void>;
  handleResetBreaker: (providerId: string, model: string) => Promise<void>;
  // B-1090 (Putaran #21 K-01): kunci "provider:model" breaker yang
  // sedang direset — tombol pulihnya nonaktif selama pending.
  resettingBreakerKey?: string | null;
  // B-449: daftar provider (sumber terpisah) gagal dimuat — hitungan
  // provider belum terukur.
  providersGagal?: boolean;
  // B-491: daftar rule/model gagal dimuat — label "Bawaan server"
  // diturunkan dari keduanya, jadi kegagalannya membuat label itu
  // belum terukur, bukan klaim definitif.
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
  // FE-05 (issue #49): backend mengurutkan priority MENAIK (angka
  // terkecil menang); pengurutan menurun lama menampilkan konfigurasi
  // milik aturan berprioritas TERENDAH.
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
  const idJudul = useId();
  // FE-20 (ronde 2+3 PR #62): 'unknown' — dan state lain di luar
  // open/half_open/closed — berarti belum terukur, BUKAN terganggu
  // dan BUKAN sehat; dihitung terpisah agar ringkasan tidak
  // mengklaim salah satunya (fail-closed).
  const totalAbnormalBreakers = breakers.filter(
    (b) => b.state === 'open' || b.state === 'half_open',
  ).length;
  const totalUnknownBreakers = breakers.filter(
    (b) => b.state !== 'open' && b.state !== 'half_open' && b.state !== 'closed',
  ).length;
  // B-312: klaim sehat hanya sah dari data yang benar-benar tiba.
  const statusDiketahui = !isBreakersLoading && !breakersError;
  const klaimSehat =
    statusDiketahui && totalAbnormalBreakers === 0 && totalUnknownBreakers === 0;
  // B-555: klaim TERGANGGU pun hanya sah dari data terukur — refetch
  // gagal (daftar lama dipertahankan) tidak boleh berlencana merah.
  const klaimTerganggu = statusDiketahui && totalAbnormalBreakers > 0;
  const klaimBelumTerukur =
    statusDiketahui && totalAbnormalBreakers === 0 && totalUnknownBreakers > 0;
  const tampilNetral =
    totalAbnormalBreakers === 0 && totalUnknownBreakers === 0 && !statusDiketahui;

  // Jam lokal untuk hitung mundur probe: berdetak tiap detik hanya
  // selama ada breaker yang menunggu probe, agar panel diam saat normal.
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
  // atau belum terukur dan tab terlihat (B-922).
  useEffect(() => {
    if (totalAbnormalBreakers === 0 && totalUnknownBreakers === 0) return;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadBreakers();
      }
    }, 15000);
    return () => clearInterval(id);
  }, [totalAbnormalBreakers, totalUnknownBreakers, loadBreakers]);

  // Ambang bawaan pada keadaan sehat: dari rule global prioritas
  // tertinggi (tanpa cakupan provider/model), bukan angka karangan.
  // B-518: hanya sah dari daftar yang segar.
  const ruleGlobalTeratas = [...rules]
    .filter((r) => r.enabled && (r.providers ?? []).length === 0 && !r.match_model_id)
    .sort((a, b) => a.priority - b.priority || (a.created_at ?? '').localeCompare(b.created_at ?? ''))[0];

  const ringkasan = klaimTerganggu
    ? { warna: 'text-rose-400', titik: 'bg-rose-400', teks: tJamak('perutean.sirkuitTergangguSatu', 'perutean.sirkuitTergangguLain', totalAbnormalBreakers) }
    : klaimSehat
      ? { warna: 'text-emerald-400', titik: 'bg-emerald-400', teks: t('perutean.semuaNormal') }
      : klaimBelumTerukur
        ? { warna: 'text-text-muted', titik: 'bg-text-muted', teks: tJamak('perutean.sirkuitBelumTerukurSatu', 'perutean.sirkuitBelumTerukurLain', totalUnknownBreakers) }
        : {
            warna: 'text-text-muted',
            titik: 'bg-text-muted',
            teks: isBreakersLoading ? t('perutean.memuatStatusSirkuit') : t('perutean.statusSirkuitTidakTersedia'),
          };

  return (
    <section aria-labelledby={idJudul} className={kelasPanelKesehatan}>
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 id={idJudul} className="text-sm font-medium text-text-primary tracking-tight">
              {t('perutean.pemutusSirkuit')}
            </h2>
            <span className={`inline-flex items-center gap-1.5 text-label font-medium ${ringkasan.warna}`}>
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${ringkasan.titik}`} aria-hidden="true" />
              {ringkasan.teks}
            </span>
          </div>
          <p className="mt-0.5 text-label text-text-muted leading-relaxed">{t('perutean.proteksiIsolasi')}</p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={loadBreakers}
          isLoading={isBreakersLoading}
          className="self-start shrink-0"
          aria-label={t('perutean.segarkanSirkuitAria')}
          icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
        >
          {t('umum.segarkan')}
        </Button>
      </div>

      {breakersError && (
        <div className="mt-3">
          <QueryError message={breakersError} onRetry={() => void loadBreakers()} />
        </div>
      )}

      {/* B-673: penanda per SUMBER DATA breakers itu sendiri — baris di
          bawah (satu-satunya cabang berisi saat error) wajib menyatakan
          datanya basi dari breakersError panel ini. */}
      {breakersError != null && breakers.length > 0 && (
        <PenandaDataTerakhir pesan={t('perutean.penandaSirkuitBasi')} />
      )}

      {tampilNetral ? (
        <div className="mt-3 pt-3 border-t border-border/60">
          <h3 className="text-xs font-medium text-text-primary">
            {isBreakersLoading ? t('perutean.memuatStatusSirkuitKecil') : t('perutean.statusSirkuitTidakTersediaKecil')}
          </h3>
          <p className="text-label text-text-secondary mt-0.5 leading-relaxed max-w-xl">
            {isBreakersLoading ? t('perutean.statusSirkuitDimuat') : t('perutean.statusSirkuitGagal')}
          </p>
        </div>
      ) : breakers.length === 0 || (totalAbnormalBreakers === 0 && totalUnknownBreakers === 0) ? (
        <div className="mt-3 pt-3 border-t border-border/60 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-xs font-medium text-text-primary">{t('perutean.seluruhSirkuitNormal')}</h3>
            <p className="text-label text-text-secondary mt-0.5 leading-relaxed max-w-xl">
              {t('perutean.proteksiAktif')}
            </p>
          </div>
          {/* Tiga angka ringkas sebagai daftar definisi datar — bukan
              chip berbingkai (B-1658/B-1668). */}
          <dl className="grid grid-cols-3 gap-4 shrink-0 text-left lg:text-right">
            <div className="min-w-0">
              <dt className="text-label text-text-muted">{t('perutean.penyediaDipantau')}</dt>
              <dd className="mt-0.5 text-xs font-mono text-text-primary">
                {t('perutean.terhubungNilai', {
                  jumlah: teksHitungKeadaan(
                    keadaanMuat({ memuat: false, gagal: providersGagal, jumlah: providers.length }),
                    providers.length,
                  ),
                })}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-label text-text-muted">{t('perutean.sirkuitTerputus')}</dt>
              <dd className="mt-0.5 text-xs font-mono text-emerald-400">{t('perutean.nolAman')}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-label text-text-muted">{t('perutean.ambangIsolasi')}</dt>
              {/* Polesan Q-03: nilai pasif — teks utama, bukan aksen. */}
              <dd className="mt-0.5 text-xs font-mono text-text-primary">
                {ruleGlobalTeratas && !rulesGagal
                  ? t('perutean.ambangGagalSampel', { jumlah: ruleGlobalTeratas.failure_threshold })
                  : rulesGagal || modelsGagal
                    ? '—'
                    : t('perutean.bawaanServerKapital')}
              </dd>
            </div>
          </dl>
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-border/60 border-t border-border/60">
          {breakers.map((b) => {
            const provObj = providers.find((p) => p.id === b.provider_id);
            const providerName = provObj?.display_name || provObj?.name || b.provider_id;
            const isTrip = b.state === 'open';
            const isHalf = b.state === 'half_open';
            // FE-20: hijau "Normal" hanya untuk state yang dikenal
            // ('closed'); segala nilai lain jatuh ke netral. Bentuk
            // ternary label di bawah dipertahankan verbatim — penjaga
            // korpus B-1121 menguncinya.
            const statusDikenal = b.state === 'open' || b.state === 'half_open' || b.state === 'closed';
            const konf = konfigurasiEfektif(b, rules, models);
            // B-511 + B-518: konfigurasi diturunkan dari rule/model;
            // daftar rule basi atau rule khusus-model yang tak bisa
            // dinilai (model gagal) membuatnya "belum terukur".
            const konfMeragukan =
              konf != null &&
              (rulesGagal ||
                (modelsGagal &&
                  rules.some((r) => {
                    if (!r.enabled || !r.match_model_id) return false;
                    const cakupan = r.providers ?? [];
                    return cakupan.length === 0 || cakupan.some((p) => p.provider_id === b.provider_id);
                  })));
            const sisaProbeDtk = b.next_probe_at
              ? Math.max(0, Math.round((new Date(b.next_probe_at).getTime() - sekarang) / 1000))
              : null;
            // B-1090: breaker baris ini sedang direset.
            const sedangDireset = resettingBreakerKey === `${b.provider_id}:${b.model || ''}`;

            return (
              <li
                key={`${b.provider_id}:${b.model || ''}`}
                data-testid={`breaker-${b.provider_id}-${b.model || 'all'}`}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center gap-x-4 gap-y-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        isTrip ? 'bg-rose-400' : isHalf ? 'bg-amber-400' : statusDikenal ? 'bg-emerald-400' : 'bg-text-muted'
                      }`}
                      aria-hidden="true"
                    />
                    {/* Label kolom "Penyedia Upstream" kartu lama kini
                        hanya untuk pembaca layar — baris padat tidak
                        mengulang label di atas tiap nama. */}
                    <span className="text-xs font-medium text-text-primary truncate">
                      <span className="sr-only">{t('perutean.penyediaUpstream')}: </span>
                      {providerName}
                    </span>
                    <span className="text-label font-mono text-text-muted truncate">
                      {b.model || t('perutean.semuaModelPenyedia')}
                    </span>
                    {statusDikenal ? (
                      <Badge variant={isTrip ? 'error' : isHalf ? 'warn' : 'success'}>
                        {isTrip ? t('perutean.terisolasi') : isHalf ? t('perutean.ujiCoba') : t('perutean.normal')}
                      </Badge>
                    ) : (
                      <Badge variant="neutral">{t('perutean.tidakDiketahui')}</Badge>
                    )}
                  </div>
                  {/* B-680: nama provider berasal dari sumber providers —
                      bila refetch sumber itu gagal, nama lama wajib
                      berpenanda data terakhir. */}
                  {providersGagal && provObj && (
                    <p role="status" className="text-label text-amber-300 flex items-start gap-1.5 mt-1">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden="true" />
                      <span>{t('perutean.namaPenyediaBasi')}</span>
                    </p>
                  )}
                  <p className="mt-1 text-label text-text-muted font-mono flex flex-wrap gap-x-4 gap-y-0.5">
                    <span>
                      {t('perutean.kegagalanKonsekutif')}{' '}
                      <span className={isTrip ? 'text-rose-300' : 'text-text-primary'}>{b.failure_count ?? 0}x</span>
                    </span>
                    {b.next_probe_at && (
                      <span>
                        {t('perutean.jadwalUjiProbe')}{' '}
                        <span className="text-amber-300">
                          {new Date(b.next_probe_at).toLocaleTimeString(localeAktif(), {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                        {sisaProbeDtk !== null && (
                          <>
                            {' '}
                            ({sisaProbeDtk > 0 ? t('perutean.detikLagi', { jumlah: sisaProbeDtk }) : t('perutean.segera')})
                          </>
                        )}
                      </span>
                    )}
                    <span>
                      {t('perutean.konfigurasiEfektif')}{' '}
                      <span className="text-text-primary">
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
                      {konf && !konfMeragukan && (
                        <>
                          {' '}
                          {t('perutean.dariAturan', { nama: konf.rule.name })}
                          {konf.jumlahRuleLain > 0 &&
                            tJamak('perutean.aturanLainMencakupSatu', 'perutean.aturanLainMencakupLain', konf.jumlahRuleLain)}
                        </>
                      )}
                    </span>
                  </p>
                </div>

                {(b.state === 'open' || b.state === 'half_open') && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="shrink-0 self-start sm:self-center"
                    onClick={() => handleResetBreaker(b.provider_id, b.model || '')}
                    disabled={breakersError != null || sedangDireset}
                    aria-busy={sedangDireset}
                    title={breakersError != null ? t('perutean.sirkuitBasiJudul') : undefined}
                    aria-label={t('perutean.pulihkanSirkuitAria', { nama: providerName })}
                    icon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
                  >
                    {t('perutean.pulihkanSirkuitSekarang')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
