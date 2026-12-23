import React, { useEffect, useState } from 'react';
import { Drawer } from '../common/Drawer';
import { Button } from '../common/Button';
import { Select } from '../common/Select';
import { GalatField } from '../common/GalatField';
import { InputBilangan } from '../common/InputBilangan';
import { BannerSumberGagal } from '../routing/BannerSumberGagal';
import { Gauge, Activity, Zap } from 'lucide-react';
import type { CreateRateLimitDrawerProps, RateLimitFormData } from './types';
import { useToast } from '../../context/ToastContext';
import { usePenjagaPerubahan } from '../../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../../lib/useDaftarkanPemeriksaKotor';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

const INITIAL_LIMIT_STATE: RateLimitFormData = {
  scope: 'api_key',
  scope_id: '',
  requests_per_minute: 60,
  tokens_per_minute: 100000,
  requests_per_second: 10,
};

export const CreateRateLimitDrawer: React.FC<CreateRateLimitDrawerProps> = ({
  isOpen,
  onClose,
  onSubmit,
  apiKeys,
  initialValues,
  apiKeysGagal = false,
}) => {
  const { toast, confirmModal } = useToast();
  const { t } = useBahasa();
  const [formData, setFormData] = useState<RateLimitFormData>(INITIAL_LIMIT_STATE);
  // B-1235 (Putaran Bersih UI/UX #27): potret awal form saat drawer
  // dibuka (INITIAL + initialValues induk) — pembanding keadaan
  // kotor untuk penjaga tutup, pola CreateBudgetDrawer (B-1053).
  const [potretAwal, setPotretAwal] = useState<RateLimitFormData>(INITIAL_LIMIT_STATE);
  // B-948: galat validasi induk (deskriptor onSubmit) ditampilkan
  // inline — pesan lintas-field batas menempel ke grup RPM/TPM/RPS
  // (pola pasangan B-812), target lewat prop error Select / GalatField.
  // Galat validasi disimpan sebagai kunci kamus dan diterjemahkan
  // saat render agar ikut saklar bahasa (Blacksmith ronde 2 PR #170
  // temuan 2).
  const [galatBatas, setGalatBatas] = useState<KunciBahasa | null>(null);
  const [galatTarget, setGalatTarget] = useState<KunciBahasa | null>(null);
  // B-1846 + FE-21: kolom angka tak sah yang sedang tampil — RPM/
  // TPM/RPS kini lewat InputBilangan yang memegang teks mentah lokal
  // (kolom boleh dikosongkan saat mengetik; dulu parseInt(...) || 0
  // mengubah ketikan tak sah menjadi 0 senyap) dan melaporkan
  // validitasnya lewat onValidityChange. Selama himpunan ini tak
  // kosong, submit ditahan — nilai tak sah tidak pernah sampai ke
  // state, jadi menyimpan akan menulis nilai lama (pola FE-25
  // CreateBudgetDrawer / B-1805 CreateAPIKeyDrawer).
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
  // Disposisi Neon ronde 1 PR #81 (temuan 1): pencacah revisi preset —
  // InputBilangan hanya menyinkronkan ulang teks lokal bila prop value
  // BERUBAH; preset "60 RPM (Standar)" sama dengan nilai sah terakhir
  // (60), jadi teks tak sah ("1.5") dan galatnya bertahan walau preset
  // sah dipilih. key={presetRev} memaksa remount ke nilai preset
  // (pola CreateBudgetDrawer terapkanPreset, ronde 1 Neon PR #71).
  const [presetRev, setPresetRev] = useState(0);
  const terapkanPreset = (preset: Partial<RateLimitFormData>) => {
    setFormData((prev) => ({ ...prev, ...preset }));
    setPresetRev((r) => r + 1);
    setGalatBatas(null);
  };

  useEffect(() => {
    if (isOpen) {
      const awal: RateLimitFormData = {
        ...INITIAL_LIMIT_STATE,
        ...initialValues,
      };
      setFormData(awal);
      setPotretAwal(awal);
      setGalatBatas(null);
      setGalatTarget(null);
      setKolomTakSah(new Set());
    }
  }, [isOpen, initialValues]);

  // B-683 (Fase 34): banner sadar-keadaan di dalam drawer +
  // gerbang Simpan PER CAKUPAN — hanya cakupan api_key yang
  // bergantung pada sumber kunci API; ip/global bebas. Cakupan
  // bawaan drawer ini justru api_key, jadi jalur target basi
  // adalah jalur bawaannya.
  const simpanTerkunci = formData.scope === 'api_key' && apiKeysGagal;

  // B-813: status kirim lokal — sama seperti CreateBudgetDrawer,
  // klik ganda selama onSubmit async berjalan tidak boleh mengirim
  // dua kali; tombol Simpan nonaktif + berputar selama menunggu.
  const [mengirim, setMengirim] = useState(false);
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (simpanTerkunci || mengirim) return;
    // B-1846 + FE-21: tahan submit selama ada kolom angka tak sah —
    // kolom itu menampilkan galat tetapi nilainya tidak pernah sampai
    // ke state, jadi menyimpan sekarang akan menulis nilai lama yang
    // tidak lagi operator lihat.
    if (kolomTakSah.size > 0) {
      toast.error(
        t('anggaran.kolomAngkaTakSah'),
        t('anggaran.dataBatasTidakLengkap')
      );
      return;
    }
    setMengirim(true);
    setGalatBatas(null);
    setGalatTarget(null);
    try {
      const galat = await onSubmit(formData);
      if (galat) {
        if (galat.field === 'batas') setGalatBatas(galat.kunci);
        else setGalatTarget(galat.kunci);
      }
    } finally {
      setMengirim(false);
    }
  };

  // B-1235: efek [isOpen] di atas menimpa form dari initialValues
  // tiap buka, jadi menutup drawer yang kotor membuang draf tanpa
  // tanya. Kotor = formData berbeda dari potret awalnya (banding
  // JSON sejajar CreateBudgetDrawer). Jalur simpan sukses ditutup
  // langsung oleh induk tanpa melewati penjaga ini.
  const formKotor = JSON.stringify(formData) !== JSON.stringify(potretAwal) || kolomTakSah.size > 0;
  const mintaTutup = usePenjagaPerubahan(confirmModal, formKotor);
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
      title={t('anggaran.drawerBatasJudul')}
      footer={
        <>
          <Button variant="ghost" type="button" onClick={handleClose} disabled={mengirim} className="min-h-[44px] sm:pointer-fine:min-h-[38px]">
            {t('umum.batal')}
          </Button>
          <Button variant="primary" type="submit" form="create-rate-limit-form" disabled={simpanTerkunci || mengirim} isLoading={mengirim} className="min-h-[44px] sm:pointer-fine:min-h-[38px]">
            {t('anggaran.simpanBatas')}
          </Button>
        </>
      }
    >
      {/* B-848: noValidate — sama seperti saudara kandungnya
          CreateBudgetDrawer. Validasi adalah milik handler induk
          (handleCreateLimit di pages/Budgets.tsx: pesan negatif,
          minimal-satu-batas, target-scope); tanpa atribut ini
          validasi native (required pada input target, min="0" pada
          field batas) menghentikan klik/Enter sebelum handler
          berjalan dan pesan rancangan induk tidak pernah tampil.
          Atribut required/min dipertahankan sebagai petunjuk. */}
      <form id="create-rate-limit-form" noValidate onSubmit={handleSubmit} className="space-y-4 text-xs">
        <BannerSumberGagal
          sumberBasi={apiKeysGagal && apiKeys.length > 0 ? t('anggaran.sumberKunciApi') : null}
          sumberKosong={apiKeysGagal && apiKeys.length === 0 ? t('anggaran.sumberKunciApi') : null}
        />
        {/* Presets 1-Klik Rate Limit */}
        <div className="space-y-2">
          <span className="text-label font-medium uppercase tracking-wider text-text-muted block">
            <span>{t('anggaran.presetBatasJudul')}</span>
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                terapkanPreset({
                  requests_per_minute: 30,
                  tokens_per_minute: 50000,
                  requests_per_second: 5,
                })
              }
              className="min-h-[44px] px-2 py-2 rounded-lg bg-bg-surface-2 border border-border hover:border-border-hover hover:bg-bg-surface-3 text-center transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <span className="block text-xs font-bold text-text-primary">{t('anggaran.nilaiRpm', { nilai: 30 })}</span>
              <span className="block text-label text-text-muted mt-0.5">{t('anggaran.presetRingan')}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                terapkanPreset({
                  requests_per_minute: 60,
                  tokens_per_minute: 100000,
                  requests_per_second: 10,
                })
              }
              className="min-h-[44px] px-2 py-2 rounded-lg bg-bg-surface-2 border border-border hover:border-border-hover hover:bg-bg-surface-3 text-center transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <span className="block text-xs font-bold text-text-primary">{t('anggaran.nilaiRpm', { nilai: 60 })}</span>
              <span className="block text-label text-text-muted mt-0.5">{t('anggaran.presetStandar')}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                terapkanPreset({
                  requests_per_minute: 120,
                  tokens_per_minute: 250000,
                  requests_per_second: 20,
                })
              }
              className="min-h-[44px] px-2 py-2 rounded-lg bg-bg-surface-2 border border-border hover:border-border-hover hover:bg-bg-surface-3 text-center transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <span className="block text-xs font-bold text-text-primary">{t('anggaran.nilaiRpm', { nilai: 120 })}</span>
              <span className="block text-label text-text-muted mt-0.5">{t('anggaran.presetTinggi')}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                terapkanPreset({
                  requests_per_minute: 300,
                  tokens_per_minute: 500000,
                  requests_per_second: 10,
                })
              }
              className="min-h-[44px] px-2 py-2 rounded-lg bg-bg-surface-2 border border-border hover:border-border-hover hover:bg-bg-surface-3 text-center transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <span className="block text-xs font-bold text-text-primary">{t('anggaran.nilaiRps', { nilai: 10 })}</span>
              <span className="block text-label text-text-muted mt-0.5">{t('anggaran.pelindungLonjakan')}</span>
            </button>
          </div>
        </div>

        {/* Scope Dropdown */}
        <div>
          <Select
            label={t('anggaran.cakupanPembatasanLabel')}
            required
            value={formData.scope}
            onChange={(val) => setFormData({ ...formData, scope: val, scope_id: '' })}
            options={[
              { value: 'api_key', label: t('anggaran.perKunciApiDisarankan'), description: t('anggaran.cakupanKunciBatasDeskripsi') },
              { value: 'ip', label: t('anggaran.perAlamatIp'), description: t('anggaran.cakupanIpDeskripsi') },
              { value: 'global', label: t('anggaran.gatewayGlobal'), description: t('anggaran.cakupanGlobalBatasDeskripsi') },
            ]}
          />
        </div>

        {/* Target Kunci API */}
        {formData.scope === 'api_key' && (
          <div>
            {apiKeys.length > 0 ? (
              <Select
                id="rate-limit-target-kunci-pilih"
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
              <label htmlFor="rate-limit-target-kunci" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">
                {t('anggaran.targetKunciWajibLabel')}
              </label>
              <input
                id="rate-limit-target-kunci"
                type="text"
                required
                placeholder={t('anggaran.uuidKunciPlaceholder')}
                value={formData.scope_id}
                onChange={(e) => setFormData({ ...formData, scope_id: e.target.value })}
                aria-invalid={galatTarget ? true : undefined}
                aria-describedby={galatTarget ? 'rate-limit-target-galat' : undefined}
                className="w-full min-h-[44px] sm:pointer-fine:min-h-[38px] px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
              />
              {galatTarget && (
                <GalatField id="rate-limit-target-galat" className="text-label text-status-error mt-1">
                  {t(galatTarget)}
                </GalatField>
              )}
              </>
            )}
          </div>
        )}

        {/* Target IP */}
        {formData.scope === 'ip' && (
          <div>
            <label htmlFor="rate-limit-target-ip" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">
              {t('anggaran.alamatIpTargetLabel')}
            </label>
            <input
              id="rate-limit-target-ip"
              type="text"
              required
              placeholder={t('anggaran.contohIpPlaceholder')}
              value={formData.scope_id}
              onChange={(e) => setFormData({ ...formData, scope_id: e.target.value })}
              aria-invalid={galatTarget ? true : undefined}
              aria-describedby={galatTarget ? 'rate-limit-target-galat' : undefined}
              className="w-full min-h-[44px] sm:pointer-fine:min-h-[38px] px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
            />
            {galatTarget && (
              <GalatField id="rate-limit-target-galat" className="text-label text-status-error mt-1">
                {t(galatTarget)}
              </GalatField>
            )}
          </div>
        )}

        {/* Nilai Batas Laju RPM / TPM / RPS */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="rate-limit-rpm" className="text-label font-medium uppercase tracking-wider text-text-muted mb-1.5 flex items-center gap-1">
              <Gauge className="w-3.5 h-3.5 shrink-0 text-text-muted" aria-hidden="true" />
              <span>{t('anggaran.permintaanPerMenitLabel')}</span>
            </label>
            {/* B-1846: RPM lewat InputBilangan — type="text" +
                inputMode="numeric" + validasi JS (pola B-1843/PR #75).
                Dulu input type="number" + parseInt(...) || 0: ketikan
                tak sah ("e", "1.5", kosong) diam-diam menjadi 0. */}
            <InputBilangan
              id="rate-limit-rpm"
              key={presetRev}
              value={formData.requests_per_minute}
              onChange={(n) => setFormData({ ...formData, requests_per_minute: n })}
              min={0}
              onValidityChange={catatValiditas('rpm')}
              ariaInvalidTambahan={galatBatas ? true : undefined}
              ariaDescribedByTambahan={galatBatas ? 'rate-limit-batas-galat' : undefined}
              className="w-full min-h-[44px] sm:pointer-fine:min-h-[38px] px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
            />
            {/* Disposisi Neon ronde 1 PR #81 (temuan 4): 0 berarti
                dimensi itu tanpa batas — dulu kolom kosong diam-diam
                menjadi 0 (parseInt || 0); kini kolom kosong adalah
                galat, jadi petunjuk ini wajib tampil (pola
                CreateAPIKeyDrawer "0 = Tanpa Batas"). */}
            <span className="text-label text-text-muted block mt-0.5">{t('anggaran.nolTanpaBatas')}</span>
          </div>
          <div>
            <label htmlFor="rate-limit-tpm" className="text-label font-medium uppercase tracking-wider text-text-muted mb-1.5 flex items-center gap-1">
              <Activity className="w-3.5 h-3.5 shrink-0 text-text-muted" aria-hidden="true" />
              <span>{t('anggaran.tokenPerMenitLabel')}</span>
            </label>
            {/* B-1846: TPM lewat InputBilangan (pola B-1843) — lihat
                catatan RPM di atas; dulu parseInt(...) || 0. */}
            <InputBilangan
              id="rate-limit-tpm"
              key={presetRev}
              value={formData.tokens_per_minute}
              onChange={(n) => setFormData({ ...formData, tokens_per_minute: n })}
              min={0}
              onValidityChange={catatValiditas('tpm')}
              ariaInvalidTambahan={galatBatas ? true : undefined}
              ariaDescribedByTambahan={galatBatas ? 'rate-limit-batas-galat' : undefined}
              className="w-full min-h-[44px] sm:pointer-fine:min-h-[38px] px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
            />
            <span className="text-label text-text-muted block mt-0.5">{t('anggaran.nolTanpaBatas')}</span>
          </div>
          <div>
            <label htmlFor="rate-limit-rps" className="text-label font-medium uppercase tracking-wider text-text-muted mb-1.5 flex items-center gap-1">
              <Zap className="w-3.5 h-3.5 shrink-0 text-text-muted" aria-hidden="true" />
              <span>{t('anggaran.permintaanPerDetikLabel')}</span>
            </label>
            {/* B-1846: RPS lewat InputBilangan (pola B-1843) — lihat
                catatan RPM di atas; dulu parseInt(...) || 0. */}
            <InputBilangan
              id="rate-limit-rps"
              key={presetRev}
              value={formData.requests_per_second}
              onChange={(n) => setFormData({ ...formData, requests_per_second: n })}
              min={0}
              onValidityChange={catatValiditas('rps')}
              ariaInvalidTambahan={galatBatas ? true : undefined}
              ariaDescribedByTambahan={galatBatas ? 'rate-limit-batas-galat' : undefined}
              className="w-full min-h-[44px] sm:pointer-fine:min-h-[38px] px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
            />
            <span className="text-label text-text-muted block mt-0.5">{t('anggaran.nolTanpaBatas')}</span>
          </div>
        </div>
        {/* B-948: galat batas adalah galat grup RPM+TPM+RPS — pesan
            dirender GalatField ber-id 'rate-limit-batas-galat' dan
            ketiga field merujuknya (pola pasangan B-812). */}
        {galatBatas && (
          <GalatField id="rate-limit-batas-galat" className="text-label text-status-error">
            {t(galatBatas)}
          </GalatField>
        )}
      </form>
    </Drawer>
  );
};
