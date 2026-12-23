import React from 'react';
import type { Webhook, WebhookDelivery } from '../../types';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Drawer } from '../common/Drawer';
import { getErrorMessage } from '../../utils/error';
import { keadaanMuat } from '../../lib/keadaanMuat';
import { formatTanggalWaktu } from '../../lib/formatWaktu';
import { labelStatusPengiriman } from '../../lib/labelStatus';
import { LABEL_JENIS_WEBHOOK, teksIsiDetailPengiriman } from '../../lib/webhookForm';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

// B-1904 R7 Webhooks tahap 3: drawer riwayat pengiriman + modal
// detail diekstrak dari pages/Webhooks.tsx — isi JSX pindah utuh,
// handler dan state tetap milik induk, diteruskan sebagai props
// eksplisit dengan nama yang sama seperti closure asalnya.
export interface DrawerPengirimanProps {
  selectedWebhook: Webhook | null;
  setSelectedWebhook: React.Dispatch<React.SetStateAction<Webhook | null>>;
  // Tahap 5 refaktor UI/UX: drawer ini kini detail webhook (tujuan,
  // langganan, aksi) beserta riwayat pengirimannya.
  tujuan: string;
  aksi: React.ReactNode;
  deliveries: WebhookDelivery[];
  deliveriesLoading: boolean;
  deliveriesError: { galat: unknown } | null;
  deliveriesNextCursor: string | undefined;
  deliveriesLoadingMore: boolean;
  loadDeliveries: (id: string, cursor?: string) => Promise<void>;
  selectedDeliveryId: number | null;
  setSelectedDeliveryId: React.Dispatch<React.SetStateAction<number | null>>;
  deliveryDetails: WebhookDelivery | null;
  detailsLoading: boolean;
  loadDeliveryDetails: (deliveryId: number) => Promise<void>;
}

export const DrawerPengiriman: React.FC<DrawerPengirimanProps> = ({
  selectedWebhook: wh,
  setSelectedWebhook,
  tujuan,
  aksi,
  deliveries,
  deliveriesLoading,
  deliveriesError,
  deliveriesNextCursor,
  deliveriesLoadingMore,
  loadDeliveries,
  selectedDeliveryId,
  setSelectedDeliveryId,
  deliveryDetails,
  detailsLoading,
  loadDeliveryDetails,
}) => {
  const { t } = useBahasa();
  const varianStatus = (d: WebhookDelivery) =>
    d.status === 'delivered' ? 'success' : d.status === 'failed' || d.status === 'abandoned' ? 'error' : 'warn';
  return (
    <>
      <Drawer
        isOpen={wh !== null}
        onClose={() => setSelectedWebhook(null)}
        title={wh?.name ?? ''}
        subtitle={wh ? t(LABEL_JENIS_WEBHOOK[wh.kind ?? 'generic']) : undefined}
        lebar="lebar"
        footer={aksi}
      >
        {wh && (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-xs">
            <dt className="text-text-muted">{t('webhook.labelStatus')}</dt>
            <dd className="text-text-primary">{wh.enabled ? t('umum.statusAktif') : t('umum.statusNonaktif')}</dd>
            <dt className="text-text-muted">{t('webhook.labelTujuan')}</dt>
            <dd className="text-text-primary font-mono break-all">{tujuan}</dd>
            <dt className="text-text-muted">{t('webhook.langgananPeristiwa')}</dt>
            <dd className="min-w-0">
              {wh.events.length > 0 ? (
                <span className="flex flex-wrap gap-1.5">
                  {/* B-1700: `*` berarti semua event — tampilkan HANYA chip `*`,
                      sembunyikan chip event individual yang redundan. */}
                  {(wh.events.includes('*') ? ['*'] : wh.events).map((ev) => (
                    <span
                      key={ev}
                      className="px-1.5 py-0.5 rounded-md bg-bg-surface-1 border border-border/50 font-mono text-label text-text-secondary"
                    >
                      {ev}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="text-text-primary">{t('webhook.semuaPeristiwa')}</span>
              )}
            </dd>
          </dl>
        )}

        <h3 className="pt-4 border-t border-border/60 text-label font-medium uppercase tracking-wider text-text-muted">
          {t('webhook.pengirimanJudul')}
        </h3>
        {deliveriesLoading ? (
          <p className="text-xs text-text-muted py-6 text-center">{t('webhook.memuatRiwayat')}</p>
        ) : (
          <div className="space-y-4">
            {/* B-452: muatan ULANG gagal saat daftar lama masih ada —
                daftar basi wajib berpenanda kesegaran, bukan tampil
                seolah terkini (pola label data-terakhir Observability). */}
            {deliveries.length > 0 && deliveriesError && (
              <p role="alert" className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3">
                {t('webhook.riwayatBasi', { pesan: getErrorMessage(deliveriesError.galat, t('webhook.gagalMemuatRiwayat')) })}{' '}
                {wh && (
                  <button
                    type="button"
                    onClick={() => void loadDeliveries(wh.id)}
                    className="underline cursor-pointer inline-flex items-center min-h-[44px] sm:min-h-[28px] px-1"
                  >
                    {t('umum.cobaLagi')}
                  </button>
                )}
              </p>
            )}
            {keadaanMuat({
              memuat: deliveriesLoading,
              gagal: deliveriesError != null,
              jumlah: deliveries.length,
            }) === 'gagal' ? (
              // B-415: muatan riwayat gagal — kosong berarti belum
              // terukur, bukan "belum ada riwayat".
              <div className="py-6 text-center space-y-2">
                <p className="text-xs text-text-muted">{t('webhook.riwayatBelumDimuat')}</p>
                {wh && (
                  <Button variant="secondary" size="sm" onClick={() => void loadDeliveries(wh.id)}>
                    {t('umum.cobaLagi')}
                  </Button>
                )}
              </div>
            ) : deliveries.length === 0 ? (
              <p className="text-xs text-text-muted py-6 text-center">{t('webhook.belumAdaRiwayat')}</p>
            ) : (
              <div className="divide-y divide-border/60">
                {deliveries.map(d => (
                  <div key={d.id} className="py-2.5 first:pt-0">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge variant={varianStatus(d)}>{labelStatusPengiriman(d.status)}</Badge>
                        {/* W3-14: nama event sebagai tombol teks —
                            detail pengiriman tercapai keyboard. */}
                        <button
                          type="button"
                          onClick={() => loadDeliveryDetails(d.id)}
                          aria-label={t('webhook.lihatDetailAria', { event: d.event })}
                          className="text-xs text-text-primary font-mono hover:underline underline-offset-2 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent rounded text-left inline-flex items-center min-h-[28px] py-1"
                        >
                          {d.event}
                        </button>
                      </div>
                      <div className="text-label text-text-muted mt-1">
                        {t('webhook.metaPengiriman', { waktu: formatTanggalWaktu(d.created_at), jumlah: d.attempt_count, kode: d.response_status_code || '-' })}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {/* B-1442: riwayat ke-51+ terjangkau lewat kursor backend
                (pola tombol yang sama seperti AuditLogs). */}
            {deliveriesNextCursor && wh && (
              <div className="flex justify-center">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void loadDeliveries(wh.id, deliveriesNextCursor)}
                  isLoading={deliveriesLoadingMore}
                >
                  {t('webhook.muatLebihBanyak')}
                </Button>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Detail satu pengiriman: drawer tingkat kedua (preseden
          PricingDrawer); menutupnya kembali ke riwayat. */}
      <Drawer
        isOpen={selectedDeliveryId !== null}
        onClose={() => setSelectedDeliveryId(null)}
        title={t('webhook.detailJudul')}
        subtitle={deliveryDetails?.event}
        lebar="lebar"
        footer={
          <Button variant="ghost" onClick={() => setSelectedDeliveryId(null)}>
            {t('umum.tutup')}
          </Button>
        }
      >
        <div className="space-y-4 text-xs">
          {detailsLoading ? (
            <p className="text-center text-text-muted py-4">{t('webhook.memuatDetail')}</p>
          ) : deliveryDetails ? (
            <>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5">
                <dt className="text-text-muted">{t('webhook.labelStatus')}</dt>
                <dd><Badge variant={varianStatus(deliveryDetails)}>{labelStatusPengiriman(deliveryDetails.status)}</Badge></dd>
                <dt className="text-text-muted">{t('webhook.labelKodeRespons')}</dt>
                <dd className="text-text-primary font-mono tabular-nums">{deliveryDetails.response_status_code || '-'}</dd>
              </dl>

              <div>
                <h3 className="font-semibold text-text-primary mb-2">{t('webhook.payloadPermintaan')}</h3>
                <pre className="bg-bg-surface-2 border border-border p-3 rounded-nav overflow-x-auto text-label text-text-secondary font-mono whitespace-pre-wrap break-all">
                  {deliveryDetails.payload ? JSON.stringify(deliveryDetails.payload, null, 2) : t('webhook.tidakAdaPayload')}
                </pre>
              </div>
              
              <div>
                <h3 className="font-semibold text-text-primary mb-2">{t('webhook.responsGalat')}</h3>
                {/* B-1014: warna mengikuti keadaan hasil — emerald saat
                    pengiriman berhasil (delivered), merah saat gagal,
                    netral saat masih berjalan; bukan merah statis. */}
                <pre className={`bg-bg-surface-2 border border-border p-3 rounded-nav overflow-x-auto text-label font-mono whitespace-pre-wrap break-all ${deliveryDetails.status === 'delivered' ? 'text-emerald-300' : deliveryDetails.status === 'failed' || deliveryDetails.status === 'abandoned' ? 'text-red-300' : 'text-text-secondary'}`}>
                  {teksIsiDetailPengiriman(deliveryDetails, t)}
                </pre>
              </div>
            </>
          ) : (
            <div className="py-4 text-center space-y-2">
              <p className="text-text-muted">{t('webhook.gagalMemuatDetailSingkat')}</p>
              {selectedDeliveryId !== null && (
                <Button variant="secondary" size="sm" onClick={() => loadDeliveryDetails(selectedDeliveryId)}>
                  {t('umum.cobaLagi')}
                </Button>
              )}
            </div>
          )}
        </div>
      </Drawer>
    </>
  );
};
