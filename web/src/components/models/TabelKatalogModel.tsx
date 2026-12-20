import React from 'react';
import { DataTableShell } from '../common/DataTableShell';
import { formatUSD } from '../../utils/money';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import {
  namaModel,
  namaPenyedia,
  statusBaris,
  type BarisKatalog,
  type KeadaanHarga,
  type StatusBaris,
} from './katalogModel';

// Refaktor UI/UX Des 2026: tabel katalog Model & Harga. Desktop =
// SATU panel berisi tabel padat (baris ±32px); ponsel = satu panel
// per model (kartu bertumpuk, tanpa panel bersarang). Baris/kartu
// membuka PricingDrawer pemetaan itu — komponen drawer yang sama
// dengan tab Model di laci Penyedia.

export interface TabelKatalogModelProps {
  baris: BarisKatalog[];
  hargaUntuk: (idPemetaan: string) => KeadaanHarga;
  onPilih: (b: BarisKatalog) => void;
}

const LABEL_STATUS: Record<StatusBaris, KunciBahasa> = {
  aktif: 'model.statusAktif',
  pemetaanNonaktif: 'model.statusPemetaanNonaktif',
  modelNonaktif: 'model.statusModelNonaktif',
  penyediaNonaktif: 'model.statusPenyediaNonaktif',
};

// Kepala & sel padat: 8px vertikal + teks 16px ≈ 32px per baris di
// desktop (Calm Console 28–34px). Target sentuh ponsel tidak relevan
// di sini — tabel hanya tampil mulai sm; ponsel memakai kartu ≥44px.
const kelasKepala = 'px-3 py-2 text-label font-semibold text-text-muted uppercase tracking-wide whitespace-nowrap';
const kelasSel = 'px-3 py-2';

type KolomHarga = 'input' | 'output' | 'cache';

// Sel harga yang jujur: "—" untuk harga yang memang belum ada (tidak
// pernah 0 karangan), "ikuti input" untuk cache kosong (backend
// menagih cache dengan harga input bila kolom itu kosong), dan
// keadaan memuat/gagal yang terlihat berbeda dari "tanpa harga".
const SelHarga: React.FC<{ keadaan: KeadaanHarga; kolom: KolomHarga }> = ({ keadaan, kolom }) => {
  const { t } = useBahasa();
  if (keadaan.jenis === 'memuat') {
    return (
      <>
        <span className="inline-block h-3 w-10 rounded bg-bg-surface-2 animate-pulse align-middle" aria-hidden="true" />
        <span className="sr-only">{t('model.hargaMemuatAria')}</span>
      </>
    );
  }
  if (keadaan.jenis === 'gagal') {
    return kolom === 'input' ? (
      <span className="text-amber-300 font-sans" title={t('model.hargaGagalTitle', { pesan: keadaan.pesan })}>
        {t('model.hargaGagal')}
      </span>
    ) : (
      <span className="text-text-muted">—</span>
    );
  }
  if (keadaan.jenis === 'kosong') {
    return (
      <span className="text-text-muted" title={t('model.tanpaHargaTitle')}>
        —
      </span>
    );
  }
  const { harga } = keadaan;
  if (kolom === 'cache') {
    return harga.cached_input_per_1m_usd ? (
      <span className="text-text-primary">{formatUSD(harga.cached_input_per_1m_usd, 6)}</span>
    ) : (
      <span className="text-text-muted font-sans">{t('model.cacheIkutInput')}</span>
    );
  }
  return (
    <span className="text-text-primary">
      {formatUSD(kolom === 'input' ? harga.input_per_1m_usd : harga.output_per_1m_usd, 6)}
    </span>
  );
};

// Titik status sebaris berbasis <span> (bukan StatusDot yang berakar
// <div>): kartu ponsel adalah <button>, dan <div> di dalam tombol
// tidak sah. Hijau hanya untuk "Aktif"; tiga keadaan nonaktif netral.
// Tanpa denyut — puluhan titik berdenyut di tabel padat adalah bising.
const SelStatus: React.FC<{ status: StatusBaris }> = ({ status }) => {
  const { t } = useBahasa();
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-text-secondary whitespace-nowrap">
      <span
        className={`w-1.5 h-1.5 rounded-full shrink-0 ${status === 'aktif' ? 'bg-emerald-400' : 'bg-text-muted'}`}
        aria-hidden="true"
      />
      {t(LABEL_STATUS[status])}
    </span>
  );
};

export const TabelKatalogModel: React.FC<TabelKatalogModelProps> = ({ baris, hargaUntuk, onPilih }) => {
  const { t } = useBahasa();
  const ariaBaris = (b: BarisKatalog) =>
    t('model.aturHargaAria', { model: namaModel(b), penyedia: namaPenyedia(b.penyedia) });

  return (
    <>
      {/* Desktop: satu panel, satu tabel padat. */}
      <div
        className="hidden sm:block rounded-xl bg-bg-surface-1/40 border border-border/60 p-3 sm:p-5"
        data-testid="katalog-model-tabel"
      >
        <DataTableShell>
          <thead>
            <tr className="border-b border-border/60">
              <th className={kelasKepala}>{t('model.kolomModel')}</th>
              <th className={kelasKepala}>{t('model.kolomPenyedia')}</th>
              <th className={kelasKepala}>{t('model.kolomUpstream')}</th>
              <th className={`${kelasKepala} text-right`}>{t('model.kolomInput')}</th>
              <th className={`${kelasKepala} text-right`}>{t('model.kolomOutput')}</th>
              <th className={`${kelasKepala} text-right`}>{t('model.kolomCache')}</th>
              <th className={kelasKepala}>{t('model.kolomStatus')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {baris.map((b) => {
              const keadaan = hargaUntuk(b.pemetaan.id);
              return (
                <tr
                  key={b.pemetaan.id}
                  role="button"
                  tabIndex={0}
                  aria-label={ariaBaris(b)}
                  onClick={() => onPilih(b)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onPilih(b);
                    }
                  }}
                  data-testid={`baris-model-${b.pemetaan.id}`}
                  className="hover:bg-bg-surface-2/40 cursor-pointer transition-colors focus:outline-none focus-visible:bg-bg-surface-2 focus-visible:ring-1 focus-visible:ring-accent"
                >
                  <td className={`${kelasSel} max-w-[220px]`}>
                    <span className="block truncate font-medium text-text-primary" title={namaModel(b)}>
                      {namaModel(b)}
                    </span>
                  </td>
                  <td className={`${kelasSel} max-w-[160px]`}>
                    <span className="block truncate text-text-secondary" title={namaPenyedia(b.penyedia)}>
                      {namaPenyedia(b.penyedia)}
                    </span>
                  </td>
                  <td className={`${kelasSel} max-w-[240px]`}>
                    <span
                      className="block truncate font-mono text-text-muted"
                      title={b.pemetaan.upstream_model_name}
                    >
                      {b.pemetaan.upstream_model_name}
                    </span>
                  </td>
                  <td className={`${kelasSel} text-right font-mono tabular-nums whitespace-nowrap`}>
                    <SelHarga keadaan={keadaan} kolom="input" />
                  </td>
                  <td className={`${kelasSel} text-right font-mono tabular-nums whitespace-nowrap`}>
                    <SelHarga keadaan={keadaan} kolom="output" />
                  </td>
                  <td className={`${kelasSel} text-right font-mono tabular-nums whitespace-nowrap`}>
                    <SelHarga keadaan={keadaan} kolom="cache" />
                  </td>
                  <td className={`${kelasSel} whitespace-nowrap`}>
                    <SelStatus status={statusBaris(b)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </DataTableShell>
      </div>

      {/* Ponsel: satu panel per model, tanpa panel bersarang. */}
      <ul className="sm:hidden space-y-3" data-testid="katalog-model-kartu">
        {baris.map((b) => {
          const keadaan = hargaUntuk(b.pemetaan.id);
          return (
            <li key={b.pemetaan.id}>
              <button
                type="button"
                onClick={() => onPilih(b)}
                aria-label={ariaBaris(b)}
                className="w-full text-left rounded-xl bg-bg-surface-1/40 border border-border/60 p-3 min-h-[44px] hover:bg-bg-surface-2/40 transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-text-primary">{namaModel(b)}</span>
                    <span className="block truncate text-label text-text-secondary">
                      {namaPenyedia(b.penyedia)}
                      <span className="font-mono text-text-muted"> · {b.pemetaan.upstream_model_name}</span>
                    </span>
                  </span>
                  <SelStatus status={statusBaris(b)} />
                </span>
                <span className="mt-2 grid grid-cols-3 gap-2 text-label">
                  <span className="min-w-0">
                    <span className="block text-text-muted">{t('model.kolomInput')}</span>
                    <span className="block font-mono tabular-nums truncate">
                      <SelHarga keadaan={keadaan} kolom="input" />
                    </span>
                  </span>
                  <span className="min-w-0">
                    <span className="block text-text-muted">{t('model.kolomOutput')}</span>
                    <span className="block font-mono tabular-nums truncate">
                      <SelHarga keadaan={keadaan} kolom="output" />
                    </span>
                  </span>
                  <span className="min-w-0">
                    <span className="block text-text-muted">{t('model.kolomCache')}</span>
                    <span className="block font-mono tabular-nums truncate">
                      <SelHarga keadaan={keadaan} kolom="cache" />
                    </span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
};
