import React, { useEffect, useState } from 'react';
import { RotateCw, Trash2, Power, Copy, Check, Sliders, Pencil, FileCode } from 'lucide-react';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Drawer } from '../common/Drawer';
import { Tooltip } from '../common/Tooltip';
import { useToast } from '../../context/ToastContext';
import { copyTextToClipboard } from '../../utils/clipboard';
import { getErrorMessage } from '../../utils/error';
import { statusKlien, ringkasanBatas, catatanDorman } from '../../lib/statusKunci';
import { formatTanggal } from '../../lib/formatWaktu';
import { formatAngka, formatToken } from '../../lib/formatToken';
import type { APIKeyCardProps } from './types';
import { localeAktif } from '../../lib/bahasa/inti';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import { useStatusSalin } from '../../lib/useStatusSalin';

// Tahap 4 refaktor UI/UX: satu kunci = satu BARIS ringkas (nama, status,
// kunci bertopeng, pemakaian, anggaran). Rincian batas/cakupan dan
// seluruh aksi hidup di drawer Detail.
export const APIKeyCard: React.FC<APIKeyCardProps> = ({
  apiKey,
  onOpenAllowed,
  onRotate,
  onToggleEnabled,
  onDelete,
  budget,
  budgetGagal = false,
  isToggling = false,
  isRotating = false,
  isDeleting = false,
  aksiTerkunci = false,
  onUbah,
  onPaketPenyiapan,
  pemakaian,
  pemakaianTermuat = false,
}) => {
  const { t, tJamak } = useBahasa();
  const budgetPct =
    budget && budget.limitUsd > 0 ? (budget.spentUsd / budget.limitUsd) * 100 : 0;
  const { toast } = useToast();
  const [copied, tandaiCopied] = useStatusSalin(false);
  // B-925: detak waktu kini agar lencana kedaluwarsa dinilai ulang
  // dalam sesi panjang (kartu tidak punya refetch sendiri).
  const [sekarang, setSekarang] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setSekarang(Date.now()), 60_000);
    return () => {
      clearInterval(id);
    };
  }, []);
  const [detailTerbuka, setDetailTerbuka] = useState(false);

  // FE-17 (PR-F2): kunci yang sudah dicabut ditolak backend untuk
  // Aktifkan & Rotasi (409) — kartu wajib sadar status cabut lewat
  // status/revoked_at (pola statusKlien di Client.tsx), bukan hanya
  // membaca enabled yang juga false untuk kunci dicabut.
  // Konsolidasi Client (6 Des 2026): status 4 keadaan kini dari
  // lib/statusKunci — sumber kebenaran yang sama dengan halaman
  // gabungan (Dicabut > Kedaluwarsa > Nonaktif > Aktif).
  const status = statusKlien(apiKey);
  const dicabut = status === 'Dicabut';
  // Rotasi mencabut kunci lama: detailnya ditutup agar tidak tertinggal
  // di belakang drawer paket penyiapan.
  useEffect(() => {
    if (dicabut) setDetailTerbuka(false);
  }, [dicabut]);
  const dorman = catatanDorman(apiKey);
  // Ronde 2 PR #61 (temuan Neon #3): RPS JANGAN ikut terbuang —
  // baris Batas Laju hanya merender RPM/TPM, jadi batas RPS yang
  // terpasang hilang total dari kartu. RPM/TPM tetap di barisnya.
  const batasKuota = ringkasanBatas(apiKey).filter((b) => !/^(RPM|TPM) /.test(b));

  // B-1601: lencana lingkungan diturunkan dari prefix yang benar-benar
  // diterbitkan server (KeyDTO.prefix) — kunci bawaan terbit sk_test_
  // dan tidak boleh dilabeli PRODUKSI; prefix tak dikenal tampil tanpa
  // lencana daripada mengarang label.
  const labelLingkungan =
    apiKey.prefix === 'sk_live_'
      ? t('kunciApi.produksi')
      : apiKey.prefix === 'sk_test_'
        ? t('kunciApi.pengujian')
        : null;
  // Label status tampil mengikuti bahasa; nilai statusKlien tetap
  // kunci internal Indonesia untuk perbandingan (Client I5).
  const labelStatus: Record<string, KunciBahasa> = {
    Aktif: 'kunciApi.statusAktif',
    Nonaktif: 'kunciApi.statusNonaktif',
    Dicabut: 'kunciApi.statusDicabut',
    Kedaluwarsa: 'kunciApi.statusKedaluwarsa',
  };
  const labelPeriode: Record<string, KunciBahasa> = {
    Harian: 'kunciApi.periodeHarian',
    Mingguan: 'kunciApi.periodeMingguan',
    Bulanan: 'kunciApi.periodeBulanan',
    Total: 'kunciApi.periodeTotal',
  };

  const handleCopy = async () => {
    // Kejujuran salin (audit3 V-FJ-10): kunci penuh hanya tersedia sesaat
    // sesudah pembuatan/rotasi (raw_key). Di luar itu yang ada hanya nilai
    // bertopeng — menyalinnya tetap boleh, tetapi toast TIDAK boleh
    // menyatakan "kunci berhasil disalin" seolah nilai penuh yang tersalin.
    const punyaRaw = Boolean(apiKey.raw_key);
    const textToCopy = apiKey.raw_key || apiKey.masked_key;
    try {
      await copyTextToClipboard(textToCopy);
      tandaiCopied(true);
      if (punyaRaw) {
        toast.success(t('kunciApi.kunciDisalinPesan'), t('kunciApi.disalin'));
      } else {
        toast.warn(
          t('kunciApi.salinBertopengPeringatan'),
          t('kunciApi.menyalinBertopeng')
        );
      }
    } catch (err: unknown) {
      toast.error(t('kunciApi.gagalSalinKunci', { pesan: getErrorMessage(err) }));
    }
  };

  // Sisa masa berlaku. Yang mendesak (lampau atau <= 7 hari) tampil
  // sebagai lencana di baris; selebihnya cukup teks di drawer.
  const kedaluwarsa = (() => {
    if (!apiKey.expires_at) return { teks: t('kunciApi.tanpaKedaluwarsa'), varian: null };
    const expiryDate = new Date(apiKey.expires_at);
    const diffMs = expiryDate.getTime() - sekarang;
    const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    if (diffMs <= 0) {
      // Lencana status di sampingnya sudah berkata "Kedaluwarsa" —
      // lencana waktu membawa tanggalnya.
      return { teks: t('kunciApi.kedaluwarsaSejak', { tanggal: formatTanggal(expiryDate) }), varian: 'error' as const };
    }
    if (diffDays <= 7) {
      return { teks: tJamak('kunciApi.sisaHariSatu', 'kunciApi.sisaHariLain', diffDays), varian: 'warn' as const };
    }
    return { teks: t('kunciApi.hinggaTanggal', { tanggal: formatTanggal(expiryDate) }), varian: null };
  })();

  // Batas <= 0 berarti tidak terpasang pada kontrak backend
  // (lib/statusKunci), jadi tampil tanpa batas — bukan "0 RPM".
  const teksBatas = (nilai: number | undefined, satuan: string) =>
    `${typeof nilai === 'number' && nilai > 0 ? formatAngka(nilai) : '∞'} ${satuan}`;

  // FE-08 (issue #49): pembatasan khusus-penyedia (tanpa batasan
  // model) BUKAN akses bebas.
  const jumlahModel = apiKey.allowed_models?.length ?? 0;
  const jumlahPenyedia = apiKey.allowed_providers?.length ?? 0;
  const teksCakupan =
    jumlahModel > 0
      ? tJamak('kunciApi.modelDibatasiSatu', 'kunciApi.modelDibatasiLain', jumlahModel) +
        (jumlahPenyedia > 0
          ? tJamak('kunciApi.penyediaKurungSatu', 'kunciApi.penyediaKurungLain', jumlahPenyedia)
          : '')
      : jumlahPenyedia > 0
        ? tJamak('kunciApi.hanyaPenyediaSatu', 'kunciApi.hanyaPenyediaLain', jumlahPenyedia)
        : t('kunciApi.semuaModelBebas');

  const teksPemakaian = pemakaian
    ? t('kunciApi.pemakaianRingkasan', {
        permintaan: pemakaian.requests.toLocaleString(localeAktif()),
        labelPermintaan: tJamak('kunciApi.labelPermintaanSatu', 'kunciApi.labelPermintaanLain', pemakaian.requests),
        token: formatToken(pemakaian.total_tokens),
        labelToken: tJamak('kunciApi.labelTokenSatu', 'kunciApi.labelTokenLain', pemakaian.total_tokens),
      })
    : t('kunciApi.belumAdaPemakaian');
  const teksTerakhir = apiKey.last_used_at ? formatTanggal(apiKey.last_used_at) : t('kunciApi.belumPernah');

  const varianStatus =
    status === 'Dicabut' ? 'error' : status === 'Aktif' ? 'success' : status === 'Kedaluwarsa' ? 'warn' : 'neutral';

  // Aksi yang membuka drawer lain menutup drawer ini lebih dulu agar
  // tidak ada dua panel bertumpuk.
  const pindahKe = (aksi: () => void) => () => {
    setDetailTerbuka(false);
    aksi();
  };

  const labelAnggaran = budget
    ? t('kunciApi.anggaranPeriode', { periode: labelPeriode[budget.periodLabel] ? t(labelPeriode[budget.periodLabel]) : budget.periodLabel })
    : '';

  const baris = (label: string, isi: React.ReactNode, mono = false) => (
    <>
      <dt className="text-text-muted">{label}</dt>
      <dd className={`text-text-primary min-w-0 break-words ${mono ? 'font-mono tabular-nums' : ''}`}>{isi}</dd>
    </>
  );

  return (
    <article className="p-3 sm:px-5 sm:py-4 grid gap-x-6 gap-y-3 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_auto] lg:items-center">
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <h3 className="text-sm font-semibold text-text-primary tracking-tight truncate min-w-0">{apiKey.name}</h3>
          <Badge variant={varianStatus} className="shrink-0">
            {t(labelStatus[status])}
          </Badge>
          {kedaluwarsa.varian && !dicabut && <Badge variant={kedaluwarsa.varian}>{kedaluwarsa.teks}</Badge>}
        </div>
        <div className="mt-0.5 flex items-center gap-1 min-w-0">
          <span className="font-mono text-xs text-text-secondary truncate select-all">
            {apiKey.masked_key}
          </span>
          {/* B-981: hideOnMobile — gelembung panjang tidak boleh
              meluber melewati viewport ponsel. */}
          <Tooltip content={copied ? t('kunciApi.tersalin') : apiKey.raw_key ? t('kunciApi.salinKunciApi') : t('kunciApi.salinBertopengTooltip')} position="top" hideOnMobile>
            <button
              type="button"
              onClick={handleCopy}
              aria-label={t('kunciApi.salinKunciUntukAria', { nama: apiKey.name })}
              className="min-h-[44px] min-w-[44px] sm:pointer-fine:min-h-[28px] sm:pointer-fine:min-w-[28px] text-text-muted hover:text-white hover:bg-bg-surface-2 rounded-nav transition-colors flex items-center justify-center cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          </Tooltip>
        </div>
      </div>

      <div className="min-w-0 space-y-1.5">
        <div className="text-xs text-text-muted">
          {t('kunciApi.terakhirDigunakan')}{' '}
          <span className="font-mono tabular-nums text-text-secondary">{teksTerakhir}</span>
          {pemakaianTermuat && pemakaian && (
            <span className="block mt-0.5">
              {t('kunciApi.pemakaian24Jam')}{' '}
              <span className="font-mono tabular-nums text-text-secondary">{teksPemakaian}</span>
            </span>
          )}
        </div>
        {dorman && (
          <p className="text-label text-amber-300/90 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
            {t('kunciApi.dormanTinjau', { catatan: dorman })}
          </p>
        )}
        {/* Meter anggaran per kunci. B-558: saat sumber anggaran gagal,
            angka dan persen diganti "—" berpenanda, bukan data basi
            yang tampil pasti. */}
        {budget && budget.limitUsd > 0 && (
          <div className="space-y-1">
            <div className="flex justify-between items-center gap-3 text-xs">
              <span className="text-text-muted">{labelAnggaran}</span>
              {budgetGagal ? (
                <span className="font-mono text-text-muted">—</span>
              ) : (
                <span className="font-mono tabular-nums text-text-secondary">
                  ${budget.spentUsd.toFixed(2)} / ${budget.limitUsd.toFixed(2)} ({Math.round(budgetPct)}%)
                </span>
              )}
            </div>
            {budgetGagal ? (
              <>
                <div
                  className="w-full h-1.5 bg-bg-surface-3 rounded-full overflow-hidden"
                  role="progressbar"
                  aria-label={t('kunciApi.pemakaianAnggaranBelumTerukurAria', { nama: apiKey.name })}
                />
                <p className="text-label leading-relaxed text-amber-300">{t('kunciApi.dataAnggaranBasi')}</p>
              </>
            ) : (
              <div
                className="w-full h-1.5 bg-bg-surface-3 rounded-full overflow-hidden"
                role="progressbar"
                aria-label={t('kunciApi.pemakaianAnggaranAria', { nama: apiKey.name })}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(100, Math.round(budgetPct))}
                aria-valuetext={`${Math.round(budgetPct)}%`}
              >
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    budgetPct >= 100
                      ? 'bg-status-error'
                      : budgetPct >= budget.thresholdPct
                        ? 'bg-status-warn'
                        : 'bg-accent'
                  }`}
                  style={{ width: `${Math.min(100, budgetPct)}%` }}
                />
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex justify-end">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setDetailTerbuka(true)}
          aria-label={t('kunciApi.detailAria', { nama: apiKey.name })}
        >
          {t('umum.detail')}
        </Button>
      </div>

      <Drawer
        isOpen={detailTerbuka}
        onClose={() => setDetailTerbuka(false)}
        title={apiKey.name}
        subtitle={apiKey.masked_key}
        lebar="lebar"
        footer={
          <div className="flex w-full flex-wrap items-center gap-2">
            {!dicabut && (
              <>
                {/* B-1644: sakelar hanya untuk kunci yang masih bisa
                    dihidup-matikan — Kedaluwarsa adalah keadaan akhir
                    dari sisi tampil. */}
                {(status === 'Aktif' || status === 'Nonaktif') && (
                  <Button
                    variant="secondary"
                    onClick={() => onToggleEnabled(apiKey)}
                    disabled={isToggling || aksiTerkunci}
                    icon={<Power className="w-3.5 h-3.5" aria-hidden="true" />}
                    aria-label={t(apiKey.enabled ? 'kunciApi.nonaktifkanKunciAria' : 'kunciApi.aktifkanKunciAria', { nama: apiKey.name })}
                  >
                    {apiKey.enabled ? t('kunciApi.nonaktifkan') : t('kunciApi.aktifkan')}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  onClick={() => onRotate(apiKey.id)}
                  disabled={isRotating || aksiTerkunci}
                  isLoading={isRotating}
                  icon={<RotateCw className="w-3.5 h-3.5" aria-hidden="true" />}
                  aria-label={t('kunciApi.rotasiKunciAria', { nama: apiKey.name })}
                >
                  {t('kunciApi.rotasi')}
                </Button>
              </>
            )}
            {/* B-1646/B-1673: kunci dicabut adalah kunci mati permanen —
                hanya Hapus yang tersisa. */}
            <Button
              variant="danger"
              onClick={() => onDelete(apiKey)}
              disabled={isDeleting || aksiTerkunci}
              isLoading={isDeleting}
              icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
              className="ml-auto"
              aria-label={t('kunciApi.hapusKunciPermanenAria', { nama: apiKey.name })}
            >
              {t('kunciApi.hapus')}
            </Button>
          </div>
        }
      >
        {!dicabut && (
          <div className="flex flex-wrap items-center gap-2">
            {onUbah && (
              <Button
                variant="secondary"
                size="sm"
                onClick={pindahKe(() => onUbah(apiKey))}
                disabled={aksiTerkunci}
                icon={<Pencil className="w-3.5 h-3.5" aria-hidden="true" />}
                aria-label={t('kunciApi.ubahKlienAria', { nama: apiKey.name })}
              >
                {t('kunciApi.ubah')}
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={pindahKe(() => onOpenAllowed(apiKey))}
              disabled={aksiTerkunci}
              icon={<Sliders className="w-3.5 h-3.5" aria-hidden="true" />}
              aria-label={t('kunciApi.konfigurasiCakupanAria', { nama: apiKey.name })}
            >
              {t('kunciApi.aturCakupan')}
            </Button>
            {/* B-1746: Paket Penyiapan hanya untuk kunci Aktif. */}
            {status === 'Aktif' && onPaketPenyiapan && (
              <Button
                variant="secondary"
                size="sm"
                onClick={pindahKe(() => onPaketPenyiapan(apiKey))}
                icon={<FileCode className="w-3.5 h-3.5" aria-hidden="true" />}
                aria-label={t('kunciApi.paketPenyiapanAria', { nama: apiKey.name })}
              >
                {t('kunciApi.paketPenyiapan')}
              </Button>
            )}
          </div>
        )}
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-xs">
          {labelLingkungan && baris(t('kunciApi.lingkungan'), labelLingkungan)}
          {baris(t('kunciApi.masaBerlaku'), kedaluwarsa.teks)}
          {baris(t('kunciApi.cakupanDiizinkan'), teksCakupan)}
          {baris(
            t('kunciApi.batasRpmTpm'),
            `${teksBatas(apiKey.rate_limit_rpm ?? apiKey.rpm_limit, 'RPM')} / ${teksBatas(apiKey.rate_limit_tpm ?? apiKey.tpm_limit, 'TPM')}`,
            true,
          )}
          {batasKuota.length > 0 && baris(t('kunciApi.batasKuota'), batasKuota.join(' · '), true)}
          {(apiKey.ip_allowlist || []).length > 0 &&
            baris(t('kunciApi.ipDiizinkan'), (apiKey.ip_allowlist || []).join(', '), true)}
          {pemakaianTermuat && baris(t('kunciApi.pemakaian24Jam'), teksPemakaian, true)}
          {baris(t('kunciApi.dibuat'), formatTanggal(apiKey.created_at), true)}
        </dl>
      </Drawer>
    </article>
  );
};
