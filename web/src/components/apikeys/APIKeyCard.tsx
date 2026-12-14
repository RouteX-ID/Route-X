import React, { useEffect, useRef, useState } from 'react';
import {
  KeyRound,
  RotateCw,
  Trash2,
  Power,
  Copy,
  Check,
  Eye,
  EyeOff,
  ShieldAlert,
  Calendar,
  Layers,
  Activity,
  Sliders,
  Wallet,
  Pencil,
  FileCode,
} from 'lucide-react';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Tooltip } from '../common/Tooltip';
import { useToast } from '../../context/ToastContext';
import { copyTextToClipboard } from '../../utils/clipboard';
import { getErrorMessage } from '../../utils/error';
import { statusKlien, ringkasanBatas, catatanDorman } from '../../lib/statusKunci';
import { formatTanggal } from '../../lib/formatWaktu';
import { formatToken } from '../../lib/formatToken';
import type { APIKeyCardProps } from './types';
import { localeAktif } from '../../lib/bahasa/inti';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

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
  onUbah,
  onPaketPenyiapan,
  pemakaian,
  pemakaianTermuat = false,
}) => {
  const { t, tJamak } = useBahasa();
  const budgetPct =
    budget && budget.limitUsd > 0 ? (budget.spentUsd / budget.limitUsd) * 100 : 0;
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  // B-925: detak waktu kini agar lencana kedaluwarsa dinilai ulang
  // dalam sesi panjang (kartu tidak punya refetch sendiri).
  const [sekarang, setSekarang] = useState<number>(() => Date.now());
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const id = setInterval(() => setSekarang(Date.now()), 60_000);
    return () => {
      clearInterval(id);
      // B-927: timer salin ikut dibersihkan saat kartu terlepas —
      // tanpa ini timer 2000ms yatim menembak setCopied pada
      // komponen yang sudah tidak terpasang.
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);
  const [isRevealed, setIsRevealed] = useState(false);

  const displayKey = isRevealed && apiKey.raw_key ? apiKey.raw_key : apiKey.masked_key;

  // FE-17 (PR-F2): kunci yang sudah dicabut ditolak backend untuk
  // Aktifkan & Rotasi (409) — kartu wajib sadar status cabut lewat
  // status/revoked_at (pola statusKlien di Client.tsx), bukan hanya
  // membaca enabled yang juga false untuk kunci dicabut.
  // Konsolidasi Client (6 Des 2026): status 4 keadaan kini dari
  // lib/statusKunci — sumber kebenaran yang sama dengan halaman
  // gabungan (Dicabut > Kedaluwarsa > Nonaktif > Aktif).
  const status = statusKlien(apiKey);
  const dicabut = status === 'Dicabut';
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
      setCopied(true);
      if (punyaRaw) {
        toast.success(t('kunciApi.kunciDisalinPesan'), t('kunciApi.disalin'));
      } else {
        toast.warn(
          t('kunciApi.salinBertopengPeringatan'),
          t('kunciApi.menyalinBertopeng')
        );
      }
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch (err: unknown) {
      toast.error(t('kunciApi.gagalSalinKunci', { pesan: getErrorMessage(err) }));
    }
  };

  // Expiration calculation
  const getExpirationBadge = () => {
    if (!apiKey.expires_at) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-border/40 text-text-muted border border-border">
          <Calendar className="w-3 h-3 text-text-muted" aria-hidden="true" />
          {t('kunciApi.tanpaKedaluwarsa')}
        </span>
      );
    }

    const expiryDate = new Date(apiKey.expires_at);
    const now = new Date(sekarang);
    const diffMs = expiryDate.getTime() - now.getTime();
    const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    if (diffMs <= 0) {
      // Konsolidasi Client: lencana status di sampingnya sudah
      // berkata "Kedaluwarsa" (statusKlien) — lencana waktu membawa
      // tanggalnya agar tidak tampil dua pil identik berdampingan.
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20">
          <ShieldAlert className="w-3 h-3 text-rose-400" aria-hidden="true" />
          {t('kunciApi.kedaluwarsaSejak', { tanggal: formatTanggal(expiryDate) })}
        </span>
      );
    }

    if (diffDays <= 7) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20">
          <Calendar className="w-3 h-3 text-amber-400" aria-hidden="true" />
          {tJamak('kunciApi.sisaHariSatu', 'kunciApi.sisaHariLain', diffDays)}
        </span>
      );
    }

    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
        <Calendar className="w-3 h-3 text-emerald-400" aria-hidden="true" />
        {t('kunciApi.hinggaTanggal', { tanggal: formatTanggal(expiryDate) })}
      </span>
    );
  };

  // UI-3 ronde 2 PR #61: panel daftar kini p-3 sm:p-5 — tepi
  // pertama/terakhir artikel tidak menambah padding lagi agar
  // ritme vertikal tetap 12px ponsel / 20px desktop.
  return (
    <article className="py-4 first:pt-0 last:pb-0 flex flex-col justify-between gap-3">
      <div className="space-y-3">
        {/* Header: Nama Kunci, Status Badge & Expiration Badge */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <KeyRound className="w-5 h-5 text-text-muted shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <h3
                className="text-sm font-bold text-text-primary tracking-tight truncate"
                title={apiKey.name}
              >
                {apiKey.name}
              </h3>
              <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                {getExpirationBadge()}
              </div>
            </div>
          </div>
          <Badge
            variant={
              status === 'Dicabut'
                ? 'error'
                : status === 'Aktif'
                  ? 'success'
                  : status === 'Kedaluwarsa'
                    ? 'warn'
                    : 'neutral'
            }
            className="shrink-0"
          >
            {t(labelStatus[status])}
          </Badge>
        </div>

        {/* Monospace Masked Key Box dengan Tombol Copy dan Reveal Instan */}
        <div className="py-1 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {labelLingkungan && (
              <span className="px-1.5 py-0.5 rounded text-[11px] font-mono font-bold bg-accent/15 text-accent-text border border-accent/25 shrink-0">
                {labelLingkungan}
              </span>
            )}
            <span className="font-mono text-xs text-text-primary truncate select-all">
              {displayKey}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {apiKey.raw_key && (
              <Tooltip content={isRevealed ? t('kunciApi.sembunyikanKunci') : t('kunciApi.tampilkanKunci')} position="top">
                <button
                  type="button"
                  onClick={() => setIsRevealed(!isRevealed)}
                  aria-pressed={isRevealed}
                  aria-label={isRevealed ? t('kunciApi.sembunyikanKunciMentahAria') : t('kunciApi.lihatKunciMentahAria')}
                  className="min-h-[44px] min-w-[44px] p-2 text-text-muted hover:text-text-primary rounded-nav transition-colors flex items-center justify-center cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                >
                  {isRevealed ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </Tooltip>
            )}

            {/* B-981: hideOnMobile (keluarga B-874/B-825) — gelembung
                nilai bertopeng 71 karakter (whitespace-nowrap tanpa
                max-width) meluber melewati viewport 375px dan terpotong
                overflow-hidden Card; tombol salin tetap dapat dipakai
                di ponsel (aria-label utuh), gelembungnya saja yang
                tidak tampil di layar kecil. */}
            <Tooltip content={copied ? t('kunciApi.tersalin') : apiKey.raw_key ? t('kunciApi.salinKunciApi') : t('kunciApi.salinBertopengTooltip')} position="top" hideOnMobile>
              <button
                type="button"
                onClick={handleCopy}
                aria-label={t('kunciApi.salinKunciUntukAria', { nama: apiKey.name })}
                className="min-h-[44px] min-w-[44px] p-2 text-text-muted hover:text-accent-text rounded-nav transition-colors flex items-center justify-center cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
              >
                {copied ? (
                  <Check className="w-4 h-4 text-accent-text" aria-hidden="true" />
                ) : (
                  <Copy className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </Tooltip>
          </div>
        </div>

        {/* Metric Details: RPM/TPM, Last used, Cakupan yang Diizinkan */}
        <div className="text-xs divide-y divide-border/40">
          <div className="flex justify-between py-1 items-center">
            <span className="text-text-muted flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
              {t('kunciApi.batasRpmTpm')}
            </span>
            <span className="font-mono text-text-primary font-medium">
              {apiKey.rate_limit_rpm ?? apiKey.rpm_limit ?? '∞'} RPM /{' '}
              {apiKey.rate_limit_tpm ?? apiKey.tpm_limit ?? '∞'} TPM
            </span>
          </div>

          <div className="flex justify-between py-1 items-center">
            <span className="text-text-muted flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
              {t('kunciApi.terakhirDigunakan')}
            </span>
            <span className="font-mono text-text-secondary">
              {apiKey.last_used_at ? formatTanggal(apiKey.last_used_at) : t('kunciApi.belumPernah')}
            </span>
          </div>

          <div className="flex justify-between py-1 items-center">
            <span className="text-text-muted flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
              {t('kunciApi.dibuat')}
            </span>
            <span className="font-mono text-text-secondary">
              {formatTanggal(apiKey.created_at)}
            </span>
          </div>

          <div className="flex justify-between py-1 items-center">
            <span className="text-text-muted flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
              {t('kunciApi.cakupanDiizinkan')}
            </span>
            <span className="font-mono text-xs">
              {apiKey.allowed_models && apiKey.allowed_models.length > 0 ? (
                <span className="text-amber-400 font-medium">
                  {tJamak('kunciApi.modelDibatasiSatu', 'kunciApi.modelDibatasiLain', apiKey.allowed_models.length)}
                  {apiKey.allowed_providers && apiKey.allowed_providers.length > 0
                    ? tJamak('kunciApi.penyediaKurungSatu', 'kunciApi.penyediaKurungLain', apiKey.allowed_providers.length)
                    : ''}
                </span>
              ) : apiKey.allowed_providers && apiKey.allowed_providers.length > 0 ? (
                // FE-08 (issue #49): pembatasan khusus-penyedia
                // (tanpa batasan model) BUKAN akses bebas.
                <span className="text-amber-400 font-medium">
                  {tJamak('kunciApi.hanyaPenyediaSatu', 'kunciApi.hanyaPenyediaLain', apiKey.allowed_providers.length)}
                </span>
              ) : (
                <span className="text-text-primary font-medium">{t('kunciApi.semuaModelBebas')}</span>
              )}
            </span>
          </div>

          {batasKuota.length > 0 && (
            <div className="flex justify-between py-1 items-center gap-3">
              <span className="text-text-muted flex items-center gap-1.5 shrink-0">
                <Activity className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
                {t('kunciApi.batasKuota')}
              </span>
              <span className="font-mono text-text-primary font-medium text-right">
                {batasKuota.join(' · ')}
              </span>
            </div>
          )}

          {(apiKey.ip_allowlist || []).length > 0 && (
            <div className="flex justify-between py-1 items-center gap-3">
              <span className="text-text-muted flex items-center gap-1.5 shrink-0">
                <ShieldAlert className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
                {t('kunciApi.ipDiizinkan')}
              </span>
              <span className="font-mono text-[11px] text-text-secondary text-right">
                {(apiKey.ip_allowlist || []).join(', ')}
              </span>
            </div>
          )}

          {pemakaianTermuat && (
            <div className="flex justify-between py-1 items-center">
              <span className="text-text-muted flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
                {t('kunciApi.pemakaian24Jam')}
              </span>
              <span className="font-mono text-text-secondary">
                {pemakaian
                  ? t('kunciApi.pemakaianRingkasan', {
                      permintaan: pemakaian.requests.toLocaleString(localeAktif()),
                      labelPermintaan: tJamak('kunciApi.labelPermintaanSatu', 'kunciApi.labelPermintaanLain', pemakaian.requests),
                      token: formatToken(pemakaian.total_tokens),
                      labelToken: tJamak('kunciApi.labelTokenSatu', 'kunciApi.labelTokenLain', pemakaian.total_tokens),
                    })
                  : t('kunciApi.belumAdaPemakaian')}
              </span>
            </div>
          )}
        </div>

        {dorman && (
          <p className="text-[11px] text-amber-300/90 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
            {t('kunciApi.dormanTinjau', { catatan: dorman })}
          </p>
        )}

        {/* Batang anggaran per kunci (sampel 09) — data nyata entitas Budget scope api_key.
            B-558: saat query ['budgets'] terakhir gagal, meter yang
            tampil berasal dari data basi — angka + persen diganti
            penanda netral '—', batang tanpa isi definitif, dan
            penanda basi persisten; tanpa ini $45.00 / $50.00 (90%)
            tampil pasti dari data basi. */}
        {budget && budget.limitUsd > 0 && (
          budgetGagal ? (
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs">
                <span className="text-text-muted flex items-center gap-1.5">
                  <Wallet className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
                  {t('kunciApi.anggaranPeriode', { periode: labelPeriode[budget.periodLabel] ? t(labelPeriode[budget.periodLabel]) : budget.periodLabel })}
                </span>
                <span className="font-mono text-amber-400">—</span>
              </div>
              <div
                className="w-full h-[5px] bg-bg-surface-2 rounded-full overflow-hidden"
                role="progressbar"
                aria-label={t('kunciApi.pemakaianAnggaranBelumTerukurAria', { nama: apiKey.name })}
              />
              <p className="text-[11px] leading-relaxed text-amber-300">
                {t('kunciApi.dataAnggaranBasi')}
              </p>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs">
                <span className="text-text-muted flex items-center gap-1.5">
                  <Wallet className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
                  {t('kunciApi.anggaranPeriode', { periode: labelPeriode[budget.periodLabel] ? t(labelPeriode[budget.periodLabel]) : budget.periodLabel })}
                </span>
                <span className="font-mono text-text-secondary">
                  ${budget.spentUsd.toFixed(2)} / ${budget.limitUsd.toFixed(2)} ({Math.min(100, Math.round(budgetPct))}%)
                </span>
              </div>
              <div
                className="w-full h-[5px] bg-bg-surface-2 rounded-full overflow-hidden"
                role="progressbar"
                aria-label={t('kunciApi.pemakaianAnggaranAria', { nama: apiKey.name })}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(100, Math.round(budgetPct))}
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
            </div>
          )
        )}
      </div>

      {/* Action Buttons: Cakupan yang Diizinkan, Aktif/Nonaktif, Rotasi, Hapus.
          Ronde 3 PR #59 (temuan Neon #4): kunci dicabut adalah kunci mati
          permanen — tombol Cakupan disembunyikan seperti Aktifkan/Rotasi
          (pola kartu Client B-1646/B-1673); hanya Hapus yang tersisa,
          diratakan ke kanan. */}
      <div
        className={
          dicabut
            ? 'flex items-center gap-2 flex-wrap justify-end'
            : 'flex items-center gap-2 flex-wrap justify-between'
        }
      >
        {!dicabut && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onOpenAllowed(apiKey)}
            icon={<Sliders className="w-3.5 h-3.5" aria-hidden="true" />}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 text-xs"
            aria-label={t('kunciApi.konfigurasiCakupanAria', { nama: apiKey.name })}
          >
            {t('kunciApi.cakupanDiizinkan')}
          </Button>
        )}
        <div className="flex items-center gap-2 w-full sm:w-auto justify-end flex-wrap">
          {!dicabut && (
            <>
              {/* Konsolidasi Client (6 Des 2026): Paket Penyiapan
                  hanya untuk kunci Aktif (B-1746) dan Ubah membuka
                  modal Ubah lengkap halaman gabungan — keduanya
                  hanya dirender bila halaman memasang prop-nya. */}
              {status === 'Aktif' && onPaketPenyiapan && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onPaketPenyiapan(apiKey)}
                  icon={<FileCode className="w-3.5 h-3.5" aria-hidden="true" />}
                  className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-0 whitespace-nowrap text-xs"
                  aria-label={t('kunciApi.paketPenyiapanAria', { nama: apiKey.name })}
                >
                  {t('kunciApi.paketPenyiapan')}
                </Button>
              )}
              {onUbah && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onUbah(apiKey)}
                  icon={<Pencil className="w-3.5 h-3.5" aria-hidden="true" />}
                  className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-0 text-xs"
                  aria-label={t('kunciApi.ubahKlienAria', { nama: apiKey.name })}
                >
                  {t('kunciApi.ubah')}
                </Button>
              )}
              {/* B-1644: sakelar hanya untuk kunci yang masih bisa
                  dihidup-matikan (Aktif/Nonaktif) — Kedaluwarsa
                  adalah keadaan akhir dari sisi tampil. */}
              {(status === 'Aktif' || status === 'Nonaktif') && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onToggleEnabled(apiKey)}
                  disabled={isToggling}
                  icon={<Power className="w-3.5 h-3.5" aria-hidden="true" />}
                  className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-0 text-xs"
                  aria-label={
                    apiKey.enabled
                      ? t('kunciApi.nonaktifkanKunciAria', { nama: apiKey.name })
                      : t('kunciApi.aktifkanKunciAria', { nama: apiKey.name })
                  }
                >
                  {apiKey.enabled ? t('kunciApi.nonaktifkan') : t('kunciApi.aktifkan')}
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onRotate(apiKey.id)}
                disabled={isRotating}
                isLoading={isRotating}
                icon={<RotateCw className="w-3.5 h-3.5" aria-hidden="true" />}
                className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-0 text-xs"
                aria-label={t('kunciApi.rotasiKunciAria', { nama: apiKey.name })}
              >
                {t('kunciApi.rotasi')}
              </Button>
            </>
          )}
          <Button
            variant="danger"
            size="sm"
            onClick={() => onDelete(apiKey)}
            disabled={isDeleting}
            isLoading={isDeleting}
            icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
            className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-0 text-xs"
            aria-label={t('kunciApi.hapusKunciPermanenAria', { nama: apiKey.name })}
          >
            {t('kunciApi.hapus')}
          </Button>
        </div>
      </div>
    </article>
  );
};
