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
import { useGenerasiLapisan } from '../../lib/useGenerasiLapisan';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { pesanGalatMentah } from '../../utils/error';
import { identitasSesiKini } from '../../lib/identitasSesi';
import {
  kunciPendingOperasi,
  usePendingOperasiModul,
} from '../../lib/pendingOperasiModul';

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
  onSuccess: (sesiAsal?: string | null) => void;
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
  const { t } = useBahasa();
  const [formData, setFormData] = useState<CreateEgressFormData>(INITIAL_FORM);
  const [showProxyUrl, setShowProxyUrl] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Sapuan review Blacksmith PR h-black01#1 ronde 5
  // temuan 4: generasi sesi lapisan — penyelesaian simpan
  // lama tidak menutup lapisan berikutnya dan finally-nya
  // tidak mematikan indikator sesi baru; toast +
  // rekonsiliasi mutasi terkirim tetap berjalan.
  const generasiLapisan = useGenerasiLapisan(isOpen, null, () =>
    setIsSubmitting(false),
  );
  const pendingBuat = usePendingOperasiModul();
  // B-1019: galat validasi klien per-field wajib (pola GalatField
  // B-812, sejajar CloudProvisionDrawer di folder yang sama) — dulu
  // form noValidate ini tanpa satu pun pemeriksaan, jadi submit
  // kosong memanggil API dengan name/proxy_url kosong.
  // PR-I4: galat sebagai boolean, teks dari kamus saat tampil.
  const [galatNama, setGalatNama] = useState(false);
  const [galatProxyUrl, setGalatProxyUrl] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setFormData(INITIAL_FORM);
      setShowProxyUrl(false);
      setGalatNama(false);
      setGalatProxyUrl(false);
    }
  }, [isOpen]);

  // Ronde 8 temuan 10 (sapuan): POST buat identik dari
  // sesi drawer sebelumnya masih berjalan — Simpan
  // nonaktif + alasannya tampil; draf tetap bisa
  // disunting (identitas nonrahasia yang sama dengan
  // kunci handler).
  const buatIdentikBerjalan =
    !isSubmitting &&
    formData.name.trim() !== '' &&
    pendingBuat.kunci.has(
      kunciPendingOperasi(
        'buatPoolEgress',
        identitasSesiKini(),
        formData.name.trim(),
        formData.kind,
        formData.region.trim(),
      ),
    );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 di kepala handler.
    if (isSubmitting) return;
    // B-1019: field wajib divalidasi di klien lebih dulu — submit
    // tidak sah TIDAK memanggil API sama sekali.
    const namaKosong = !formData.name.trim();
    const proxyKosong = !formData.proxy_url.trim();
    setGalatNama(namaKosong);
    setGalatProxyUrl(proxyKosong);
    if (namaKosong || proxyKosong) {
      toast.error(t('egress.periksaKolomWajib'), t('egress.dataTidakLengkap'));
      return;
    }
    // Ronde 7 temuan 6: dedup POST buat identik di
    // registry modul per identitas nonrahasia
    // (nama+protokol+region; URL proksi rahasia tidak
    // masuk kunci) — Batal + buka lagi tidak
    // menerbitkan POST kedua selagi yang pertama
    // berjalan.
    const sesiAsalBuat = identitasSesiKini();
    const kunciBuat = kunciPendingOperasi(
      'buatPoolEgress',
      sesiAsalBuat,
      formData.name.trim(),
      formData.kind,
      formData.region.trim(),
    );
    if (!pendingBuat.mulai(kunciBuat)) {
      toast.warn(t('egress.operasiSedangBerjalan'));
      return;
    }
    setIsSubmitting(true);
    const generasi = generasiLapisan.tangkap();
    try {
      try {
        // Ronde 12 temuan 9 (sapuan): payload trim sama
        // dengan yang divalidasi/didedup.
        await api.egress.create({
          ...formData,
          name: formData.name.trim(),
          description: formData.description.trim(),
          proxy_url: formData.proxy_url.trim(),
          region: formData.region.trim(),
        });
      } finally {
        pendingBuat.selesai(kunciBuat);
      }
      if (identitasSesiKini() === sesiAsalBuat) {
        toast.success(t('egress.poolDitambahkan'), t('egress.egressDibuat'));
      }
      onSuccess(sesiAsalBuat);
      if (generasiLapisan.masihAktif(generasi) && identitasSesiKini() === sesiAsalBuat) {
        setFormData(INITIAL_FORM);
        onClose();
      }
    } catch (err: unknown) {
      const message = pesanGalatMentah(err);
      if (identitasSesiKini() === sesiAsalBuat) {
        toast.error(t('egress.gagalMembuatPool', { pesan: message }));
      }
      // Sapuan review 6463615657: buat pool yang gagal bisa
      // terapan di server (respons hilang) — daftar disegarkan
      // lewat callback induk membaca keadaan sebenarnya.
      // Ini bukan klaim sukses: toast galat di atas tetap dan
      // drawer tetap terbuka untuk percobaan operator.
      onSuccess(sesiAsalBuat);
    } finally {
      if (generasiLapisan.masihAktif(generasi)) setIsSubmitting(false);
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
      setGalatNama(false);
      setGalatProxyUrl(false);
      onClose();
    });
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={handleClose}
      title={t('egress.tambahPoolJudul')}
      footer={
        <>
          {buatIdentikBerjalan && (
            <p role="status" className="text-label text-text-muted mr-auto">
              {t('egress.operasiSedangBerjalan')}
            </p>
          )}
          <Button variant="ghost" onClick={handleClose} disabled={isSubmitting}>
            {t('umum.batal')}
          </Button>
          <Button variant="primary" type="submit" form="create-egress-form" isLoading={isSubmitting} disabled={buatIdentikBerjalan}>
            {t('egress.simpanPool')}
          </Button>
        </>
      }
    >
      <form id="create-egress-form" noValidate onSubmit={handleSubmit}>
        <fieldset disabled={isSubmitting} className="min-w-0 border-0 p-0 m-0 space-y-4 text-xs">
        <div>
          <label htmlFor="create-egress-name" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">{t('egress.namaPool')}</label>
          <input
            id="create-egress-name"
            type="text"
            required
            placeholder={t('egress.namaPoolPlaceholder')}
            value={formData.name}
            onChange={(e) => {
              setFormData({ ...formData, name: e.target.value });
              if (galatNama) setGalatNama(false);
            }}
            aria-invalid={galatNama ? true : undefined}
            aria-describedby={galatNama ? 'create-egress-name-galat' : undefined}
            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
          />
          {galatNama && (
            <GalatField id="create-egress-name-galat" className="text-label text-status-error mt-1.5">
              {t('egress.namaPoolWajib')}
            </GalatField>
          )}
        </div>
        <div>
          <label htmlFor="create-egress-description" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">{t('egress.deskripsiLabel')}</label>
          <input
            id="create-egress-description"
            type="text"
            placeholder={t('egress.deskripsiPlaceholder')}
            value={formData.description}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
          />
        </div>
        <Select
          disabled={isSubmitting}
          id="create-egress-kind"
          label={t('egress.protokolProxy')}
          value={formData.kind}
          onChange={(val) => setFormData({ ...formData, kind: val })}
          options={[
            { value: 'socks5', label: t('egress.labelProtokol', { protokol: 'SOCKS5' }), description: t('egress.socks5Deskripsi') },
            { value: 'http', label: t('egress.labelProtokol', { protokol: 'HTTP' }), description: t('egress.httpDeskripsi') },
            { value: 'https', label: t('egress.labelProtokol', { protokol: 'HTTPS' }), description: t('egress.httpsDeskripsi') },
          ]}
        />
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="create-egress-proxy-url" className="text-label font-medium uppercase tracking-wider text-text-muted">{t('egress.proxyUrlLengkap')}</label>
            <button
              type="button"
              onClick={() => setShowProxyUrl(!showProxyUrl)}
              aria-pressed={showProxyUrl}
              className="text-label text-text-muted hover:text-white flex items-center gap-1 min-h-[44px] sm:min-h-[28px] px-1 -my-2 sm:-my-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
            >
              {showProxyUrl ? (
                <>
                  <EyeOff className="w-3 h-3" aria-hidden="true" />
                  <span>{t('egress.sembunyikan')}</span>
                </>
              ) : (
                <>
                  <Eye className="w-3 h-3" aria-hidden="true" />
                  <span>{t('egress.tampilkan')}</span>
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
              if (galatProxyUrl) setGalatProxyUrl(false);
            }}
            aria-invalid={galatProxyUrl ? true : undefined}
            aria-describedby={galatProxyUrl ? 'create-egress-proxy-url-galat' : undefined}
            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
          />
          {galatProxyUrl && (
            <GalatField id="create-egress-proxy-url-galat" className="text-label text-status-error mt-1.5">
              {t('egress.proxyUrlWajib')}
            </GalatField>
          )}
        </div>
        <div>
          <label htmlFor="create-egress-region" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">{t('egress.wilayahRegion')}</label>
          <input
            id="create-egress-region"
            type="text"
            placeholder="auto / ap-southeast-1"
            value={formData.region}
            onChange={(e) => setFormData({ ...formData, region: e.target.value })}
            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
          />
        </div>
        </fieldset>
      </form>
    </Drawer>
  );
};
