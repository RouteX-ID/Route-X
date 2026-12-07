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
  const { toast, confirmModal } = useToast();
  const [name, setName] = useState('');
  // RPM/TPM dipegang sebagai TEKS mentah (audit3 V-FF-06): Number(teks)
  // versi lama mengubah "1.5" menjadi float yang ditolak server dengan
  // pesan buram, dan teks/kosong menjadi NaN/0 senyap. Kini keduanya
  // divalidasi sebagai bilangan bulat >= 0 saat submit dengan pesan jelas.
  const [rpmTeks, setRpmTeks] = useState('120');
  const [tpmTeks, setTpmTeks] = useState('100000');
  const [galatBatas, setGalatBatas] = useState<string | null>(null);
  // B-944: nama + anggaran kini berkabel GalatField yang sama seperti
  // pasangan RPM/TPM — sebelumnya keduanya hanya toast, asimetris
  // dalam satu formulir. Toast dipertahankan (pola B-926).
  const [galatNama, setGalatNama] = useState<string | null>(null);
  const [galatAnggaran, setGalatAnggaran] = useState<string | null>(null);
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
      setGalatNama('Nama kunci wajib diisi.');
      toast.error('Nama kunci wajib diisi.', 'Data Kunci API Tidak Lengkap');
      return;
    }
    setGalatNama(null);
    // Validasi batas laju (V-FF-06): hanya bilangan bulat >= 0. Pecahan
    // seperti 1.5 dulu terkirim sebagai float dan ditolak server; kini
    // berhenti di sini dengan penjelasan.
    const rpmBersih = rpmTeks.trim();
    const tpmBersih = tpmTeks.trim();
    if (!/^\d+$/.test(rpmBersih) || !/^\d+$/.test(tpmBersih)) {
      const pesan =
        'Batas RPM dan TPM harus bilangan bulat 0 atau lebih (0 = tanpa batas) — pecahan, teks, dan kolom kosong tidak diterima.';
      setGalatBatas(pesan);
      toast.error(pesan, 'Batas Laju Tidak Valid');
      return;
    }
    setGalatBatas(null);
    // Anggaran divalidasi di sini juga (V-FF-07) agar format koma desimal
    // "10,5" tidak lolos menjadi NaN di halaman: halaman tetap memagarinya
    // sekali lagi sebelum kunci dibuat.
    const anggaranTeks = monthlyBudgetUsd.trim();
    if (anggaranTeks !== '') {
      const hasil = parseJumlahUsd(anggaranTeks);
      if (!hasil.ok) {
        setGalatAnggaran(hasil.pesan);
        toast.error(hasil.pesan, 'Anggaran Tidak Valid');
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
        'Masih ada kolom angka yang tidak sah — perbaiki isian yang ditandai galat sebelum menyimpan.',
        'Data Kunci API Tidak Lengkap'
      );
      return;
    }
    const expiresAt = calculateExpiresAt(expirationPreset, customDays);
    try {
      await onSubmit({
        name: name.trim(),
        rpm_limit: Number(rpmBersih),
        tpm_limit: Number(tpmBersih),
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
    setRpmTeks('120');
    setTpmTeks('100000');
    setGalatBatas(null);
    setGalatNama(null);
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
  // '120'/'100000', anggaran terisi, preset kedaluwarsa bukan
  // 'never', atau hari kustom menyimpang dari 30. Reset jalur tutup
  // kini hanya berjalan sesudah bersih/terkonfirmasi lewat
  // mintaTutup; jalur simpan sukses ditutup langsung oleh induk
  // (setIsCreateOpen) tanpa melewati penjaga ini — resetnya
  // berjalan lewat efek B-1242 di atas, bukan lewat penjaga.
  const formKotor =
    name !== '' ||
    rpmTeks !== '120' ||
    tpmTeks !== '100000' ||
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
          <span>Buat Kunci API Klien Baru</span>
        </div>
      }
      subtitle="Terbitkan token autentikasi (sk_test_...) untuk editor kode, agen AI, atau layanan backend."
      lebar="lebar"
      footer={
        <div className="flex items-center justify-end gap-2.5 w-full">
          <Button
            variant="ghost"
            onClick={handleClose}
            className="min-h-[44px] px-4"
          >
            Batal
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="create-api-key-form"
            isLoading={isSubmitting}
            className="min-h-[44px] px-5 font-semibold"
          >
            Hasilkan Kunci API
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
            Nama Kunci Klien *
          </label>
          <input
            id="api-key-name-drawer"
            name="name"
            type="text"
            required
            autoFocus
            placeholder="Contoh: Cursor IDE"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={galatNama ? true : undefined}
            aria-describedby={galatNama ? 'api-key-name-galat' : undefined}
            className="w-full px-3.5 py-2.5 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent font-sans"
          />
          {galatNama && (
            <GalatField id="api-key-name-galat" className="text-[11px] text-red-400">
              {galatNama}
            </GalatField>
          )}
          <p className="text-[11px] text-text-muted">
            Gunakan nama deskriptif untuk memudahkan pelacakan metrik dan rotasi.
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
            Masa Berlaku Kunci
          </span>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
            {[
              { id: 'never', label: 'Selamanya' },
              { id: '30d', label: '30 Hari' },
              { id: '60d', label: '60 Hari' },
              { id: '90d', label: '90 Hari' },
              { id: '1y', label: '1 Tahun' },
              { id: 'custom', label: 'Kustom' },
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
                  ariaLabel="Hari kedaluwarsa kustom"
                  value={customDays}
                  onChange={setCustomDays}
                  min={1}
                  max={730}
                  onValidityChange={catatValiditas('hariKedaluwarsa')}
                  className="w-full px-3 py-1.5 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono"
                />
              </div>
              <span className="text-xs text-text-secondary pt-2">hari dari sekarang (maks 730)</span>
            </div>
          )}
        </div>

        {/* Batas Trafik & Laju (RPM & TPM) */}
        <div className="p-3 sm:p-5 rounded-xl bg-bg-surface-2/40 border border-border space-y-3">
          <div className="flex items-center gap-2 text-text-primary font-semibold text-xs">
            <Activity className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
            Batas Laju Kunci
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="key-rpm" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1">
                Batas Permintaan (RPM)
              </label>
              <input
                id="key-rpm"
                type="number"
                min="0"
                value={rpmTeks}
                onChange={(e) => setRpmTeks(e.target.value)}
                aria-invalid={galatBatas ? true : undefined}
                aria-describedby={galatBatas ? 'key-batas-galat' : undefined}
                className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface border border-border rounded-nav text-text-primary font-mono"
              />
              <span className="text-[11px] text-text-muted block mt-0.5">0 = Tanpa Batas</span>
            </div>

            <div>
              <label htmlFor="key-tpm" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1">
                Batas Token (TPM)
              </label>
              <input
                id="key-tpm"
                type="number"
                min="0"
                step="1000"
                value={tpmTeks}
                onChange={(e) => setTpmTeks(e.target.value)}
                aria-invalid={galatBatas ? true : undefined}
                aria-describedby={galatBatas ? 'key-batas-galat' : undefined}
                className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface border border-border rounded-nav text-text-primary font-mono"
              />
              <span className="text-[11px] text-text-muted block mt-0.5">0 = Tanpa Batas</span>
            </div>
          </div>
          {/* B-812: galat batas adalah galat pasangan RPM+TPM — pesan
              dirender GalatField ber-id 'key-batas-galat' dan kedua
              field merujuknya lewat aria-describedby + aria-invalid
              selama galat tampil (pola field-error bersama). */}
          {galatBatas && (
            <GalatField id="key-batas-galat" className="text-[11px] text-red-400">
              {galatBatas}
            </GalatField>
          )}
        </div>

        {/* Anggaran Bulanan USD */}
        <div className="space-y-1.5">
          <label htmlFor="monthly-budget-usd" className="text-[11px] font-medium uppercase tracking-wider text-text-muted flex items-center gap-1.5">
            <DollarSign className="w-3.5 h-3.5 shrink-0 text-accent-text" aria-hidden="true" />
            Batas Anggaran Bulanan (USD, Opsional)
          </label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none text-text-muted font-mono">$</span>
            <input
              id="monthly-budget-usd"
              name="monthlyBudgetUsd"
              type="text"
              inputMode="decimal"
              placeholder="Contoh: 50.00 atau 50,00"
              value={monthlyBudgetUsd}
              onChange={(e) => setMonthlyBudgetUsd(e.target.value)}
              aria-invalid={galatAnggaran ? true : undefined}
              aria-describedby={galatAnggaran ? 'key-anggaran-galat' : undefined}
              className="w-full pl-7 pr-3 py-2.5 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono placeholder:text-text-muted focus:outline-none focus:border-accent"
            />
          </div>
          {galatAnggaran && (
            <GalatField id="key-anggaran-galat" className="text-[11px] text-red-400">
              {galatAnggaran}
            </GalatField>
          )}
          <p className="text-[11px] text-text-muted">
            Otomatis mendaftarkan alokasi anggaran dengan batas henti otomatis dan notifikasi peringatan 80%.
          </p>
        </div>

        {/* Informasi Keamanan & Best Practice */}
        <div className="p-3 sm:p-5 rounded-xl bg-accent/5 border border-accent/20 text-xs text-text-secondary space-y-2">
          <div className="flex items-center gap-1.5 text-accent-text font-semibold">
            <Shield className="w-3.5 h-3.5" aria-hidden="true" />
            Standar Keamanan Route-X
          </div>
          <p className="text-[11px] leading-relaxed">
            Kunci API akan memakai awalan <code className="text-text-primary font-mono">sk_test_...</code> dan disimpan menggunakan hash HMAC-SHA256. Nilai mentah hanya akan diperlihatkan satu kali setelah proses pembuatan berhasil.
          </p>
        </div>
      </form>
    </Drawer>
  );
};
