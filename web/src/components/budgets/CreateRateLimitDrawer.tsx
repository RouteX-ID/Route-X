import React, { useEffect, useState } from 'react';
import { Drawer } from '../common/Drawer';
import { Button } from '../common/Button';
import { Select } from '../common/Select';
import { GalatField } from '../common/GalatField';
import { BannerSumberGagal } from '../routing/BannerSumberGagal';
import { Sparkles, Gauge, Activity, Zap } from 'lucide-react';
import type { CreateRateLimitDrawerProps, RateLimitFormData } from './types';
import { useToast } from '../../context/ToastContext';
import { usePenjagaPerubahan } from '../../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../../lib/useDaftarkanPemeriksaKotor';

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
  const { confirmModal } = useToast();
  const [formData, setFormData] = useState<RateLimitFormData>(INITIAL_LIMIT_STATE);
  // B-1235 (Putaran Bersih UI/UX #27): potret awal form saat drawer
  // dibuka (INITIAL + initialValues induk) — pembanding keadaan
  // kotor untuk penjaga tutup, pola CreateBudgetDrawer (B-1053).
  const [potretAwal, setPotretAwal] = useState<RateLimitFormData>(INITIAL_LIMIT_STATE);
  // B-948: galat validasi induk (deskriptor onSubmit) ditampilkan
  // inline — pesan lintas-field batas menempel ke grup RPM/TPM/RPS
  // (pola pasangan B-812), target lewat prop error Select / GalatField.
  const [galatBatas, setGalatBatas] = useState<string | null>(null);
  const [galatTarget, setGalatTarget] = useState<string | null>(null);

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
    setMengirim(true);
    setGalatBatas(null);
    setGalatTarget(null);
    try {
      const galat = await onSubmit(formData);
      if (galat) {
        if (galat.field === 'batas') setGalatBatas(galat.pesan);
        else setGalatTarget(galat.pesan);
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
  const formKotor = JSON.stringify(formData) !== JSON.stringify(potretAwal);
  const mintaTutup = usePenjagaPerubahan(confirmModal, formKotor);
  useDaftarkanPemeriksaKotor(isOpen, formKotor);
  const handleClose = () => {
    void mintaTutup(onClose);
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={handleClose}
      title="Tambah Aturan Batas Laju Baru"
      footer={
        <>
          <Button variant="ghost" type="button" onClick={handleClose} className="min-h-[44px] sm:min-h-[38px]">
            Batal
          </Button>
          <Button variant="primary" type="submit" form="create-rate-limit-form" disabled={simpanTerkunci || mengirim} isLoading={mengirim} className="min-h-[44px] sm:min-h-[38px]">
            Simpan Batas Laju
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
          sumberBasi={apiKeysGagal && apiKeys.length > 0 ? 'kunci API' : null}
          sumberKosong={apiKeysGagal && apiKeys.length === 0 ? 'kunci API' : null}
        />
        {/* Presets 1-Klik Rate Limit */}
        <div className="p-3 sm:p-5 rounded-xl bg-accent/5 border border-accent/20 space-y-2">
          <span className="text-[11px] font-semibold text-accent-text flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Preset 1-Klik Kecepatan &amp; Pembatasan</span>
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                setFormData((prev) => ({
                  ...prev,
                  requests_per_minute: 30,
                  tokens_per_minute: 50000,
                  requests_per_second: 5,
                }))
              }
              className="min-h-[44px] px-2 py-2 rounded-lg bg-bg-surface-2 border border-border hover:border-emerald-500/50 hover:bg-emerald-500/10 text-center transition-all cursor-pointer group"
            >
              <span className="block text-xs font-bold text-text-primary group-hover:text-emerald-300">30 RPM</span>
              <span className="block text-[11px] text-text-muted mt-0.5">Ringan</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setFormData((prev) => ({
                  ...prev,
                  requests_per_minute: 60,
                  tokens_per_minute: 100000,
                  requests_per_second: 10,
                }))
              }
              className="min-h-[44px] px-2 py-2 rounded-lg bg-bg-surface-2 border border-border hover:border-sky-500/50 hover:bg-sky-500/10 text-center transition-all cursor-pointer group"
            >
              <span className="block text-xs font-bold text-text-primary group-hover:text-sky-300">60 RPM</span>
              <span className="block text-[11px] text-text-muted mt-0.5">Standar</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setFormData((prev) => ({
                  ...prev,
                  requests_per_minute: 120,
                  tokens_per_minute: 250000,
                  requests_per_second: 20,
                }))
              }
              className="min-h-[44px] px-2 py-2 rounded-lg bg-bg-surface-2 border border-border hover:border-status-info/50 hover:bg-status-info/10 text-center transition-all cursor-pointer group"
            >
              <span className="block text-xs font-bold text-text-primary group-hover:text-status-info">120 RPM</span>
              <span className="block text-[11px] text-text-muted mt-0.5">Tinggi</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setFormData((prev) => ({
                  ...prev,
                  requests_per_minute: 300,
                  tokens_per_minute: 500000,
                  requests_per_second: 10,
                }))
              }
              className="min-h-[44px] px-2 py-2 rounded-lg bg-bg-surface-2 border border-border hover:border-amber-500/50 hover:bg-amber-500/10 text-center transition-all cursor-pointer group"
            >
              <span className="block text-xs font-bold text-text-primary group-hover:text-amber-300">10 RPS</span>
              <span className="block text-[11px] text-text-muted mt-0.5">Pelindung Lonjakan</span>
            </button>
          </div>
        </div>

        {/* Scope Dropdown */}
        <div>
          <Select
            label="Cakupan Pembatasan"
            required
            value={formData.scope}
            onChange={(val) => setFormData({ ...formData, scope: val, scope_id: '' })}
            options={[
              { value: 'api_key', label: 'Per Kunci API (Disarankan)', description: 'Terapkan batas ke Kunci API tertentu' },
              { value: 'ip', label: 'Per Alamat IP Klien', description: 'Terapkan batas ke alamat IPv4/IPv6 asal' },
              { value: 'global', label: 'Gateway Global', description: 'Berlaku agregat untuk seluruh gateway' },
            ]}
          />
        </div>

        {/* Target Kunci API */}
        {formData.scope === 'api_key' && (
          <div>
            {apiKeys.length > 0 ? (
              <Select
                id="rate-limit-target-kunci-pilih"
                label="Target Kunci API"
                required
                error={galatTarget ?? undefined}
                value={formData.scope_id}
                onChange={(val) => setFormData({ ...formData, scope_id: val })}
                options={[
                  { value: '', label: '-- Pilih Kunci API --' },
                  ...apiKeys.map((k) => ({
                    value: k.id,
                    label: `${k.name} (${k.masked_key || k.id.slice(0, 8)})`,
                  })),
                ]}
              />
            ) : (
              <>
              <label htmlFor="rate-limit-target-kunci" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">
                Target Kunci API *
              </label>
              <input
                id="rate-limit-target-kunci"
                type="text"
                required
                placeholder="Masukkan UUID Kunci API…"
                value={formData.scope_id}
                onChange={(e) => setFormData({ ...formData, scope_id: e.target.value })}
                aria-invalid={galatTarget ? true : undefined}
                aria-describedby={galatTarget ? 'rate-limit-target-galat' : undefined}
                className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
              />
              {galatTarget && (
                <GalatField id="rate-limit-target-galat" className="text-[11px] text-status-error mt-1">
                  {galatTarget}
                </GalatField>
              )}
              </>
            )}
          </div>
        )}

        {/* Target IP */}
        {formData.scope === 'ip' && (
          <div>
            <label htmlFor="rate-limit-target-ip" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">
              Alamat IP Target *
            </label>
            <input
              id="rate-limit-target-ip"
              type="text"
              required
              placeholder="misal: 192.168.1.50 atau 2001:db8::1"
              value={formData.scope_id}
              onChange={(e) => setFormData({ ...formData, scope_id: e.target.value })}
              aria-invalid={galatTarget ? true : undefined}
              aria-describedby={galatTarget ? 'rate-limit-target-galat' : undefined}
              className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
            />
            {galatTarget && (
              <GalatField id="rate-limit-target-galat" className="text-[11px] text-status-error mt-1">
                {galatTarget}
              </GalatField>
            )}
          </div>
        )}

        {/* Nilai Batas Laju RPM / TPM / RPS */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="rate-limit-rpm" className="text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5 flex items-center gap-1">
              <Gauge className="w-3.5 h-3.5 shrink-0 text-accent-text" aria-hidden="true" />
              <span>Permintaan / Menit (RPM)</span>
            </label>
            <input
              id="rate-limit-rpm"
              type="number"
              min="0"
              value={formData.requests_per_minute}
              aria-invalid={galatBatas ? true : undefined}
              aria-describedby={galatBatas ? 'rate-limit-batas-galat' : undefined}
              onChange={(e) =>
                setFormData({ ...formData, requests_per_minute: parseInt(e.target.value, 10) || 0 })
              }
              className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
            />
          </div>
          <div>
            <label htmlFor="rate-limit-tpm" className="text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5 flex items-center gap-1">
              <Activity className="w-3.5 h-3.5 shrink-0 text-sky-400" aria-hidden="true" />
              <span>Token / Menit (TPM)</span>
            </label>
            <input
              id="rate-limit-tpm"
              type="number"
              min="0"
              value={formData.tokens_per_minute}
              aria-invalid={galatBatas ? true : undefined}
              aria-describedby={galatBatas ? 'rate-limit-batas-galat' : undefined}
              onChange={(e) =>
                setFormData({ ...formData, tokens_per_minute: parseInt(e.target.value, 10) || 0 })
              }
              className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
            />
          </div>
          <div>
            <label htmlFor="rate-limit-rps" className="text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5 flex items-center gap-1">
              <Zap className="w-3.5 h-3.5 shrink-0 text-amber-400" aria-hidden="true" />
              <span>Permintaan / Detik (Lonjakan RPS)</span>
            </label>
            <input
              id="rate-limit-rps"
              type="number"
              min="0"
              value={formData.requests_per_second}
              aria-invalid={galatBatas ? true : undefined}
              aria-describedby={galatBatas ? 'rate-limit-batas-galat' : undefined}
              onChange={(e) =>
                setFormData({ ...formData, requests_per_second: parseInt(e.target.value, 10) || 0 })
              }
              className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
            />
          </div>
        </div>
        {/* B-948: galat batas adalah galat grup RPM+TPM+RPS — pesan
            dirender GalatField ber-id 'rate-limit-batas-galat' dan
            ketiga field merujuknya (pola pasangan B-812). */}
        {galatBatas && (
          <GalatField id="rate-limit-batas-galat" className="text-[11px] text-status-error">
            {galatBatas}
          </GalatField>
        )}
      </form>
    </Drawer>
  );
};
