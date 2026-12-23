import React, { useEffect, useState } from 'react';
import { Drawer } from '../common/Drawer';
import { Button } from '../common/Button';
import { Select } from '../common/Select';
import { GalatField } from '../common/GalatField';
import { InputBilangan } from '../common/InputBilangan';
import { BannerSumberGagal } from '../routing/BannerSumberGagal';
import { DollarSign, ShieldAlert } from 'lucide-react';
import type { BudgetFormData, CreateBudgetDrawerProps } from './types';
import { useToast } from '../../context/ToastContext';
import { usePenjagaPerubahan } from '../../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../../lib/useDaftarkanPemeriksaKotor';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

const INITIAL_FORM_STATE: BudgetFormData = {
  name: '',
  scope: 'global',
  scope_id: '',
  period: 'monthly',
  max_spend_usd: '100.00',
  alert_threshold: 80,
  action: 'block',
};

export const CreateBudgetDrawer: React.FC<CreateBudgetDrawerProps> = ({
  isOpen,
  onClose,
  onSubmit,
  apiKeys,
  models,
  initialValues,
  apiKeysGagal = false,
  modelsGagal = false,
}) => {
  const { toast, confirmModal } = useToast();
  const { t } = useBahasa();
  const [formData, setFormData] = useState<BudgetFormData>(INITIAL_FORM_STATE);
  // B-1053 (Putaran #19 K-12): potret awal form saat drawer dibuka
  // (INITIAL + initialValues induk) — pembanding keadaan kotor
  // untuk penjaga tutup di bawah.
  const [potretAwal, setPotretAwal] = useState<BudgetFormData>(INITIAL_FORM_STATE);
  // B-948: galat validasi induk (deskriptor onSubmit) ditampilkan
  // inline terasosiasi ke field pemiliknya — batas/ambang/target —
  // lewat GalatField untuk input teks dan prop error Select (B-926).
  // B-1042 (Putaran #19): nama anggaran — field wajib pertama form —
  // kini divalidasi di klien dan galatnya tampil inline terasosiasi
  // (pola GalatField B-812, sejajar galat batas/ambang/target B-948).
  // Galat validasi disimpan sebagai kunci kamus dan diterjemahkan
  // saat render agar ikut saklar bahasa (Blacksmith ronde 2 PR #170
  // temuan 2).
  const [galatNama, setGalatNama] = useState<KunciBahasa | null>(null);
  const [galatBatas, setGalatBatas] = useState<KunciBahasa | null>(null);
  const [galatAmbang, setGalatAmbang] = useState<KunciBahasa | null>(null);
  const [galatTarget, setGalatTarget] = useState<KunciBahasa | null>(null);
  // FE-25 + FE-21: kolom angka tak sah yang sedang tampil — ambang
  // kini lewat InputBilangan yang memegang teks mentah lokal (kolom
  // boleh dikosongkan saat mengetik; dulu parseInt NaN langsung
  // diganti 80 sehingga "50" yang dikosongkan berubah "8050") dan
  // melaporkan validitasnya lewat onValidityChange. Selama himpunan
  // ini tak kosong, submit ditahan — nilai tak sah tidak pernah
  // sampai ke state, jadi menyimpan akan menulis nilai lama.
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
  // Ronde 1 Neon PR #71 (1): pencacah revisi preset — InputBilangan
  // hanya menyinkronkan ulang teks lokal bila prop value BERUBAH;
  // preset $10/bln & $5/hari (ambang 80) sama dengan nilai sah
  // terakhir, jadi teks kosong/tak sah bertahan walau preset sah
  // dipilih. key={presetRev} memaksa remount ke nilai preset.
  const [presetRev, setPresetRev] = useState(0);
  const terapkanPreset = (preset: Partial<BudgetFormData>) => {
    setFormData((prev) => ({ ...prev, ...preset }));
    setPresetRev((r) => r + 1);
    setGalatAmbang(null);
  };

  useEffect(() => {
    if (isOpen) {
      const awal: BudgetFormData = {
        ...INITIAL_FORM_STATE,
        ...initialValues,
      };
      setFormData(awal);
      setPotretAwal(awal);
      setGalatNama(null);
      setGalatBatas(null);
      setGalatAmbang(null);
      setGalatTarget(null);
      setKolomTakSah(new Set());
      // Ronde 1 Neon PR #71 (1): remount InputBilangan saat drawer
      // dibuka — teks lokalnya tidak boleh membawa sisa sesi lama.
      setPresetRev((r) => r + 1);
    }
  }, [isOpen, initialValues]);

  // B-683 (Fase 34): banner sadar-keadaan per sumber di dalam
  // drawer — banner B-554 halaman tertutup di belakang drawer
  // yang terbuka. Cabang basi bila daftar lama masih ada;
  // cabang kosong bila daftar memang belum pernah termuat.
  const sumberBasi: string[] = [];
  const sumberKosong: string[] = [];
  if (apiKeysGagal) (apiKeys.length > 0 ? sumberBasi : sumberKosong).push(t('anggaran.sumberKunciApi'));
  if (modelsGagal) (models.length > 0 ? sumberBasi : sumberKosong).push(t('anggaran.sumberModel'));

  // Gerbang PER CAKUPAN: hanya cakupan yang targetnya berasal
  // dari sumber yang gagal yang terkunci; global tidak
  // bergantung pada sumber sekunder mana pun.
  const simpanTerkunci =
    (formData.scope === 'api_key' && apiKeysGagal) ||
    (formData.scope === 'model' && modelsGagal);

  // B-813: status kirim lokal — onSubmit induk async dan selama ini
  // ditembak tanpa penanda (void), jadi klik ganda mengirim dua kali.
  const [mengirim, setMengirim] = useState(false);
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (simpanTerkunci || mengirim) return;
    // B-1042: nama kosong/putih ditolak di drawer sebelum onSubmit
    // induk dipanggil — submit tidak sah tidak memanggil API sama
    // sekali (pola B-1019/B-1020). Induk memeriksa hal yang sama
    // sebagai lapis kedua dan mengembalikan deskriptor 'nama'.
    setGalatNama(null);
    setGalatBatas(null);
    setGalatAmbang(null);
    setGalatTarget(null);
    if (!formData.name.trim()) {
      setGalatNama('anggaran.namaWajib');
      return;
    }
    // FE-25: tahan submit selama kolom angka tak sah (pola FE-21).
    if (kolomTakSah.size > 0) {
      toast.error(
        t('anggaran.kolomAngkaTakSah'),
        t('anggaran.dataTidakLengkap')
      );
      return;
    }
    setMengirim(true);
    try {
      const galat = await onSubmit(formData);
      if (galat) {
        if (galat.field === 'nama') setGalatNama(galat.kunci);
        else if (galat.field === 'batas') setGalatBatas(galat.kunci);
        else if (galat.field === 'ambang') setGalatAmbang(galat.kunci);
        else setGalatTarget(galat.kunci);
      }
    } finally {
      setMengirim(false);
    }
  };

  // B-1053: menutup saat form berbeda dari potret awalnya wajib
  // konfirmasi buang lewat penjaga bersama.
  const formKotor = JSON.stringify(formData) !== JSON.stringify(potretAwal) || kolomTakSah.size > 0;
  const mintaTutup = usePenjagaPerubahan(confirmModal, formKotor);
  // B-1234 (Putaran #27): daftarkan kekotoran ke penjaga navigasi
  // global selama drawer terbuka — penahan hashchange/navigate
  // App ikut menahan draf ini, bukan hanya penjaga tutup lokal.
  useDaftarkanPemeriksaKotor(isOpen, formKotor);
  const handleClose = () => {
    // Selama kirim berjalan drawer tidak boleh ditutup: sukses yang
    // terlambat akan menutup drawer yang sudah dibuka ulang.
    if (mengirim) return;
    void mintaTutup(onClose);
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={handleClose}
      title={t('anggaran.drawerJudul')}
      footer={
        <>
          <Button variant="ghost" onClick={handleClose} disabled={mengirim} className="min-h-[44px] sm:pointer-fine:min-h-[38px]">
            {t('umum.batal')}
          </Button>
          <Button variant="primary" type="submit" form="create-budget-form" disabled={simpanTerkunci || mengirim} isLoading={mengirim} className="min-h-[44px] sm:pointer-fine:min-h-[38px]">
            {t('anggaran.simpanAnggaran')}
          </Button>
        </>
      }
    >
      <form id="create-budget-form" noValidate onSubmit={handleSubmit} className="space-y-4 text-xs">
        <BannerSumberGagal
          sumberBasi={sumberBasi.length > 0 ? sumberBasi.join(', ') : null}
          sumberKosong={sumberKosong.length > 0 ? sumberKosong.join(', ') : null}
        />
        {/* Quick Presets Khusus Developer / Tim */}
        <div className="space-y-2">
          <span className="text-label font-medium uppercase tracking-wider text-text-muted block">
            <span>{t('anggaran.presetJudul')}</span>
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                terapkanPreset({
                  name: t('anggaran.preset10Nama'),
                  max_spend_usd: '10.00',
                  alert_threshold: 80,
                  period: 'monthly',
                })
              }
              className="min-h-[44px] px-2 py-2 rounded-lg bg-bg-surface-2 border border-border hover:border-border-hover hover:bg-bg-surface-3 text-center transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <span className="block text-xs font-bold text-text-primary">{t('anggaran.preset10Label')}</span>
              <span className="block text-label text-text-muted mt-0.5">{t('anggaran.devHemat')}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                terapkanPreset({
                  name: t('anggaran.preset50Nama'),
                  max_spend_usd: '50.00',
                  alert_threshold: 85,
                  period: 'monthly',
                })
              }
              className="min-h-[44px] px-2 py-2 rounded-lg bg-bg-surface-2 border border-border hover:border-border-hover hover:bg-bg-surface-3 text-center transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <span className="block text-xs font-bold text-text-primary">{t('anggaran.preset50Label')}</span>
              <span className="block text-label text-text-muted mt-0.5">{t('anggaran.timStandar')}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                terapkanPreset({
                  name: t('anggaran.preset100Nama'),
                  max_spend_usd: '100.00',
                  alert_threshold: 90,
                  period: 'monthly',
                })
              }
              className="min-h-[44px] px-2 py-2 rounded-lg bg-bg-surface-2 border border-border hover:border-border-hover hover:bg-bg-surface-3 text-center transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <span className="block text-xs font-bold text-text-primary">{t('anggaran.preset100Label')}</span>
              <span className="block text-label text-text-muted mt-0.5">{t('anggaran.powerDev')}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                terapkanPreset({
                  name: t('anggaran.presetHarianNama'),
                  max_spend_usd: '5.00',
                  alert_threshold: 80,
                  period: 'daily',
                })
              }
              className="min-h-[44px] px-2 py-2 rounded-lg bg-bg-surface-2 border border-border hover:border-border-hover hover:bg-bg-surface-3 text-center transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <span className="block text-xs font-bold text-text-primary">{t('anggaran.presetHarianLabel')}</span>
              <span className="block text-label text-text-muted mt-0.5">{t('anggaran.ujiHarian')}</span>
            </button>
          </div>
        </div>

        {/* Input Nama Anggaran */}
        <div>
          <label htmlFor="budget-nama" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">
            {t('anggaran.namaAnggaranLabel')}
          </label>
          <input
            id="budget-nama"
            type="text"
            required
            placeholder={t('anggaran.namaAnggaranPlaceholder')}
            value={formData.name}
            onChange={(e) => {
              setFormData({ ...formData, name: e.target.value });
              if (galatNama) setGalatNama(null);
            }}
            aria-invalid={galatNama ? true : undefined}
            aria-describedby={galatNama ? 'budget-nama-galat' : undefined}
            className="w-full min-h-[44px] sm:pointer-fine:min-h-[38px] px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent transition-colors"
          />
          {galatNama && (
            <GalatField id="budget-nama-galat" className="text-label text-status-error mt-1">
              {t(galatNama)}
            </GalatField>
          )}
        </div>

        {/* Cakupan & Periode */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            label={t('anggaran.cakupanLabel')}
            value={formData.scope}
            onChange={(val) => setFormData({ ...formData, scope: val, scope_id: '' })}
            options={[
              { value: 'global', label: t('anggaran.gatewayGlobal'), description: t('anggaran.cakupanGlobalDeskripsi') },
              { value: 'api_key', label: t('anggaran.perKunciApi'), description: t('anggaran.cakupanKunciDeskripsi') },
              { value: 'model', label: t('anggaran.perModel'), description: t('anggaran.cakupanModelDeskripsi') },
            ]}
          />
          <Select
            label={t('anggaran.periodeSetelUlangLabel')}
            value={formData.period}
            onChange={(val) => setFormData({ ...formData, period: val })}
            options={[
              { value: 'daily', label: t('anggaran.periodeHarian'), description: t('anggaran.periodeHarianDeskripsi') },
              { value: 'weekly', label: t('anggaran.periodeMingguan'), description: t('anggaran.periodeMingguanDeskripsi') },
              { value: 'monthly', label: t('anggaran.periodeBulanan'), description: t('anggaran.periodeBulananDeskripsi') },
            ]}
          />
        </div>

        {/* Pilihan Target Scope jika API Key */}
        {formData.scope === 'api_key' && (
          <div>
            {apiKeys.length > 0 ? (
              <Select
                id="budget-target-kunci-pilih"
                label={t('anggaran.targetKunciLabel')}
                required
                error={galatTarget ? t(galatTarget) : undefined}
                value={formData.scope_id}
                onChange={(val) => setFormData({ ...formData, scope_id: val })}
                options={[
                  { value: '', label: t('anggaran.pilihKunciApi') },
                  ...apiKeys.map((k) => ({
                    value: k.id,
                    label: `${k.name} (${k.masked_key || k.id.slice(0, 8)})`,
                  })),
                ]}
              />
            ) : (
              <>
              <label htmlFor="budget-target-kunci" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">
                {t('anggaran.targetKunciWajibLabel')}
              </label>
              <input
                id="budget-target-kunci"
                type="text"
                required
                placeholder={t('anggaran.uuidKunciPlaceholder')}
                value={formData.scope_id}
                onChange={(e) => setFormData({ ...formData, scope_id: e.target.value })}
                aria-invalid={galatTarget ? true : undefined}
                aria-describedby={galatTarget ? 'budget-target-galat' : undefined}
                className="w-full min-h-[44px] sm:pointer-fine:min-h-[38px] px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
              />
              {galatTarget && (
                <GalatField id="budget-target-galat" className="text-label text-status-error mt-1">
                  {t(galatTarget)}
                </GalatField>
              )}
              </>
            )}
          </div>
        )}

        {/* Pilihan Target Scope jika Model */}
        {formData.scope === 'model' && (
          <div>
            {models.length > 0 ? (
              <Select
                id="budget-target-model-pilih"
                label={t('anggaran.targetModelLabel')}
                required
                error={galatTarget ? t(galatTarget) : undefined}
                value={formData.scope_id}
                onChange={(val) => setFormData({ ...formData, scope_id: val })}
                options={[
                  { value: '', label: t('anggaran.pilihModel') },
                  ...models.map((m) => ({
                    // Nilainya UUID model (m.id), BUKAN nama (m.model_id): jalur
                    // request mencocokkan anggaran cakupan model terhadap UUID,
                    // jadi menyimpan nama membuat anggaran lahir mati (audit3 V-AB-02).
                    value: m.id,
                    label: `${m.display_name || m.model_id} (${m.model_id})`,
                  })),
                ]}
              />
            ) : (
              <>
              <label htmlFor="budget-target-model" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">
                {t('anggaran.targetModelWajibLabel')}
              </label>
              <input
                id="budget-target-model"
                type="text"
                required
                placeholder={t('anggaran.slugModelPlaceholder')}
                value={formData.scope_id}
                onChange={(e) => setFormData({ ...formData, scope_id: e.target.value })}
                aria-invalid={galatTarget ? true : undefined}
                aria-describedby={galatTarget ? 'budget-target-galat' : undefined}
                className="w-full min-h-[44px] sm:pointer-fine:min-h-[38px] px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
              />
              {galatTarget && (
                <GalatField id="budget-target-galat" className="text-label text-status-error mt-1">
                  {t(galatTarget)}
                </GalatField>
              )}
              </>
            )}
          </div>
        )}

        {/* Batas Maksimal & Ambang Peringatan */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="budget-batas-usd" className="text-label font-medium uppercase tracking-wider text-text-muted mb-1.5 flex items-center gap-1">
              <DollarSign className="w-3.5 h-3.5 shrink-0 text-text-muted" aria-hidden="true" />
              <span>{t('anggaran.batasMaksimalLabel')}</span>
            </label>
            {/* B-1846: batas USD memakai type="text" +
                inputMode="decimal" (pola B-1843/PR #75) — InputBilangan
                tidak cocok karena nilai ini desimal, bukan bilangan
                bulat. Dulu type="number": peramban membersihkan
                ketikan "e"/"1e3" menjadi '' dan spinner mengubah nilai
                tanpa mengetik; validasi desimal tetap di induk
                (deskriptor 'batas' lewat onSubmit, pola B-948). */}
            <input
              id="budget-batas-usd"
              type="text"
              inputMode="decimal"
              required
              value={formData.max_spend_usd}
              onChange={(e) => setFormData({ ...formData, max_spend_usd: e.target.value })}
              aria-invalid={galatBatas ? true : undefined}
              aria-describedby={galatBatas ? 'budget-batas-galat' : undefined}
              className="w-full min-h-[44px] sm:pointer-fine:min-h-[38px] px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
            />
            {galatBatas && (
              <GalatField id="budget-batas-galat" className="text-label text-status-error mt-1">
                {t(galatBatas)}
              </GalatField>
            )}
          </div>
          <div>
            <label htmlFor="budget-ambang" className="text-label font-medium uppercase tracking-wider text-text-muted mb-1.5 flex items-center gap-1">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-text-muted" aria-hidden="true" />
              <span>{t('anggaran.ambangPeringatanLabel')}</span>
            </label>
            {/* FE-25: InputBilangan memegang teks mentah — kolom boleh
                dikosongkan saat mengetik dan nilai hanya diteruskan
                bila bilangan sah 1..100 (dulu parseInt NaN → 80). */}
            <InputBilangan
              key={presetRev}
              id="budget-ambang"
              min={1}
              max={100}
              value={formData.alert_threshold}
              onChange={(n) => {
                setFormData({ ...formData, alert_threshold: n });
                // Ronde 1 Neon PR #71 (2): galat induk yang usang
                // dibersihkan saat operator menyunting — kalau tidak,
                // GalatField induk (id budget-ambang-galat) tampil
                // bersamaan dengan galat per-field InputBilangan
                // yang memakai id yang sama.
                if (galatAmbang) setGalatAmbang(null);
              }}
              onValidityChange={(sah) => {
                catatValiditas('ambang')(sah);
                if (!sah) setGalatAmbang(null);
              }}
              ariaInvalidTambahan={galatAmbang ? true : undefined}
              ariaDescribedByTambahan={galatAmbang ? 'budget-ambang-galat' : undefined}
              className="w-full min-h-[44px] sm:pointer-fine:min-h-[38px] px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
            />
            {galatAmbang && (
              <GalatField id="budget-ambang-galat" className="text-label text-status-error mt-1">
                {t(galatAmbang)}
              </GalatField>
            )}
          </div>
        </div>

        {/* Tindakan Pelanggaran */}
        <div>
          <Select
            label={t('anggaran.tindakanPelanggaranLabel')}
            value={formData.action}
            onChange={(val) => setFormData({ ...formData, action: val })}
            options={[
              { value: 'block', label: t('anggaran.blokirPermintaanLabel'), description: t('anggaran.blokirDeskripsi') },
              { value: 'warn', label: t('anggaran.peringatanSajaLabel'), description: t('anggaran.peringatanDeskripsi') },
            ]}
          />
        </div>
      </form>
    </Drawer>
  );
};
