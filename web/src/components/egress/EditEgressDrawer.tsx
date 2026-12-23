import React, { useRef, useState, useEffect } from 'react';
import { Drawer } from '../common/Drawer';
import { Button } from '../common/Button';
import { GalatField } from '../common/GalatField';
import { Select } from '../common/Select';
import { Checkbox } from '../common/Checkbox';
import { Eye, EyeOff } from 'lucide-react';
import { api } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { usePenjagaPerubahan } from '../../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../../lib/useDaftarkanPemeriksaKotor';
import { useGenerasiLapisan } from '../../lib/useGenerasiLapisan';
import { identitasSesiKini } from '../../lib/identitasSesi';
import {
  kunciPendingOperasi,
  pendingOperasiBerjalan,
  usePendingOperasiModul,
} from '../../lib/pendingOperasiModul';
import type { EgressPool } from '../../types';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { galatTanpaPerubahan, pesanGalatMentah } from '../../utils/error';
import type { HasilMutasiPool } from '../../lib/kesehatanPenyedia';

interface EditEgressFormData {
  name: string;
  description: string;
  kind: string;
  proxy_url: string;
  region: string;
  enabled: boolean;
}

export interface EditEgressDrawerProps {
  pool: EgressPool | null;
  isOpen?: boolean;
  onClose: () => void;
  onSuccess: (
    sesiAsal: string | null,
    poolId: string,
    jalurBerubah: boolean,
    // Ronde 20 temuan 10: edit terkonfirmasi vs galat
    // ambigu yang mungkin terapan di server.
    jenisMutasi?: 'edit' | 'ambiguous',
    hasilMutasi?: HasilMutasiPool,
  ) => void;
}

const INITIAL_EDIT_FORM: EditEgressFormData = {
  name: '',
  description: '',
  kind: 'socks5',
  proxy_url: '',
  region: '',
  enabled: true,
};

export const EditEgressDrawer: React.FC<EditEgressDrawerProps> = ({
  pool,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { toast, confirmModal } = useToast();
  const { t } = useBahasa();
  const isDrawerOpen = isOpen !== undefined ? isOpen : Boolean(pool);
  const [editForm, setEditForm] = useState<EditEgressFormData>(INITIAL_EDIT_FORM);
  const [showProxyUrl, setShowProxyUrl] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Sapuan review Blacksmith PR h-black01#1 ronde 5
  // temuan 4: generasi sesi lapisan — penyelesaian simpan
  // lama tidak menutup lapisan berikutnya dan finally-nya
  // tidak mematikan indikator sesi baru; toast +
  // rekonsiliasi mutasi terkirim tetap berjalan.
  const generasiLapisan = useGenerasiLapisan(
    isDrawerOpen,
    pool?.id,
    () => setIsSubmitting(false),
  );
  // Ronde 6 temuan 2: dedup simpan pool yang sama
  // terpisah dari indikator sesi UI di atas.
  const pendingSimpan = usePendingOperasiModul();
  const kunciSimpanPool = pool
    ? kunciPendingOperasi('simpanPoolEgress', identitasSesiKini(), pool.id)
    : null;
  const simpanPoolBerjalan =
    kunciSimpanPool !== null && pendingSimpan.kunci.has(kunciSimpanPool);
  const poolSedangDihapus =
    pool != null &&
    pendingSimpan.kunci.has(
      kunciPendingOperasi('hapusPool', identitasSesiKini(), pool.id),
    );
  // B-1019: galat validasi klien Nama Pool (satu-satunya field wajib
  // di drawer edit; URL proxy opsional-oleh-rancangan — kosong
  // berarti tidak mengubah URL saat ini). Pola GalatField B-812.
  // PR-I4: galat sebagai boolean, teks dari kamus saat tampil.
  const [galatNama, setGalatNama] = useState(false);

  // B-1053: potret awal form (saat pool dimuat) — pembanding
  // keadaan kotor untuk penjaga tutup di bawah.
  const [potretAwal, setPotretAwal] = useState<EditEgressFormData>(INITIAL_EDIT_FORM);

  // Sapuan ronde 6 temuan 3: inisialisasi sesi edit
  // per ID pool — objek pool baru dari reload daftar
  // (isi identik pun) tidak menginisialisasi ulang
  // draf yang sedang diedit.
  const idDiinisialisasiRef = useRef<string | null>(null);
  useEffect(() => {
    if (!pool || !isDrawerOpen) {
      idDiinisialisasiRef.current = null;
      return;
    }
    if (idDiinisialisasiRef.current === pool.id) return;
    idDiinisialisasiRef.current = pool.id;
    {
      const awal: EditEgressFormData = {
        name: pool.name,
        description: pool.description || '',
        kind: pool.kind || 'socks5',
        proxy_url: '',
        // FE-33 (PR-F6): `pool.region || 'auto'` menimpa region NULL
        // menjadi literal "auto" yang lalu terkirim di payload PUT —
        // menyunting field lain diam-diam menulis "auto" ke kolom
        // yang semula NULL. `?? ''` mempertahankan kosong; backend
        // menyimpan "" sebagai NULL. Petunjuk "auto" lewat placeholder.
        region: pool.region ?? '',
        enabled: pool.enabled,
      };
      setEditForm(awal);
      setPotretAwal(awal);
      setShowProxyUrl(false);
      setGalatNama(false);
    }
  }, [pool, isDrawerOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 di kepala handler.
    if (isSubmitting || simpanPoolBerjalan) return;
    if (!pool) return;
    // Sapuan ronde 6 temuan 6: edit pool yang DELETE-nya
    // berjalan (instance mana pun) tidak diterbitkan.
    if (
      pendingOperasiBerjalan(
        kunciPendingOperasi('hapusPool', identitasSesiKini(), pool.id),
      )
    ) {
      return;
    }

    // B-1019: nama kosong/putih tidak boleh memanggil API.
    if (!editForm.name.trim()) {
      setGalatNama(true);
      toast.error(t('egress.namaPoolWajib'), t('egress.dataTidakLengkap'));
      return;
    }
    setGalatNama(false);
    // Review Blacksmith ronde 2 temuan 1: kekotoran form
    // ditangkap saat submit dimulai — pembeda submit tanpa
    // suntingan (no_changes membuktikan konfigurasi kini
    // sama, bukti probe tetap sah) dari submit nilai baru
    // yang ditolak no_changes (konsol lain sudah menerapkan
    // nilai itu, bukti konfigurasi lama tidak sah lagi).
    // Ronde 17 temuan 3: payload parsial ternormalisasi.
    // Hanya field yang benar-benar berubah dari potret
    // drawer yang dikirim, sehingga edit metadata tidak
    // menimpa perubahan konkuren kind/enabled konsol lain.
    const payload: Partial<EgressPool> & { proxy_url?: string } = {};
    if (editForm.name.trim() !== potretAwal.name.trim()) {
      payload.name = editForm.name.trim();
    }
    if (editForm.description.trim() !== potretAwal.description.trim()) {
      payload.description = editForm.description.trim();
    }
    if (editForm.kind !== potretAwal.kind) payload.kind = editForm.kind;
    if (editForm.region.trim() !== potretAwal.region.trim()) {
      payload.region = editForm.region.trim();
    }
    if (editForm.enabled !== potretAwal.enabled) {
      payload.enabled = editForm.enabled;
    }
    if (editForm.proxy_url.trim()) {
      payload.proxy_url = editForm.proxy_url.trim();
    }
    const formKotorSaatSubmit = Object.keys(payload).length > 0;
    const jalurBerubah =
      payload.kind !== undefined ||
      payload.enabled !== undefined ||
      payload.proxy_url !== undefined;

    const sesiAsalSimpan = identitasSesiKini();
    const poolIdSimpan = pool.id;
    const kunciSimpan = kunciPendingOperasi(
      'simpanPoolEgress',
      sesiAsalSimpan,
      pool.id,
    );
    if (!pendingSimpan.mulai(kunciSimpan)) return;
    setIsSubmitting(true);
    const generasi = generasiLapisan.tangkap();
    try {
      const dto = await api.egress.update(pool.id, payload);
      if (identitasSesiKini() === sesiAsalSimpan) {
        toast.success(t('egress.poolDiperbarui'), t('egress.perubahanDisimpan'));
      }
      // Ronde 21 temuan 6: DTO PUT adalah baseline
      // definisi baru; DTO tak valid jatuh ke ambigu.
      const dtoSah =
        dto &&
        dto.id === poolIdSimpan &&
        typeof dto.kind === 'string' &&
        typeof dto.enabled === 'boolean';
      onSuccess(
        sesiAsalSimpan,
        poolIdSimpan,
        jalurBerubah,
        dtoSah ? 'edit' : 'ambiguous',
        dtoSah
          ? {
              baseline: {
                kind: dto.kind,
                enabled: dto.enabled,
                masked_hint: dto.masked_hint ?? '',
              },
            }
          : {
              ekspektasi: {
                kind: payload.kind ?? potretAwal.kind,
                enabled: payload.enabled ?? potretAwal.enabled,
                masked_hint: payload.proxy_url
                  ? null
                  : (pool.masked_hint ?? ''),
              },
            },
      );
      if (generasiLapisan.masihAktif(generasi) && identitasSesiKini() === sesiAsalSimpan) onClose();
    } catch (err: unknown) {
      const message = pesanGalatMentah(err);
      if (identitasSesiKini() === sesiAsalSimpan) {
        toast.error(t('egress.gagalMemperbaruiPool', { pesan: message }));
      }
      // Sapuan review 6463615657: edit yang gagal bisa
      // terapan di server (respons hilang) — callback induk
      // melabeli panel probe historis permanen + menyegarkan
      // daftar membaca konfigurasi sebenarnya, agar panel
      // konfigurasi lama tidak pulih sebagai bukti kini.
      // Bukan klaim sukses: toast galat tetap, drawer terbuka.
      // Review Blacksmith PR h-black01#1 ronde 1 temuan 3 +
      // ronde 2 temuan 1: 400 no_changes membuktikan
      // permintaan ini tidak menerapkan apa pun, bukan
      // snapshot lokal sama dengan server. Submit tanpa
      // suntingan: konfigurasi kini memang sama, bukti
      // probe tetap sah. Submit nilai baru yang ditolak
      // no_changes: konsol lain sudah menerapkan nilai itu
      // — callback invalidasi + penyegaran daftar tetap
      // berjalan agar bukti lama tidak diklaim bukti
      // konfigurasi baru.
      if (!galatTanpaPerubahan(err) || formKotorSaatSubmit) {
        onSuccess(sesiAsalSimpan, poolIdSimpan, jalurBerubah, 'ambiguous', {
          ekspektasi: {
            kind: payload.kind ?? potretAwal.kind,
            enabled: payload.enabled ?? potretAwal.enabled,
            masked_hint: payload.proxy_url
              ? null
              : (pool.masked_hint ?? ''),
          },
        });
      }
    } finally {
      pendingSimpan.selesai(kunciSimpan);
      if (generasiLapisan.masihAktif(generasi)) setIsSubmitting(false);
    }
  };

  // B-1053: tutup saat form berbeda dari potret awalnya wajib
  // konfirmasi buang lewat penjaga bersama.
  const formKotor = JSON.stringify(editForm) !== JSON.stringify(potretAwal);
  const mintaTutup = usePenjagaPerubahan(confirmModal, formKotor);
  // B-1234 (Putaran #27): daftarkan kekotoran ke penjaga navigasi
  // global selama drawer terbuka — penahan hashchange/navigate
  // App ikut menahan draf ini, bukan hanya penjaga tutup lokal.
  useDaftarkanPemeriksaKotor(isDrawerOpen, formKotor);
  const handleClose = () => {
    void mintaTutup(onClose);
  };

  return (
    <Drawer
      isOpen={isDrawerOpen}
      onClose={handleClose}
      title={t('egress.ubahPoolJudul')}
      footer={
        <>
          <Button variant="ghost" onClick={handleClose} disabled={isSubmitting || simpanPoolBerjalan}>
            {t('umum.batal')}
          </Button>
          <Button variant="primary" type="submit" form="edit-egress-form" isLoading={isSubmitting || simpanPoolBerjalan} disabled={poolSedangDihapus}>
            {t('egress.simpanPerubahan')}
          </Button>
        </>
      }
    >
      <form id="edit-egress-form" noValidate onSubmit={handleSubmit}>
        <fieldset disabled={isSubmitting} className="min-w-0 border-0 p-0 m-0 space-y-4 text-xs">
        <div>
          <label htmlFor="edit-egress-name" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">{t('egress.namaPool')}</label>
          <input
            id="edit-egress-name"
            type="text"
            required
            value={editForm.name}
            onChange={(e) => {
              setEditForm({ ...editForm, name: e.target.value });
              if (galatNama) setGalatNama(false);
            }}
            aria-invalid={galatNama ? true : undefined}
            aria-describedby={galatNama ? 'edit-egress-name-galat' : undefined}
            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
          />
          {galatNama && (
            <GalatField id="edit-egress-name-galat" className="text-label text-status-error mt-1.5">
              {t('egress.namaPoolWajib')}
            </GalatField>
          )}
        </div>
        <div>
          <label htmlFor="edit-egress-description" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">{t('egress.deskripsiLabel')}</label>
          <input
            id="edit-egress-description"
            type="text"
            placeholder={t('egress.deskripsiPlaceholder')}
            value={editForm.description}
            onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
          />
        </div>
        <Select
          disabled={isSubmitting}
          id="edit-egress-kind"
          label={t('egress.protokolProxy')}
          value={editForm.kind}
          onChange={(val) => setEditForm({ ...editForm, kind: val })}
          options={[
            { value: 'socks5', label: t('egress.labelProtokol', { protokol: 'SOCKS5' }), description: t('egress.socks5Deskripsi') },
            { value: 'http', label: t('egress.labelProtokol', { protokol: 'HTTP' }), description: t('egress.httpDeskripsi') },
            { value: 'https', label: t('egress.labelProtokol', { protokol: 'HTTPS' }), description: t('egress.httpsDeskripsi') },
          ]}
        />
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="edit-egress-proxy-url" className="text-label font-medium uppercase tracking-wider text-text-muted">
              {t('egress.gantiProxyUrl')}
            </label>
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
            id="edit-egress-proxy-url"
            type={showProxyUrl ? 'text' : 'password'}
            autoComplete="off"
            placeholder={t('egress.kosongkanBilaTidakDiubah')}
            value={editForm.proxy_url}
            onChange={(e) => setEditForm({ ...editForm, proxy_url: e.target.value })}
            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono placeholder:text-text-muted focus:outline-none focus:border-accent"
          />
        </div>
        <div>
          <label htmlFor="edit-egress-region" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">{t('egress.wilayahRegion')}</label>
          <input
            id="edit-egress-region"
            type="text"
            placeholder="auto"
            value={editForm.region}
            onChange={(e) => setEditForm({ ...editForm, region: e.target.value })}
            className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
          />
        </div>
        <div className="pt-2">
          <Checkbox
            id="editPoolEnabled"
            checked={editForm.enabled}
            onChange={(e) => setEditForm({ ...editForm, enabled: e.target.checked })}
            label={t('egress.aktifkanPool')}
          />
        </div>
        </fieldset>
      </form>
    </Drawer>
  );
};
