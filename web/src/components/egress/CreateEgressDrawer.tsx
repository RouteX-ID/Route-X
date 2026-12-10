import React, { useState, useEffect } from 'react';
import { Drawer } from '../common/Drawer';
import { Button } from '../common/Button';
import { GalatField } from '../common/GalatField';
import { Select } from '../common/Select';
import { Eye, EyeOff } from 'lucide-react';
import { api } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { usePenjagaPerubahan } from '../../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../../lib/useDaftarkanPemeriksaKotor';

interface CreateEgressFormData {
  name: string;
  description: string;
  kind: string;
  proxy_url: string;
  region: string;
}

export interface CreateEgressDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

const INITIAL_FORM: CreateEgressFormData = {
  name: '',
  description: '',
  kind: 'socks5',
  proxy_url: '',
  region: 'auto',
};

export const CreateEgressDrawer: React.FC<CreateEgressDrawerProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { toast, confirmModal } = useToast();
  const [formData, setFormData] = useState<CreateEgressFormData>(INITIAL_FORM);
  const [showProxyUrl, setShowProxyUrl] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // B-1019: galat validasi klien per-field wajib (pola GalatField
  // B-812, sejajar CloudProvisionDrawer di folder yang sama) — dulu
  // form noValidate ini tanpa satu pun pemeriksaan, jadi submit
  // kosong memanggil API dengan name/proxy_url kosong.
  const [galatNama, setGalatNama] = useState<string | null>(null);
  const [galatProxyUrl, setGalatProxyUrl] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setFormData(INITIAL_FORM);
      setShowProxyUrl(false);
      setGalatNama(null);
      setGalatProxyUrl(null);
    }
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 di kepala handler.
    if (isSubmitting) return;
    // B-1019: field wajib divalidasi di klien lebih dulu — submit
    // tidak sah TIDAK memanggil API sama sekali.
    const namaKosong = !formData.name.trim();
    const proxyKosong = !formData.proxy_url.trim();
    setGalatNama(namaKosong ? 'Nama pool wajib diisi.' : null);
    setGalatProxyUrl(proxyKosong ? 'Proxy URL wajib diisi.' : null);
    if (namaKosong || proxyKosong) {
      toast.error('Periksa kembali kolom wajib yang belum terisi.', 'Data Egress Tidak Lengkap');
      return;
    }
    setIsSubmitting(true);
    try {
      await api.egress.create(formData);
      toast.success('Pool proxy egress baru berhasil ditambahkan.', 'Egress Dibuat');
      setFormData(INITIAL_FORM);
      onSuccess();
      onClose();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      toast.error('Gagal membuat pool egress: ' + message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // B-1053 (Putaran #19 K-12): penjaga perubahan belum tersimpan —
  // versi lama handleClose mereset form SEKETIKA sehingga Esc/klik
  // luar/Batal membuang isian senyap. Kini tutup saat form kotor
  // wajib konfirmasi buang lewat penjaga bersama; reset hanya
  // terjadi sesudah operator menyetujui pembuangan.
  const formKotor = JSON.stringify(formData) !== JSON.stringify(INITIAL_FORM);
  const mintaTutup = usePenjagaPerubahan(confirmModal, formKotor);
  // B-1234 (Putaran #27): daftarkan kekotoran ke penjaga navigasi
  // global selama drawer terbuka — penahan hashchange/navigate
  // App ikut menahan draf ini, bukan hanya penjaga tutup lokal.
  useDaftarkanPemeriksaKotor(isOpen, formKotor);
  const handleClose = () => {
    void mintaTutup(() => {
      setFormData(INITIAL_FORM);
      setShowProxyUrl(false);
      setGalatNama(null);
      setGalatProxyUrl(null);
      onClose();
    });
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={handleClose}
      title="Tambah Pool Proxy Egress"
      footer={
        <>
          <Button variant="ghost" onClick={handleClose} disabled={isSubmitting}>
            Batal
          </Button>
          <Button variant="primary" type="submit" form="create-egress-form" isLoading={isSubmitting}>
            Simpan Pool Egress
          </Button>
        </>
      }
    >
      <form id="create-egress-form" noValidate onSubmit={handleSubmit} className="space-y-4 text-xs">
        <div>
          <label htmlFor="create-egress-name" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">Nama Pool *</label>
          <input
            id="create-egress-name"
            type="text"
            required
            placeholder="residential-sg-1 atau my-proxy"
            value={formData.name}
            onChange={(e) => {
              setFormData({ ...formData, name: e.target.value });
              if (galatNama) setGalatNama(null);
            }}
            aria-invalid={galatNama ? true : undefined}
            aria-describedby={galatNama ? 'create-egress-name-galat' : undefined}
            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
          />
          {galatNama && (
            <GalatField id="create-egress-name-galat" className="text-[11px] text-status-error mt-1.5">
              {galatNama}
            </GalatField>
          )}
        </div>
        <div>
          <label htmlFor="create-egress-description" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">Deskripsi</label>
          <input
            id="create-egress-description"
            type="text"
            placeholder="Catatan bebas untuk pool ini (opsional)"
            value={formData.description}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
          />
        </div>
        <Select
          id="create-egress-kind"
          label="Protokol Proxy"
          value={formData.kind}
          onChange={(val) => setFormData({ ...formData, kind: val })}
          options={[
            { value: 'socks5', label: 'SOCKS5 Proxy', description: 'Protokol soket mentah tcp/udp dengan transpor siluman' },
            { value: 'http', label: 'HTTP Proxy', description: 'Penerus proksi http standar' },
            { value: 'https', label: 'HTTPS Proxy', description: 'Http proxy terenkripsi TLS' },
          ]}
        />
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="create-egress-proxy-url" className="text-[11px] font-medium uppercase tracking-wider text-text-muted">Proxy URL Lengkap *</label>
            <button
              type="button"
              onClick={() => setShowProxyUrl(!showProxyUrl)}
              aria-pressed={showProxyUrl}
              className="text-[11px] text-text-muted hover:text-white flex items-center gap-1 min-h-[44px] sm:min-h-[28px] px-1 -my-2 sm:-my-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
            >
              {showProxyUrl ? (
                <>
                  <EyeOff className="w-3 h-3" aria-hidden="true" />
                  <span>Sembunyikan</span>
                </>
              ) : (
                <>
                  <Eye className="w-3 h-3" aria-hidden="true" />
                  <span>Tampilkan</span>
                </>
              )}
            </button>
          </div>
          <input
            id="create-egress-proxy-url"
            type={showProxyUrl ? 'text' : 'password'}
            required
            autoComplete="off"
            placeholder="socks5://user:pass@host:1080"
            value={formData.proxy_url}
            onChange={(e) => {
              setFormData({ ...formData, proxy_url: e.target.value });
              if (galatProxyUrl) setGalatProxyUrl(null);
            }}
            aria-invalid={galatProxyUrl ? true : undefined}
            aria-describedby={galatProxyUrl ? 'create-egress-proxy-url-galat' : undefined}
            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
          />
          {galatProxyUrl && (
            <GalatField id="create-egress-proxy-url-galat" className="text-[11px] text-status-error mt-1.5">
              {galatProxyUrl}
            </GalatField>
          )}
        </div>
        <div>
          <label htmlFor="create-egress-region" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5">Wilayah (Region)</label>
          <input
            id="create-egress-region"
            type="text"
            placeholder="auto / ap-southeast-1"
            value={formData.region}
            onChange={(e) => setFormData({ ...formData, region: e.target.value })}
            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
          />
        </div>
      </form>
    </Drawer>
  );
};
