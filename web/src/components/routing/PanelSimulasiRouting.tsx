import React from 'react';
import { api } from '../../api/client';
import type { Model, SimulasiRoutingHasil } from '../../types';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { Checkbox } from '../common/Checkbox';
import { InputBilangan } from '../common/InputBilangan';
import { Select } from '../common/Select';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import { getErrorMessage } from '../../utils/error';

// Audit UI/UX Des 2026: isian token simulasi sebaris dengan pemilih
// model — tinggi (44px ponsel / 38px desktop), ukuran teks, dan
// permukaan sama dengan pemicu Select; label memakai gaya label formulir
// yang sama (uppercase text-label), bukan kalimat text-primary.
const kelasInputSimulasi =
  'w-full px-3 py-2 text-xs tabular-nums bg-bg-surface-1/90 border border-border rounded-nav text-text-primary min-h-[44px] sm:pointer-fine:min-h-[38px] hover:border-border-hover focus:outline-none focus:border-accent';

// Panel simulasi keputusan routing (D13). Seluruh keputusan dihitung
// server oleh mesin routing yang sama dengan jalur permintaan; panel
// ini hanya mengumpulkan masukan terbatas dan menampilkan penjelasan
// server apa adanya — tidak ada logika pemilihan di UI. Hasil selalu
// berlabel hipotesis keputusan awal, terpisah tegas dari jalur yang
// pernah terjadi (riwayat permintaan) dan yang akan terjadi
// (failover bergantung respons nyata).

const KUNCI_STRATEGI: Record<string, KunciBahasa> = {
  priority: 'perutean.strategiPrioritas',
  round_robin: 'perutean.strategiRoundRobin',
  weighted: 'perutean.strategiBerbobot',
  lowest_latency: 'perutean.strategiLatensiTerendah',
  lowest_cost: 'perutean.strategiBiayaTerendah',
  capability: 'perutean.strategiKemampuan',
};

const KUNCI_CATATAN: Record<string, KunciBahasa> = {
  tanpa_kunci_dan_kebijakan: 'perutean.simulasiCatatanTanpaKunci',
  kandidat_bersama_saja: 'perutean.simulasiCatatanBersama',
  tanpa_breaker_dan_failover: 'perutean.simulasiCatatanExecutor',
  combo_tidak_disimulasikan: 'perutean.simulasiCatatanCombo',
  weighted_satu_sampel: 'perutean.simulasiCatatanWeighted',
  round_robin_intipan_berikutnya: 'perutean.simulasiCatatanRoundRobin',
  biaya_basis_satuan: 'perutean.simulasiCatatanBiayaSatuan',
  model_nonaktif: 'perutean.simulasiCatatanModelNonaktif',
};

const KUNCI_ALASAN: Record<string, KunciBahasa> = {
  tidak_diizinkan_aturan: 'perutean.simulasiAlasanTidakDiizinkan',
  streaming_tidak_didukung: 'perutean.simulasiAlasanStreaming',
  tools_tidak_didukung: 'perutean.simulasiAlasanTools',
  vision_tidak_didukung: 'perutean.simulasiAlasanVision',
  reasoning_tidak_didukung: 'perutean.simulasiAlasanReasoning',
  konteks_tidak_muat: 'perutean.simulasiAlasanKonteks',
};

// CodeRabbit PR #282 (review 6444390123): seluruh keadaan
// simulasi (masukan + hasil + galat + berjalan + seq lari) milik
// halaman RoutingRules, diteruskan sebagai props. Panel ini
// hidup di dalam Drawer yang mengembalikan null saat tertutup —
// state lokal panel hilang setiap laci ditutup, padahal sebelum
// refaktor tahap 3 panel ini sebaris di halaman dan keadaannya
// awet. Dengan state di halaman, tutup-buka laci memulihkan
// masukan + hasil, dan lari yang selesai selagi laci tertutup
// tetap mendarat (setter halaman sah dari closure panel yang
// sudah unmount; seq `lari` ikut terangkat agar penjaga balapan
// tidak reset oleh remount).
export interface KeadaanSimulasiRouting {
  modelId: string;
  streaming: boolean;
  vision: boolean;
  tools: boolean;
  reasoning: boolean;
  tokenMasuk: number;
  tokenKeluar: number;
  hasil: SimulasiRoutingHasil | null;
  galat: string | null;
  berjalan: boolean;
  // Penjaga balapan: hanya jawaban lari terakhir yang boleh
  // tampil; masukan yang berubah membatalkan hasil lama supaya
  // penjelasan tidak pernah menempel pada masukan yang bukan
  // miliknya.
  lari: number;
}

export const keadaanAwalSimulasiRouting: KeadaanSimulasiRouting = {
  modelId: '',
  streaming: false,
  vision: false,
  tools: false,
  reasoning: false,
  tokenMasuk: 0,
  tokenKeluar: 0,
  hasil: null,
  galat: null,
  berjalan: false,
  lari: 0,
};

export interface PanelSimulasiRoutingProps {
  models: Model[];
  keadaan: KeadaanSimulasiRouting;
  onKeadaanChange: React.Dispatch<React.SetStateAction<KeadaanSimulasiRouting>>;
  // Audit tahap 3: keadaan sumber model diteruskan halaman —
  // gagal/memuat/terpotong tidak boleh tampil seolah operator
  // sekadar belum memilih model.
  modelGalat?: string | null;
  modelMemuat?: boolean;
  modelTerpotong?: boolean;
}

export const PanelSimulasiRouting: React.FC<PanelSimulasiRoutingProps> = ({
  models,
  keadaan,
  onKeadaanChange,
  modelGalat = null,
  modelMemuat = false,
  modelTerpotong = false,
}) => {
  const { t } = useBahasa();
  const {
    modelId,
    streaming,
    vision,
    tools,
    reasoning,
    tokenMasuk,
    tokenKeluar,
    hasil,
    galat,
    berjalan,
  } = keadaan;

  const ubahMasukan = (ubah: Partial<KeadaanSimulasiRouting>) => {
    onKeadaanChange((prev) => ({
      ...prev,
      ...ubah,
      lari: prev.lari + 1,
      hasil: null,
      galat: null,
      // Audit tahap 3: lari yang dibatalkan perubahan masukan
      // wajib melepas indikator berjalan — penyelesaian lari lama
      // hanya mereset bila seq-nya masih cocok, jadi tanpa reset
      // di sini tombol terkunci permanen.
      berjalan: false,
    }));
  };

  const jalankan = async () => {
    if (!modelId || berjalan) return;
    const lari = keadaan.lari + 1;
    onKeadaanChange((prev) => ({ ...prev, lari, berjalan: true, galat: null }));
    const capabilities: string[] = [];
    if (vision) capabilities.push('vision');
    if (tools) capabilities.push('tools');
    if (reasoning) capabilities.push('reasoning');
    try {
      const res = await api.routing.simulate({
        model_id: modelId,
        capabilities,
        streaming,
        input_tokens: tokenMasuk,
        output_tokens: tokenKeluar,
      });
      // Hanya lari terakhir yang menulis hasil — dinilai terhadap
      // state halaman terkini, bukan closure panel ini, supaya
      // perubahan masukan (atau remount laci) sesudah lari dimulai
      // tetap membatalkannya dengan benar.
      onKeadaanChange((prev) =>
        prev.lari !== lari ? prev : { ...prev, hasil: res, berjalan: false },
      );
    } catch (err: unknown) {
      onKeadaanChange((prev) =>
        prev.lari !== lari
          ? prev
          : { ...prev, hasil: null, galat: getErrorMessage(err), berjalan: false },
      );
    }
  };

  const labelStrategi = (strategi: string) => {
    const kunci = KUNCI_STRATEGI[strategi];
    return kunci ? t(kunci) : strategi;
  };

  // Refaktor UI/UX Des 2026: isi laci "Simulasi Perutean" di halaman
  // Perutean — bukan lagi panel sebaris. Cangkang panel, judul, dan
  // deskripsi kini milik Drawer (judul h2 Drawer); di sini tinggal
  // label hipotesis (tetap paling atas, sejak sebelum hasil ada) dan
  // formulir + hasilnya, tanpa panel di dalam laci.
  return (
    <div className="space-y-4" data-testid="panel-simulasi-routing">
      <Badge variant="amber">{t('perutean.simulasiLabelHipotesis')}</Badge>

      {modelGalat ? (
        <div role="alert" className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3">
          {t('perutean.simulasiModelGagal', { pesan: modelGalat })}
        </div>
      ) : modelMemuat ? (
        <p role="status" aria-busy="true" className="text-xs text-text-muted">
          {t('perutean.simulasiModelMemuat')}
        </p>
      ) : modelTerpotong ? (
        <div role="alert" className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3">
          {t('perutean.simulasiModelTerpotong')}
        </div>
      ) : models.length === 0 ? (
        <p className="text-xs text-text-muted">{t('perutean.simulasiModelKosong')}</p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label={t('perutean.simulasiModel')}
          value={modelId}
          onChange={(v) => ubahMasukan({ modelId: v })}
          placeholder={t('perutean.pilihModelPlaceholder')}
          searchable
          options={models.map((m) => ({
            value: m.model_id,
            label: m.model_id,
            description: m.display_name,
          }))}
        />
        <div className="grid grid-cols-2 gap-3">
          <div>
            <span className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">
              {t('perutean.simulasiTokenMasuk')}
            </span>
            <InputBilangan
              value={tokenMasuk}
              min={0}
              max={4000000}
              ariaLabel={t('perutean.simulasiTokenMasuk')}
              onChange={(v) => ubahMasukan({ tokenMasuk: v })}
              className={kelasInputSimulasi}
            />
          </div>
          <div>
            <span className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">
              {t('perutean.simulasiTokenKeluar')}
            </span>
            <InputBilangan
              value={tokenKeluar}
              min={0}
              max={4000000}
              ariaLabel={t('perutean.simulasiTokenKeluar')}
              onChange={(v) => ubahMasukan({ tokenKeluar: v })}
              className={kelasInputSimulasi}
            />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <Checkbox
          label={t('perutean.simulasiStreaming')}
          checked={streaming}
          onChange={(e) => ubahMasukan({ streaming: e.target.checked })}
        />
        <Checkbox
          label={t('perutean.simulasiVision')}
          checked={vision}
          onChange={(e) => ubahMasukan({ vision: e.target.checked })}
        />
        <Checkbox
          label={t('perutean.simulasiTools')}
          checked={tools}
          onChange={(e) => ubahMasukan({ tools: e.target.checked })}
        />
        <Checkbox
          label={t('perutean.simulasiReasoning')}
          checked={reasoning}
          onChange={(e) => ubahMasukan({ reasoning: e.target.checked })}
        />
        <Button
          variant="primary"
          size="sm"
          className="w-full sm:w-auto justify-center sm:ml-auto"
          disabled={!modelId}
          isLoading={berjalan}
          onClick={() => void jalankan()}
        >
          {t('perutean.simulasiJalankan')}
        </Button>
      </div>
      {!modelId && <p className="text-xs text-text-muted">{t('perutean.simulasiPilihModelDulu')}</p>}

      {galat && (
        <div role="alert" className="text-xs text-rose-300 border border-rose-500/30 bg-rose-500/10 rounded-lg p-3">
          {t('perutean.simulasiGagal', { pesan: galat })}
        </div>
      )}

      {hasil && (
        // Audit tahap 3: hasil lama selama lari ulang ditandai
        // menyegarkan lewat aria-busy saja — tanpa opacity-60
        // (kontras, pelajaran PR #281).
        <div className="space-y-4 border-t border-border/60 pt-4" aria-busy={berjalan}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="text-text-primary font-medium">
              {hasil.aturan
                ? t('perutean.simulasiAturanCocok', { nama: hasil.aturan.name })
                : t('perutean.simulasiTanpaAturan')}
            </span>
            <span className="text-text-muted">
              {t('perutean.strategi')}: {labelStrategi(hasil.strategi)}
            </span>
            <Badge variant="amber">{t('perutean.simulasiLabelHipotesis')}</Badge>
          </div>

          {!hasil.aturan?.combo && (
            <div>
              <h3 className="text-label uppercase tracking-wide text-text-muted mb-2">
                {t('perutean.simulasiUrutanAwal')}
              </h3>
              {hasil.kandidat.length === 0 ? (
                <p className="text-xs text-text-muted">{t('perutean.simulasiTanpaKandidat')}</p>
              ) : (
                <ol className="divide-y divide-border/60 border-y border-border/60">
                  {hasil.kandidat.map((k) => (
                    <li key={`${k.provider_id}:${k.upstream_model_name}`} className="py-2.5 flex gap-3">
                      <span className="font-mono tabular-nums text-sm text-text-muted w-6 shrink-0 text-right">
                        {k.urutan}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm text-text-primary font-medium break-words">
                          {k.provider_name}
                          <span className="font-mono text-xs text-text-muted ml-2">{k.upstream_model_name}</span>
                        </div>
                        <div className="text-xs text-text-muted flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                          <span>{t('perutean.prioritasNilai', { prioritas: k.prioritas })}</span>
                          {hasil.strategi === 'weighted' && (
                            <span>
                              {t('perutean.simulasiBobot', { bobot: k.bobot_efektif })}
                              {k.peluang_persen != null &&
                                ` · ${t('perutean.simulasiPeluang', { persen: k.peluang_persen })}`}
                            </span>
                          )}
                          {hasil.strategi === 'lowest_latency' && (
                            <span>
                              {k.latensi_ms != null
                                ? t('perutean.simulasiLatensi', { ms: k.latensi_ms })
                                : t('perutean.simulasiLatensiBelum')}
                            </span>
                          )}
                          {hasil.strategi === 'lowest_cost' && (
                            <span>
                              {k.biaya_usd != null
                                ? t('perutean.simulasiBiaya', { biaya: k.biaya_usd })
                                : t('perutean.simulasiBiayaBelum')}
                            </span>
                          )}
                          {hasil.strategi === 'capability' && (
                            <span>
                              {k.maks_konteks != null
                                ? t('perutean.simulasiKonteks', { jumlah: k.maks_konteks })
                                : t('perutean.simulasiKonteksTakDiketahui')}
                            </span>
                          )}
                          {hasil.masukan.capabilities.includes('vision') && k.supports_vision === null && (
                            <span>{t('perutean.simulasiVisionTakDiketahui')}</span>
                          )}
                          {hasil.masukan.capabilities.includes('reasoning') && k.supports_reasoning === null && (
                            <span>{t('perutean.simulasiReasoningTakDiketahui')}</span>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          {hasil.gugur.length > 0 && (
            <div>
              <h3 className="text-label uppercase tracking-wide text-text-muted mb-2">
                {t('perutean.simulasiGugurJudul')}
              </h3>
              <ul className="divide-y divide-border/60 border-y border-border/60">
                {hasil.gugur.map((g) => (
                  <li key={`${g.provider_id}:${g.upstream_model_name}`} className="py-2.5 flex flex-wrap gap-x-3 gap-y-0.5">
                    <span className="text-sm text-text-muted">
                      {g.provider_name}
                      <span className="font-mono text-xs ml-2">{g.upstream_model_name}</span>
                    </span>
                    <span className="text-xs text-text-muted">
                      {KUNCI_ALASAN[g.alasan] ? t(KUNCI_ALASAN[g.alasan]) : g.alasan}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <ul className="space-y-1">
            {hasil.catatan.map((kode) => (
              <li key={kode} className="text-xs text-text-muted">
                {KUNCI_CATATAN[kode] ? t(KUNCI_CATATAN[kode]) : kode}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
