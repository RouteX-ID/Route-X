import React from 'react';
import type { Webhook, WebhookDelivery } from '../../types';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Drawer } from '../common/Drawer';
import { Modal } from '../common/Modal';
import { getErrorMessage } from '../../utils/error';
import { keadaanMuat } from '../../lib/keadaanMuat';
import { formatTanggalWaktu } from '../../lib/formatWaktu';
import { labelStatusPengiriman } from '../../lib/labelStatus';
import { teksIsiDetailPengiriman } from '../../lib/webhookForm';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

// B-1904 R7 Webhooks tahap 3: drawer riwayat pengiriman + modal
// detail diekstrak dari pages/Webhooks.tsx — isi JSX pindah utuh,
// handler dan state tetap milik induk, diteruskan sebagai props
// eksplisit dengan nama yang sama seperti closure asalnya.
export interface DrawerPengirimanProps {
  selectedWebhook: Webhook | null;
  setSelectedWebhook: React.Dispatch<React.SetStateAction<Webhook | null>>;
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
  selectedWebhook,
  setSelectedWebhook,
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
  return (
    <>
      {/* Deliveries Drawer */}
      <Drawer
        isOpen={selectedWebhook !== null}
        onClose={() => setSelectedWebhook(null)}
        title={t('webhook.pengirimanJudul')}
        lebar="lebar"
        footer={
          <Button variant="ghost" onClick={() => setSelectedWebhook(null)}>
            {t('umum.tutup')}
          </Button>
        }
      >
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
                {selectedWebhook && (
                  <button
                    type="button"
                    onClick={() => void loadDeliveries(selectedWebhook.id)}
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
                {selectedWebhook && (
                  <Button variant="secondary" size="sm" onClick={() => void loadDeliveries(selectedWebhook.id)}>
                    {t('umum.cobaLagi')}
                  </Button>
                )}
              </div>
            ) : deliveries.length === 0 ? (
              <p className="text-xs text-text-muted py-6 text-center">{t('webhook.belumAdaRiwayat')}</p>
            ) : (
              <div className="space-y-2">
                {deliveries.map(d => (
                  <div key={d.id} className="flex items-center justify-between p-3 bg-bg-surface-2 border border-border rounded-nav">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge variant={d.status === 'delivered' ? 'success' : d.status === 'failed' || d.status === 'abandoned' ? 'error' : 'warn'}>{labelStatusPengiriman(d.status)}</Badge>
                        {/* W3-14: nama event sebagai tombol teks —
                            detail pengiriman tercapai keyboard. */}
                        <button
                          type="button"
                          onClick={() => loadDeliveryDetails(d.id)}
                          aria-label={t('webhook.lihatDetailAria', { event: d.event })}
                          className="text-xs text-text-primary font-mono hover:text-accent-text hover:underline underline-offset-2 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent rounded text-left inline-flex items-center min-h-[28px] py-1"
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
            {deliveriesNextCursor && selectedWebhook && (
              <div className="flex justify-center">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void loadDeliveries(selectedWebhook.id, deliveriesNextCursor)}
                  isLoading={deliveriesLoadingMore}
                >
                  {t('webhook.muatLebihBanyak')}
                </Button>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Delivery Details Modal */}
      <Modal
        isOpen={selectedDeliveryId !== null}
        onClose={() => setSelectedDeliveryId(null)}
        title={t('webhook.detailJudul')}
        maxWidth="lg"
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
              <div className="grid grid-cols-2 gap-4">
                <div className="bg-bg-surface-2 p-3 rounded-nav border border-border">
                  <span className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">{t('webhook.labelStatus')}</span>
                  <Badge variant={deliveryDetails.status === 'delivered' ? 'success' : deliveryDetails.status === 'failed' || deliveryDetails.status === 'abandoned' ? 'error' : 'warn'}>{labelStatusPengiriman(deliveryDetails.status)}</Badge>
                </div>
                <div className="bg-bg-surface-2 p-3 rounded-nav border border-border">
                  <span className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">{t('webhook.labelKodeRespons')}</span>
                  <span className="text-text-primary font-mono">{deliveryDetails.response_status_code || '-'}</span>
                </div>
              </div>
              
              <div>
                <h3 className="font-semibold text-text-primary mb-2">{t('webhook.payloadPermintaan')}</h3>
                <pre className="bg-bg-surface-2 border border-border p-3 rounded-nav overflow-x-auto text-label text-status-info font-mono whitespace-pre-wrap break-all">
                  {deliveryDetails.payload ? JSON.stringify(deliveryDetails.payload, null, 2) : t('webhook.tidakAdaPayload')}
                </pre>
              </div>
              
              <div>
                <h3 className="font-semibold text-text-primary mb-2">{t('webhook.responsGalat')}</h3>
                {/* B-1014: warna mengikuti keadaan hasil — emerald saat
                    pengiriman berhasil (delivered), merah saat gagal,
                    netral saat masih berjalan; bukan merah statis. */}
                <pre className={`bg-bg-surface-2 border border-border p-3 rounded-nav overflow-x-auto text-label font-mono whitespace-pre-wrap break-all ${deliveryDetails.status === 'delivered' ? 'text-emerald-300' : deliveryDetails.status === 'failed' || deliveryDetails.status === 'abandoned' ? 'text-red-300' : 'text-status-info'}`}>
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
      </Modal>
    </>
  );
};
