import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, Search } from 'lucide-react';
import { api } from '../../api/client';
import type { ReferencePrice } from '../../types';
import { Drawer } from '../common/Drawer';
import { QueryError } from '../common/QueryError';
import { formatUSD } from '../../utils/money';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { pesanGalatMentah } from '../../utils/error';

export interface DrawerKatalogAcuanProps {
  isOpen: boolean;
  onClose: () => void;
}

// Refaktor UI/UX Des 2026: katalog harga ACUAN global (B-090) akhirnya
// punya tampilan — sebelumnya metode klien pricingReferenceCatalog
// dipertahankan tanpa pemanggil (keputusan B-286). Acuan hanyalah
// tawaran awal bawaan sistem dan TIDAK pernah menagih; karena itu ia
// hidup di laci terpisah berlabel jelas, bukan dicampur ke kolom harga
// efektif tabel katalog. Pencocokan acuan ke pemetaan tetap milik
// server (endpoint reference per pemetaan di PricingDrawer) — laci ini
// tidak menebak pasangan model sendiri.
export const DrawerKatalogAcuan: React.FC<DrawerKatalogAcuanProps> = ({ isOpen, onClose }) => {
  const { t } = useBahasa();
  const [kata, setKata] = useState('');
  const q = useQuery({
    queryKey: ['katalogModel', 'acuan'],
    queryFn: () => api.models.pricingReferenceCatalog(),
    enabled: isOpen,
  });

  const items: ReferencePrice[] = useMemo(() => {
    const semua = q.data?.items ?? [];
    const k = kata.trim().toLowerCase();
    const tersaring = k
      ? semua.filter((r) => `${r.upstream_model} ${r.provider_kind}`.toLowerCase().includes(k))
      : semua;
    return [...tersaring].sort(
      (a, b) => a.provider_kind.localeCompare(b.provider_kind) || a.upstream_model.localeCompare(b.upstream_model),
    );
  }, [q.data, kata]);

  const harga = (nilai?: string | null) =>
    nilai === undefined || nilai === null || nilai === '' ? '—' : formatUSD(nilai, 6);

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      lebar="lebar"
      title={
        <span className="inline-flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-text-muted" aria-hidden="true" />
          {t('model.acuanJudul')}
        </span>
      }
      subtitle={t('model.acuanSubjudul')}
    >
      <div className="space-y-3">
        <p className="text-xs text-text-secondary">{t('model.acuanPakaiDiDrawer')}</p>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          <input
            type="text"
            value={kata}
            onChange={(e) => setKata(e.target.value)}
            aria-label={t('model.acuanCariAria')}
            placeholder={t('model.cariPlaceholder')}
            className="input-ringkas w-full min-h-[44px] sm:pointer-fine:min-h-[32px] pl-8 pr-2 py-1.5 text-xs bg-bg-surface-2 border border-border rounded-nav text-text-primary placeholder:text-text-muted outline-none focus:border-accent"
          />
        </div>

        {q.isLoading ? (
          <p role="status" className="text-xs text-text-secondary py-3">{t('model.memuatAcuan')}</p>
        ) : q.isError ? (
          <QueryError message={pesanGalatMentah(q.error)} onRetry={() => void q.refetch()} />
        ) : items.length === 0 ? (
          <p className="text-xs text-text-secondary py-3">
            {(q.data?.items.length ?? 0) === 0 ? t('model.acuanKosong') : t('model.acuanTidakCocok')}
          </p>
        ) : (
          <ul className="divide-y divide-border/60 border-y border-border/60" aria-label={t('model.acuanJudul')}>
            {items.map((r) => (
              <li
                key={`${r.provider_kind}:${r.upstream_model}`}
                className="py-2 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-x-4 gap-y-0.5"
              >
                <div className="min-w-0">
                  <p className="font-mono text-xs text-text-primary truncate" title={r.upstream_model}>
                    {r.upstream_model}
                  </p>
                  <p className="text-label text-text-muted">
                    {r.provider_kind}
                    {r.source ? ` · ${r.source}` : ''}
                    {r.fetched_on ? ` · ${r.fetched_on}` : ''}
                  </p>
                </div>
                <dl className="flex gap-4 text-label font-mono tabular-nums shrink-0">
                  <div className="flex gap-1">
                    <dt className="text-text-muted">{t('penyedia.labelInput')}</dt>
                    <dd className="text-text-primary">{harga(r.input_per_1m_usd)}</dd>
                  </div>
                  <div className="flex gap-1">
                    <dt className="text-text-muted">{t('penyedia.labelOutput')}</dt>
                    <dd className="text-text-primary">{harga(r.output_per_1m_usd)}</dd>
                  </div>
                  <div className="flex gap-1">
                    <dt className="text-text-muted">{t('penyedia.labelInputCache')}</dt>
                    <dd className="text-text-primary">{harga(r.cached_input_per_1m_usd)}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Drawer>
  );
};
