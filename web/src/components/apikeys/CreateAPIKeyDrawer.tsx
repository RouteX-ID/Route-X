import React, { useEffect, useState } from 'react';
import { KeyRound, Shield, Clock, DollarSign, Activity } from 'lucide-react';
import { Drawer } from '../common/Drawer';
import { Button } from '../common/Button';
import { GalatField } from '../common/GalatField';
import { InputBilangan } from '../common/InputBilangan';
import { useToast } from '../../context/ToastContext';
import { usePenjagaPerubahan } from '../../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../../lib/useDaftarkanPemeriksaKotor';
import { parseJumlahUsd } from '../../utils/money';
import type { ExpirationPreset } from './types';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

export interface CreateAPIKeyDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (formData: {
    name: string;
    rpm_limit: number;
    tpm_limit: number;
    monthlyBudgetUsd: string;
    expiresAt?: string;
  }) => Promise<void>;
  isSubmitting?: boolean;
}

export const CreateAPIKeyDrawer: React.FC<CreateAPIKeyDrawerProps> = ({
  isOpen,
  onClose,
  onSubmit,
  isSubmitting = false,
}) => {
  const { t } = useBahasa();
  const { toast, confirmModal } = useToast();
  const [name, setName] = useState('');
  // B-1846: RPM/TPM kini dipegang sebagai BILANGAN lewat
  // InputBilangan (pola B-1843/PR #75) — dulu TEKS mentah (audit3
  // V-FF-06) yang divalidasi sebagai bilangan bulat >= 0 saat submit.
  // InputBilangan hanya meneruskan bilangan bulat sah >= 0 ke state
  // dan menampilkan galat per-field seketika saat mengetik; kolom
  // tak sah menahan submit lewat saluran FE-21 (kolomTakSah, B-1805)
  // sehingga nilai lama tidak pernah tersimpan diam-diam.
  const [rpm, setRpm] = useState(120);
  const [tpm, setTpm] = useState(100000);
  // B-944: nama + anggaran kini berkabel GalatField yang sama seperti
  // pasangan RPM/TPM — sebelumnya keduanya hanya toast, asimetris
  // dalam satu formulir. Toast dipertahankan (pola B-926).
  const [galatNama, setGalatNama] = useState(false);
  const [galatAnggaran, setGalatAnggaran] = useState<KunciBahasa | null>(null);
  const [monthlyBudgetUsd, setMonthlyBudgetUsd] = useState('');
  const [expirationPreset, setExpirationPreset] = useState<ExpirationPreset>('never');
  const [customDays, setCustomDays] = useState(30);
  // B-1805 (sapuan backlog): saluran validitas FE-21 — InputBilangan
  // Hari kedaluwarsa melaporkan tak-sah lewat onValidityChange. Selama
  // himpunan ini tak kosong, submit ditahan supaya simpan tidak memakai
  // nilai lama selagi kolom menampilkan galat.
  const [kolomTakSah, setKolomTakSah] = useState<ReadonlySet<string>>(new Set());
  const catatValiditas = (nama: string) => (sah: boolean) => {
    setKolomTakSah((prev) => {
      if (sah === !prev.has(nama)) return prev;
      const next = new Set(prev);
      if (sah) next.delete(nama);
      else next.add(nama);
      return next;
    });
  };

  const calculateExpiresAt = (preset: ExpirationPreset, days: number): string | undefined => {
    if (preset === 'never') return undefined;
    const now = new Date();
    let addDays = 30;
    if (preset === '30d') addDays = 30;
    else if (preset === '60d') addDays = 60;
    else if (preset === '90d') addDays = 90;
    else if (preset === '1y') addDays = 365;
    else if (preset === 'custom') addDays = Math.max(1, days);

    now.setDate(now.getDate() + addDays);
    return now.toISOString();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setGalatNama(true);
      toast.error(t('kunciApi.namaKunciWajib'), t('kunciApi.dataKunciTidakLengkap'));
      return;
    }
    setGalatNama(false);
    // Anggaran divalidasi di sini juga (V-FF-07) agar format koma desimal
    // "10,5" tidak lolos menjadi NaN di halaman: halaman tetap memagarinya
    // sekali lagi sebelum kunci dibuat.
    const anggaranTeks = monthlyBudgetUsd.trim();
    if (anggaranTeks !== '') {
      const hasil = parseJumlahUsd(anggaranTeks);
      if (!hasil.ok) {
        setGalatAnggaran(hasil.kunci);
        toast.error(t(hasil.kunci), t('kunciApi.anggaranTidakValid'));
        return;
      }
    }
    setGalatAnggaran(null);
    // B-1805: tahan submit selama ada kolom angka tak sah — kolom
    // itu menampilkan galat tetapi nilainya tidak pernah sampai ke
    // state, jadi menyimpan sekarang akan menulis nilai lama yang
    // tidak lagi operator lihat.
    if (kolomTakSah.size > 0) {
      toast.error(
        t('kunciApi.kolomAngkaTidakSah'),
        t('kunciApi.dataKunciTidakLengkap')
      );
      return;
    }
    const expiresAt = calculateExpiresAt(expirationPreset, customDays);
    try {
      await onSubmit({
        name: name.trim(),
        rpm_limit: rpm,
        tpm_limit: tpm,
        monthlyBudgetUsd: anggaranTeks,
        expiresAt,
      });
    } catch {
      // B-1242: submit GAGAL — draf WAJIB bertahan (induk tidak
      // menutup drawer pada kegagalan) dan rejection tidak dibiarkan
      // menjadi unhandled rejection. Pelaporan galat adalah urusan
      // induk (toast pada handleCreateSubmit di pages/Client);
      // reset TIDAK berjalan di jalur ini.
      return;
    }
    // Submit resolve BUKAN sinyal sukses yang cukup di sini: induk
    // menelan galat pembuatan di catch-nya sendiri dan tetap
    // resolve tanpa menutup drawer. Reset jalur sukses digantungkan
    // pada keputusan tutup induk — lihat efek B-1242 di bawah.
  };

  // Satu-satunya definisi reset field (B-1242): dipakai jalur tutup
  // berpenjaga (handleResetAndClose) DAN jalur simpan sukses (efek
  // tutup di bawah), agar keduanya tidak pernah berbeda isi.
  const resetSemuaField = () => {
    setName('');
    setRpm(120);
    setTpm(100000);
    setGalatNama(false);
    setGalatAnggaran(null);
    setMonthlyBudgetUsd('');
    setExpirationPreset('never');
    setCustomDays(30);
    setKolomTakSah(new Set());
  };

  const handleResetAndClose = () => {
    resetSemuaField();
    onClose();
  };

  // B-1242 (Putaran Bersih UI/UX #28): jalur simpan sukses ditutup
  // LANGSUNG oleh induk (setIsCreateOpen(false) pada
  // pages/Client handleCreateSubmit) tanpa melewati
  // handleResetAndClose, jadi dulu field basi tampil lagi saat
  // drawer dibuka berikutnya. Sinyal sukses yang terbukti dari kode
  // induk adalah TUTUPNYA drawer: induk hanya menutup sesudah kunci
  // berhasil dibuat (jalur gagalnya berhenti di catch dan drawer
  // tetap terbuka). Karena itu reset digantungkan pada transisi
  // isOpen menjadi false, BUKAN pada resolve onSubmit — resolve
  // juga terjadi pada kegagalan yang ditelan induk, dan mereset di
  // sana akan membuang draf yang justru harus dipertahankan.
  // Reset pada tutup berpenjaga ganda tidak berbahaya: nilainya
  // idempoten (keadaan awal yang sama).
  useEffect(() => {
    if (!isOpen) resetSemuaField();
    // resetSemuaField hanya memanggil setter state yang stabil;
    // efek ini memang hanya digerakkan oleh perubahan isOpen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // B-1235 (Putaran Bersih UI/UX #27): penjaga tutup keluarga
  // B-1053 — sebelum putaran ini handleResetAndClose mereset SEMUA
  // field pada setiap tutup (Batal/Esc/klik luar/X), jadi draf
  // musnah tanpa konfirmasi. Kotor = form berbeda dari keadaan
  // awal kosongnya: nama terisi, RPM/TPM menyimpang dari bawaan
  // 120/100000, anggaran terisi, preset kedaluwarsa bukan
  // 'never', atau hari kustom menyimpang dari 30. Reset jalur tutup
  // kini hanya berjalan sesudah bersih/terkonfirmasi lewat
  // mintaTutup; jalur simpan sukses ditutup langsung oleh induk
  // (setIsCreateOpen) tanpa melewati penjaga ini — resetnya
  // berjalan lewat efek B-1242 di atas, bukan lewat penjaga.
  const formKotor =
    name !== '' ||
    rpm !== 120 ||
    tpm !== 100000 ||
    monthlyBudgetUsd !== '' ||
    expirationPreset !== 'never' ||
    customDays !== 30 ||
    // B-1805: kolom angka tak sah tidak mengubah state form
    // (onChange tidak dipanggil), jadi tanpa ini menutup drawer
    // membuang suntingan tanpa konfirmasi.
    kolomTakSah.size > 0;
  const mintaTutup = usePenjagaPerubahan(confirmModal, formKotor);
  useDaftarkanPemeriksaKotor(isOpen, formKotor);
  const handleClose = () => {
    void mintaTutup(handleResetAndClose);
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={handleClose}
      title={
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-accent/15 text-accent-text flex items-center justify-center">
            <KeyRound className="w-4 h-4" aria-hidden="true" />
          </div>
          <span>{t('kunciApi.judulBuat')}</span>
        </div>
      }
      subtitle={t('kunciApi.subjudulBuat')}
      lebar="lebar"
      footer={
        <div className="flex items-center justify-end gap-2.5 w-full">
          <Button
            variant="ghost"
            onClick={handleClose}
            className="min-h-[44px] px-4"
          >
            {t('kunciApi.batal')}
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="create-api-key-form"
            isLoading={isSubmitting}
            className="min-h-[44px] px-5 font-semibold"
          >
            {t('kunciApi.hasilkanKunci')}
          </Button>
        </div>
      }
    >
      <form
        id="create-api-key-form"
        noValidate
        onSubmit={handleSubmit}
        className="space-y-5 text-xs text-text-primary"
      >
        {/* Nama Kunci */}
        <div className="space-y-1.5">
          <label htmlFor="api-key-name-drawer" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted">
            {t('kunciApi.namaKunciKlien')}
          </label>
          <input
            id="api-key-name-drawer"
            name="name"
            type="text"
            required
            autoFocus
            placeholder={t('kunciApi.placeholderNamaKunci')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={galatNama ? true : undefined}
            aria-describedby={galatNama ? 'api-key-name-galat' : undefined}
            className="w-full px-3.5 py-2.5 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent font-sans"
          />
          {galatNama && (
            <GalatField id="api-key-name-galat" className="text-[11px] text-red-400">
              {t('kunciApi.namaKunciWajib')}
            </GalatField>
          )}
          <p className="text-[11px] text-text-muted">
            {t('kunciApi.petunjukNamaKunci')}
          </p>
        </div>

        {/* Masa Berlaku (Expiration) — judul grup, BUKAN <label>:
            elemen ini menamai grup preset, bukan satu kontrol, jadi
            memakai <span> berkelas identik (B-831, preseden MR-4
            CreateRuleDrawer); <label> tanpa htmlFor menyesatkan
            semantik label formulir. */}
        <div className="space-y-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-text-muted flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 shrink-0 text-accent-text" aria-hidden="true" />
            {t('kunciApi.masaBerlaku')}
          </span>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {[
              { id: 'never', label: t('kunciApi.selamanya') },
              { id: '30d', label: t('kunciApi.hari30') },
              { id: '60d', label: t('kunciApi.hari60') },
              { id: '90d', label: t('kunciApi.hari90') },
              { id: '1y', label: t('kunciApi.tahun1') },
              { id: 'custom', label: t('kunciApi.kustom') },
            ].map((preset) => (
              <button
                key={preset.id}
                type="button"
                aria-pressed={expirationPreset === preset.id}
                onClick={() => setExpirationPreset(preset.id as ExpirationPreset)}
                className={`py-2 px-1 min-h-[44px] sm:min-h-[38px] text-[11px] font-medium rounded-nav transition-all cursor-pointer border text-center ${
                  expirationPreset === preset.id
                    ? 'bg-accent/15 border-accent text-accent-text font-semibold shadow-sm'
                    : 'bg-bg-surface-2 border-border text-text-secondary hover:text-white hover:bg-bg-surface-3'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {expirationPreset === 'custom' && (
            <div className="pt-2 flex items-start gap-2">
              {/* InputBilangan menegakkan rentang 1–730 (V-FF-17): atribut
                  max saja dulu tidak mencegah nilai seperti 99999 tersimpan
                  sebagai tanggal kedaluwarsa tahun 2300. */}
              <div className="w-28">
                <InputBilangan
                  ariaLabel={t('kunciApi.hariKedaluwarsaKustomAria')}
                  value={customDays}
                  onChange={setCustomDays}
                  min={1}
                  max={730}
                  onValidityChange={catatValiditas('hariKedaluwarsa')}
                  className="w-full px-3 py-1.5 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono"
                />
              </div>
              <span className="text-xs text-text-secondary pt-2">{t('kunciApi.hariDariSekarang')}</span>
            </div>
          )}
        </div>

        {/* Batas Trafik & Laju (RPM & TPM) */}
        <div className="p-3 sm:p-5 rounded-xl bg-bg-surface-2/40 border border-border space-y-3">
          <div className="flex items-center gap-2 text-text-primary font-semibold text-xs">
            <Activity className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
            {t('kunciApi.batasLajuKunci')}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="key-rpm" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1">
                {t('kunciApi.batasPermintaanRpm')}
              </label>
              {/* B-1846: RPM lewat InputBilangan (pola B-1843) —
                  type="text" + inputMode="numeric" + validasi JS;
                  galat tampil per-field seketika, submit ditahan
                  saluran FE-21 selama kolom tak sah. */}
              <InputBilangan
                id="key-rpm"
                value={rpm}
                onChange={setRpm}
                min={0}
                onValidityChange={catatValiditas('rpm')}
                className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface border border-border rounded-nav text-text-primary font-mono"
              />
              <span className="text-[11px] text-text-muted block mt-0.5">{t('kunciApi.tanpaBatas')}</span>
            </div>

            <div>
              <label htmlFor="key-tpm" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1">
                {t('kunciApi.batasTokenTpm')}
              </label>
              {/* B-1846: TPM lewat InputBilangan (pola B-1843) —
                  lihat catatan RPM di atas. */}
              <InputBilangan
                id="key-tpm"
                value={tpm}
                onChange={setTpm}
                min={0}
                onValidityChange={catatValiditas('tpm')}
                className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface border border-border rounded-nav text-text-primary font-mono"
              />
              <span className="text-[11px] text-text-muted block mt-0.5">{t('kunciApi.tanpaBatas')}</span>
            </div>
          </div>
        </div>

        {/* Anggaran Bulanan USD */}
        <div className="space-y-1.5">
          <label htmlFor="monthly-budget-usd" className="text-[11px] font-medium uppercase tracking-wider text-text-muted flex items-center gap-1.5">
            <DollarSign className="w-3.5 h-3.5 shrink-0 text-accent-text" aria-hidden="true" />
            {t('kunciApi.batasAnggaranBulanan')}
          </label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none text-text-muted font-mono">$</span>
            <input
              id="monthly-budget-usd"
              name="monthlyBudgetUsd"
              type="text"
              inputMode="decimal"
              placeholder={t('kunciApi.placeholderAnggaran')}
              value={monthlyBudgetUsd}
              onChange={(e) => setMonthlyBudgetUsd(e.target.value)}
              aria-invalid={galatAnggaran ? true : undefined}
              aria-describedby={galatAnggaran ? 'key-anggaran-galat' : undefined}
              className="w-full pl-7 pr-3 py-2.5 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono placeholder:text-text-muted focus:outline-none focus:border-accent"
            />
          </div>
          {galatAnggaran && (
            <GalatField id="key-anggaran-galat" className="text-[11px] text-red-400">
              {t(galatAnggaran)}
            </GalatField>
          )}
          <p className="text-[11px] text-text-muted">
            {t('kunciApi.petunjukAnggaran')}
          </p>
        </div>

        {/* Informasi Keamanan & Best Practice */}
        <div className="p-3 sm:p-5 rounded-xl bg-accent/5 border border-accent/20 text-xs text-text-secondary space-y-2">
          <div className="flex items-center gap-1.5 text-accent-text font-semibold">
            <Shield className="w-3.5 h-3.5" aria-hidden="true" />
            {t('kunciApi.standarKeamanan')}
          </div>
          <p className="text-[11px] leading-relaxed">
            {t('kunciApi.keamananAwal')} <code className="text-text-primary font-mono">sk_test_...</code> {t('kunciApi.keamananAkhir')}
          </p>
        </div>
      </form>
    </Drawer>
  );
};
