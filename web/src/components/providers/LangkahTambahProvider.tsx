import React from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import type { Provider, EgressPool } from '../../types';
import type { KnownProviderPreset } from './ProviderIcons';
import type { FormProviderBaru } from './FieldRegistrasiProvider';
import { slugNamaProvider } from './providerMatching';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

// D06 (zip kedua Astra): alur maks lima langkah — preset,
// sambungkan, model, verifikasi, ringkasan — di modal yang ada,
// BUKAN wizard menyeluruh. Seluruh seksi tetap terlihat dan dapat
// diisi dalam urutan apa pun; tombol Simpan modal tetap tersedia
// setiap saat (mode manual, add_to_pool, override, dan pembatalan
// tidak berubah). Navigasi langkah hanya memindah penanda aktif
// dan fokus ke seksi tujuan, jadi draf tidak pernah dibuang saat
// kembali. Forward proxy (jalur keluar/proksi egress) dan BaseURL
// (URL dasar) tetap dua baris terpisah di ringkasan, dan nilai
// kredensial tidak pernah ditampilkan di ringkasan.

const KUNCI_LANGKAH = [
  'penyedia.langkahPreset',
  'penyedia.langkahSambungkan',
  'penyedia.langkahModel',
  'penyedia.langkahVerifikasi',
  'penyedia.langkahRingkasan',
] as const;

export type IndeksLangkah = 0 | 1 | 2 | 3 | 4;

export function idJudulLangkah(indeks: number): string {
  return `langkah-tambah-provider-${indeks}`;
}

interface PropsNav {
  langkahAktif: IndeksLangkah;
  keLangkah: (indeks: IndeksLangkah) => void;
}

export const NavLangkahTambahProvider: React.FC<PropsNav> = ({ langkahAktif, keLangkah }) => {
  const { t } = useBahasa();
  return (
    <ol className="flex flex-wrap gap-1.5" aria-label={t('penyedia.langkahRingkasan')}>
      {KUNCI_LANGKAH.map((kunci, i) => {
        const aktif = i === langkahAktif;
        return (
          <li key={kunci}>
            <button
              type="button"
              aria-label={t('penyedia.langkahDari', { nomor: i + 1, nama: t(kunci) })}
              aria-current={aktif ? 'step' : undefined}
              onClick={() => keLangkah(i as IndeksLangkah)}
              className={`inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-2.5 rounded-nav border text-xs cursor-pointer transition-colors ${
                aktif
                  ? 'border-accent bg-accent/10 text-accent-text font-semibold'
                  : 'border-border/60 bg-bg-surface-1/40 text-text-muted hover:border-accent/50'
              }`}
            >
              <span className="font-mono tabular-nums" aria-hidden="true">
                {i + 1}
              </span>
              <span>{t(kunci)}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
};

interface PropsSeksi {
  indeks: IndeksLangkah;
  langkahAktif: IndeksLangkah;
  children: React.ReactNode;
}

export const SeksiLangkahTambahProvider: React.FC<PropsSeksi> = ({
  indeks,
  langkahAktif,
  children,
}) => {
  const { t } = useBahasa();
  const aktif = indeks === langkahAktif;
  return (
    <section
      aria-labelledby={idJudulLangkah(indeks)}
      className={`rounded-xl border p-3 sm:p-5 space-y-3 bg-bg-surface-1/40 ${
        aktif ? 'border-accent/60' : 'border-border/60'
      }`}
    >
      <h3
        id={idJudulLangkah(indeks)}
        tabIndex={-1}
        className={`text-label font-semibold uppercase tracking-wider focus:outline-none ${
          aktif ? 'text-accent-text' : 'text-text-muted'
        }`}
      >
        {t('penyedia.langkahDari', { nomor: indeks + 1, nama: t(KUNCI_LANGKAH[indeks]) })}
      </h3>
      {children}
    </section>
  );
};

interface PropsVerifikasi {
  socketPingStatus: { latency: number; ok: boolean } | null;
  socketTesting: boolean;
  adaGalat: boolean;
  keLangkah: (indeks: IndeksLangkah) => void;
}

// Hasil uji socket TIDAK diduplikasi sebagai live region di sini:
// pengumuman tunggal tetap milik TabAutentikasiProvider (B-1001);
// seksi ini hanya mencerminkan status teruji/belum teruji.
export const VerifikasiTambahProvider: React.FC<PropsVerifikasi> = ({
  socketPingStatus,
  socketTesting,
  adaGalat,
  keLangkah,
}) => {
  const { t } = useBahasa();
  return (
    <div className="space-y-2">
      {socketTesting ? (
        <p className="text-xs text-text-secondary">
          {t('penyedia.langkahVerifikasiSedangMenguji')}
        </p>
      ) : socketPingStatus && socketPingStatus.ok ? (
        <p className="text-xs text-emerald-400 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {t('penyedia.ringkasanTerujiSocket', { latensi: socketPingStatus.latency })}
        </p>
      ) : socketPingStatus ? (
        <p className="text-xs text-red-400 flex items-center gap-1.5">
          <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {t('penyedia.langkahVerifikasiGagalSocket')}
        </p>
      ) : (
        <p className="text-xs text-text-secondary">{t('penyedia.langkahVerifikasiBelumTeruji')}</p>
      )}
      <p className="text-xs text-text-muted">{t('penyedia.langkahVerifikasiPenjelasan')}</p>
      {adaGalat && (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-status-error">{t('penyedia.langkahAdaGalat')}</span>
          <button
            type="button"
            onClick={() => keLangkah(1)}
            className="underline font-medium cursor-pointer inline-flex items-center min-h-[44px] sm:min-h-[28px] px-1 text-xs"
          >
            {t('penyedia.langkahKeSambungkan')}
          </button>
        </div>
      )}
    </div>
  );
};

interface PropsRingkasan {
  isAddToPoolMode: boolean;
  targetExistingProvider: Provider | null;
  currentPreset: KnownProviderPreset | null;
  newProv: FormProviderBaru;
  authTab: 'apikey' | 'oauth';
  kredensialTerisi: boolean;
  egressPools: EgressPool[];
  selectedEgressPoolId: string;
  syncAfterSave: boolean;
  socketPingStatus: { latency: number; ok: boolean } | null;
  socketTesting?: boolean;
}

export const RingkasanTambahProvider: React.FC<PropsRingkasan> = ({
  isAddToPoolMode,
  targetExistingProvider,
  currentPreset,
  newProv,
  authTab,
  kredensialTerisi,
  egressPools,
  selectedEgressPoolId,
  syncAfterSave,
  socketPingStatus,
  socketTesting = false,
}) => {
  const { t } = useBahasa();
  const poolTerpilih = egressPools.find((ep) => ep.id === selectedEgressPoolId);
  // Ronde 10 temuan 10: pilihan yatim ditampilkan apa
  // adanya, bukan disamakan jalur bawaan.
  const poolYatim = selectedEgressPoolId !== '' && !poolTerpilih;
  const namaTampilan = isAddToPoolMode
    ? targetExistingProvider?.display_name || targetExistingProvider?.name || ''
    : newProv.display_name;
  const idUnik = isAddToPoolMode
    ? targetExistingProvider?.name || ''
    : slugNamaProvider(newProv.name) || newProv.name;
  const urlDasar = isAddToPoolMode ? targetExistingProvider?.base_url || '' : newProv.base_url;
  const jenis = isAddToPoolMode ? targetExistingProvider?.kind || '' : newProv.kind;
  const mode = isAddToPoolMode
    ? t('penyedia.ringkasanModePool', { nama: namaTampilan })
    : currentPreset
      ? t('penyedia.ringkasanModePreset', { nama: currentPreset.displayName })
      : t('penyedia.ringkasanModeManual');

  const baris: Array<{ label: string; nilai: React.ReactNode; mono?: boolean }> = [
    { label: t('penyedia.ringkasanMode'), nilai: mode },
    { label: t('penyedia.ringkasanNama'), nilai: namaTampilan || '—' },
    { label: t('penyedia.ringkasanIdUnik'), nilai: idUnik || '—', mono: true },
    { label: t('penyedia.jenisLabel'), nilai: jenis || '—', mono: true },
    // BaseURL (reverse proxy) dan jalur keluar (forward proxy)
    // sengaja baris terpisah — keduanya tidak boleh dicampur.
    { label: t('penyedia.ringkasanUrlDasar'), nilai: urlDasar || '—', mono: true },
    {
      label: t('penyedia.jalurKeluarOpsional'),
      nilai: poolTerpilih
        ? `${poolTerpilih.name} (${poolTerpilih.kind.toUpperCase()})`
        : poolYatim
          ? t('penyedia.poolTidakTersedia', { id: selectedEgressPoolId })
          : t('penyedia.ikutiPenyediaLangsung'),
    },
    {
      label: t('penyedia.metodeAutentikasi'),
      nilai: `${t(authTab === 'oauth' ? 'penyedia.tabOauthGoogle' : 'penyedia.kunciApiToken')} · ${
        kredensialTerisi
          ? t('penyedia.ringkasanKredensialTerisi')
          : t('penyedia.ringkasanKredensialKosong')
      }`,
    },
    {
      label: t('penyedia.langkahModel'),
      nilai: syncAfterSave
        ? t('penyedia.ringkasanModelSinkron')
        : t('penyedia.ringkasanModelManual'),
    },
    {
      label: t('penyedia.ringkasanStatusUji'),
      // Ronde 10 temuan 12: empat keadaan sama dengan
      // seksi Verifikasi.
      nilai: socketTesting
        ? t('penyedia.langkahVerifikasiSedangMenguji')
        : socketPingStatus === null
          ? t('penyedia.ringkasanBelumTeruji')
          : socketPingStatus.ok
            ? t('penyedia.ringkasanTerujiSocket', { latensi: socketPingStatus.latency })
            : t('penyedia.langkahVerifikasiGagalSocket'),
    },
  ];

  return (
    <dl className="divide-y divide-border/60">
      {baris.map((b) => (
        <div key={b.label} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 py-1.5">
          <dt className="text-label uppercase tracking-wider text-text-muted">{b.label}</dt>
          <dd
            className={`text-xs text-text-secondary break-words ${b.mono ? 'font-mono' : ''}`}
          >
            {b.nilai}
          </dd>
        </div>
      ))}
    </dl>
  );
};
