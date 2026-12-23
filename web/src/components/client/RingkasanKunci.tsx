import React from 'react';
import { KpiStrip } from '../common/KpiStrip';
import { SelKpi } from '../common/SelKpi';
import { catatanDorman, statusKlien } from '../../lib/statusKunci';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { APIKey } from '../../types';

const TUJUH_HARI = 7 * 86_400_000;

interface RingkasanKunciProps {
  keys: APIKey[];
  // false = daftar belum tiba atau gagal dimuat: sel tampil "—".
  terukur: boolean;
  // Daftar tidak terbaca utuh: hitungan adalah batas bawah (≥N).
  terpotong: boolean;
  menyegarkan: boolean;
}

// Strip KPI Kunci API: jumlah, yang aktif, yang mendekati/lewat masa
// berlaku, dan yang tidak dipakai lebih dari 30 hari.
export const RingkasanKunci: React.FC<RingkasanKunciProps> = ({ keys, terukur, terpotong, menyegarkan }) => {
  const { t } = useBahasa();
  const kini = Date.now();
  const aktif = keys.filter((k) => statusKlien(k) === 'Aktif');
  const perluPerpanjang = keys.filter((k) => {
    const status = statusKlien(k);
    if (status === 'Kedaluwarsa') return true;
    return status === 'Aktif' && Boolean(k.expires_at) && new Date(k.expires_at as string).getTime() - kini <= TUJUH_HARI;
  }).length;
  const dorman = aktif.filter((k) => catatanDorman(k) !== null).length;
  const nilai = (n: number) => (terukur ? (terpotong ? `≥${n}` : n) : null);

  return (
    <KpiStrip data-testid="ringkasan-kunci" aria-busy={menyegarkan || undefined}>
      <SelKpi label={t('client.kpiTotal')} nilai={nilai(keys.length)} />
      <SelKpi label={t('client.kpiAktif')} nilai={nilai(aktif.length)} />
      <SelKpi
        label={t('client.kpiKedaluwarsa')}
        nilai={nilai(perluPerpanjang)}
        nada={perluPerpanjang > 0 ? 'peringatan' : 'netral'}
      />
      <SelKpi label={t('client.kpiDorman')} nilai={nilai(dorman)} nada={dorman > 0 ? 'peringatan' : 'netral'} />
    </KpiStrip>
  );
};
