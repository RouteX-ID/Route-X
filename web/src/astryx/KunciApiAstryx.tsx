// Halaman Kunci API Astryx (Sprint 1 penuh): cermin APIKeys
// klasik di atas API yang sama — daftar kunci (listAll),
// pembuatan lewat Dialog (nama, pemilik opsional, scope
// inference/models:read, batas RPM + permintaan harian),
// penampilan kunci mentah SEKALI sesudah dibuat/diputar
// (field raw_key), ubah dasar lewat Dialog (PUT tri-state
// api.apiKeys.update hanya field yang berubah; status
// aktif/nonaktif lewat api.apiKeys.toggle karena handler
// update backend tidak menerima field enabled; cakupan
// model/penyedia lewat setAllowed/getAllowed), dan cabut
// permanen lewat KonfirmasiHapus (DELETE).
//
// Status tampil diturunkan dari DTO seperti halaman Client
// B-1640: status tersimpan active|disabled|revoked, dan
// "Kedaluwarsa" adalah turunan dari expires_at lampau.
// Kegagalan sumber sekunder (pengguna/model/penyedia)
// dinyatakan per sumber, bukan ditelan.
import { useCallback, useEffect, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { api, ApiError } from '../api/client';
import { formatAngka } from '../lib/formatToken';
import { formatTanggalWaktu } from '../lib/formatWaktu';
import { copyTextToClipboard } from '../utils/clipboard';
import type { APIKey, Model, Provider, User } from '../types';
import { KonfirmasiHapus, useBeritahu, TabelData } from './bantuan';

type StatusKunci = 'Aktif' | 'Nonaktif' | 'Dicabut' | 'Kedaluwarsa';

const statusKunci = (k: APIKey): StatusKunci => {
  if (k.status === 'revoked' || k.revoked_at) return 'Dicabut';
  if (k.expires_at && new Date(k.expires_at).getTime() <= Date.now()) return 'Kedaluwarsa';
  if (!k.enabled || k.status === 'disabled') return 'Nonaktif';
  return 'Aktif';
};

const varianStatus = (s: StatusKunci): 'success' | 'warning' | 'error' | 'neutral' => {
  if (s === 'Aktif') return 'success';
  if (s === 'Kedaluwarsa') return 'warning';
  if (s === 'Dicabut') return 'error';
  return 'neutral';
};

// Ringkasan batas satu baris (pola ringkasanBatas Client
// B-1640): hanya batas yang terisi yang disebut; tanpa satu
// pun batas → "Tanpa batas".
const ringkasanBatas = (k: APIKey): string => {
  const bagian: string[] = [];
  if (k.rate_limit_rps) bagian.push(`RPS ${formatAngka(k.rate_limit_rps)}`);
  if (k.rate_limit_rpm) bagian.push(`RPM ${formatAngka(k.rate_limit_rpm)}`);
  if (k.rate_limit_tpm) bagian.push(`TPM ${formatAngka(k.rate_limit_tpm)}`);
  if (k.daily_request_limit) bagian.push(`${formatAngka(k.daily_request_limit)} req/hari`);
  if (k.monthly_request_limit) bagian.push(`${formatAngka(k.monthly_request_limit)} req/bulan`);
  if (k.daily_token_limit) bagian.push(`${formatAngka(k.daily_token_limit)} token/hari`);
  if (k.monthly_token_limit) bagian.push(`${formatAngka(k.monthly_token_limit)} token/bulan`);
  return bagian.length > 0 ? bagian.join(' · ') : 'Tanpa batas';
};

const pesanDari = (err: unknown): string =>
  err instanceof ApiError || err instanceof Error ? err.message : String(err);

// Angka formulir: null dan 0 sama-sama berarti "kosong"
// (NumberInput yang dikosongkan dapat melaporkan 0/NaN).
const angkaAtauNull = (v: number | null | undefined): number | null =>
  v !== null && v !== undefined && Number.isFinite(v) && v > 0 ? v : null;

interface RencanaKonfirmasi {
  judul: string;
  isi: string;
  label: string;
  aksi: () => Promise<void>;
}

// Potret + formulir ubah: satu bentuk untuk keduanya agar
// perbandingan "field berubah" lurus (pola B-1640 Client).
interface FormUbah {
  nama: string;
  aktif: boolean;
  rps: number | null;
  rpm: number | null;
  tpm: number | null;
  reqHarian: number | null;
  reqBulanan: number | null;
  tokenHarian: number | null;
  tokenBulanan: number | null;
  ip: string;
  kedaluwarsa: string;
  models: string[];
  providers: string[];
}

const formUbahDariKunci = (k: APIKey): FormUbah => ({
  nama: k.name,
  aktif: k.enabled,
  rps: angkaAtauNull(k.rate_limit_rps),
  rpm: angkaAtauNull(k.rate_limit_rpm),
  tpm: angkaAtauNull(k.rate_limit_tpm),
  reqHarian: angkaAtauNull(k.daily_request_limit),
  reqBulanan: angkaAtauNull(k.monthly_request_limit),
  tokenHarian: angkaAtauNull(k.daily_token_limit),
  tokenBulanan: angkaAtauNull(k.monthly_token_limit),
  ip: (k.ip_allowlist || []).join('\n'),
  // Isian kedaluwarsa memakai 16 karakter pertama ISO (tanpa
  // zona) seperti Client klasik; simpan dikonversi ulang ke
  // RFC3339 lewat toISOString.
  kedaluwarsa: k.expires_at ? k.expires_at.slice(0, 16) : '',
  models: k.allowed_models || k.model_ids || [],
  providers: k.allowed_providers || k.provider_ids || [],
});

const uraiIp = (teks: string): string[] =>
  teks
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .sort();

export function KunciApiAstryx() {
  const beritahu = useBeritahu();
  const [kunci, setKunci] = useState<APIKey[]>([]);
  const [pengguna, setPengguna] = useState<User[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [galatKunci, setGalatKunci] = useState<string | null>(null);
  const [sumberGagal, setSumberGagal] = useState<string[]>([]);
  const [terpotong, setTerpotong] = useState(false);

  // Dialog buat kunci.
  const [buatTerbuka, setBuatTerbuka] = useState(false);
  const [buatNama, setBuatNama] = useState('');
  const [buatPemilik, setBuatPemilik] = useState('');
  const [buatInference, setBuatInference] = useState(true);
  const [buatModelsRead, setBuatModelsRead] = useState(false);
  const [buatRpm, setBuatRpm] = useState<number | null>(null);
  const [buatReqHarian, setBuatReqHarian] = useState<number | null>(null);
  const [membuat, setMembuat] = useState(false);

  // Kunci mentah yang ditampilkan sekali (buat/putar).
  const [kunciMentah, setKunciMentah] = useState<string | null>(null);

  // Dialog ubah kunci.
  const [kunciUbah, setKunciUbah] = useState<APIKey | null>(null);
  const [formUbah, setFormUbah] = useState<FormUbah | null>(null);
  const [potretUbah, setPotretUbah] = useState<FormUbah | null>(null);
  const [cakupanGagal, setCakupanGagal] = useState<string | null>(null);
  const [menyimpanUbah, setMenyimpanUbah] = useState(false);

  // Konfirmasi destruktif bersama (cabut & putar).
  const [konfirmasi, setKonfirmasi] = useState<RencanaKonfirmasi | null>(null);
  const [konfirmasiSibuk, setKonfirmasiSibuk] = useState(false);

  const muat = useCallback(async () => {
    setMemuat(true);
    const [kRes, uRes, mRes, pRes] = await Promise.allSettled([
      api.apiKeys.listAll(),
      api.users.listAll(),
      api.models.listAll(),
      api.providers.listAll(),
    ]);
    if (kRes.status === 'fulfilled') {
      setKunci(kRes.value.items || []);
      setGalatKunci(null);
      setTerpotong(!!kRes.value.terpotong);
    } else {
      setGalatKunci(pesanDari(kRes.reason));
    }
    const gagal: string[] = [];
    if (uRes.status === 'fulfilled') setPengguna(uRes.value.items || []);
    else gagal.push('pengguna');
    if (mRes.status === 'fulfilled') setModels(mRes.value.items || []);
    else gagal.push('model');
    if (pRes.status === 'fulfilled') setProviders(pRes.value.items || []);
    else gagal.push('penyedia');
    setSumberGagal(gagal);
    setMemuat(false);
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  const namaPemilik = (k: APIKey): string => {
    if (!k.owner_user_id) return 'Tanpa Pemilik';
    const u = pengguna.find((x) => x.id === k.owner_user_id);
    return u ? u.display_name || u.email : 'Tanpa Pemilik';
  };

  const jalankanKonfirmasi = async () => {
    if (!konfirmasi || konfirmasiSibuk) return;
    setKonfirmasiSibuk(true);
    try {
      await konfirmasi.aksi();
      setKonfirmasi(null);
    } finally {
      setKonfirmasiSibuk(false);
    }
  };

  // ---------- Buat kunci ----------
  const bukaBuat = () => {
    setBuatNama('');
    setBuatPemilik('');
    setBuatInference(true);
    setBuatModelsRead(false);
    setBuatRpm(null);
    setBuatReqHarian(null);
    setBuatTerbuka(true);
  };

  const simpanBuat = async () => {
    if (membuat) return;
    const nama = buatNama.trim();
    if (!nama) {
      beritahu('Nama kunci wajib diisi.', 'error');
      return;
    }
    const scopes: string[] = [];
    if (buatInference) scopes.push('inference');
    if (buatModelsRead) scopes.push('models:read');
    if (scopes.length === 0) {
      beritahu('Pilih minimal satu scope akses (inference atau models:read).', 'error');
      return;
    }
    setMembuat(true);
    try {
      const res = await api.apiKeys.create({
        name: nama,
        owner_user_id: buatPemilik || undefined,
        scopes,
        rate_limit_rpm: angkaAtauNull(buatRpm) ?? undefined,
        daily_request_limit: angkaAtauNull(buatReqHarian) ?? undefined,
        model_ids: [],
        provider_ids: [],
      });
      setBuatTerbuka(false);
      beritahu(`Kunci API "${nama}" berhasil dibuat.`);
      setKunciMentah(res.raw_key || null);
      void muat();
    } catch (err) {
      beritahu('Gagal membuat kunci API: ' + pesanDari(err), 'error');
    } finally {
      setMembuat(false);
    }
  };

  // ---------- Putar & cabut ----------
  const mintaPutar = (k: APIKey) => {
    setKonfirmasi({
      judul: 'Putar Kunci API?',
      isi: `Kunci "${k.name}" akan diputar — kunci lama langsung tidak berlaku dan kunci baru akan diterbitkan seketika.`,
      label: 'Ya, Putar Kunci',
      aksi: async () => {
        try {
          const res = await api.apiKeys.rotate(k.id);
          beritahu('Kunci API berhasil diputar.');
          setKunciMentah(res.raw_key || null);
          void muat();
        } catch (err) {
          beritahu('Gagal memutar kunci: ' + pesanDari(err), 'error');
        }
      },
    });
  };

  const mintaCabut = (k: APIKey) => {
    setKonfirmasi({
      judul: 'Cabut Kunci API Permanen?',
      isi: `Cabut kunci "${k.name}" secara permanen? Tindakan ini tidak bisa dibatalkan: seluruh klien dan skrip yang memakainya akan langsung ditolak, dan kunci tidak bisa dipulihkan. Riwayat permintaan milik kunci ini tetap tersimpan. Untuk mematikan sementara tanpa mencabut, gunakan Ubah lalu nonaktifkan.`,
      label: 'Ya, Cabut Permanen',
      aksi: async () => {
        try {
          await api.apiKeys.remove(k.id);
          beritahu(`Kunci API "${k.name}" berhasil dicabut secara permanen.`);
          void muat();
        } catch (err) {
          beritahu('Gagal mencabut kunci: ' + pesanDari(err), 'error');
        }
      },
    });
  };

  // ---------- Ubah kunci ----------
  const bukaUbah = async (k: APIKey) => {
    const awal = formUbahDariKunci(k);
    setKunciUbah(k);
    setFormUbah(awal);
    setPotretUbah(awal);
    setCakupanGagal(null);
    try {
      // Cakupan tersimpan dibaca dari server (getAllowed),
      // bukan hanya dari DTO daftar — pola B-445 klasik:
      // kegagalannya adalah keadaan galat tersendiri dan
      // menggerbang simpan cakupan, bukan daftar kosong senyap.
      const res = await api.apiKeys.getAllowed(k.id);
      const termuat: FormUbah = {
        ...awal,
        models: res.model_ids || [],
        providers: res.provider_ids || [],
      };
      setFormUbah(termuat);
      setPotretUbah(termuat);
    } catch (err) {
      setCakupanGagal(pesanDari(err));
    }
  };

  const tutupUbah = () => {
    setKunciUbah(null);
    setFormUbah(null);
    setPotretUbah(null);
    setCakupanGagal(null);
  };

  const simpanUbah = async () => {
    if (!kunciUbah || !formUbah || !potretUbah || menyimpanUbah) return;
    const nama = formUbah.nama.trim();
    if (!nama) {
      beritahu('Nama kunci wajib diisi.', 'error');
      return;
    }
    // Muatan tri-state: hanya field yang berubah dari potret.
    // Angka yang dikosongkan dikirim null (Clear di backend);
    // angka terisi wajib > 0 (backend menolak <= 0).
    const muatan: Record<string, unknown> = {};
    if (nama !== potretUbah.nama) muatan.name = nama;
    const angka = (
      kini: number | null,
      potret: number | null,
      kolom: string,
    ) => {
      const k = angkaAtauNull(kini);
      if (k === potret) return;
      muatan[kolom] = k;
    };
    angka(formUbah.rps, potretUbah.rps, 'rate_limit_rps');
    angka(formUbah.rpm, potretUbah.rpm, 'rate_limit_rpm');
    angka(formUbah.tpm, potretUbah.tpm, 'rate_limit_tpm');
    angka(formUbah.reqHarian, potretUbah.reqHarian, 'daily_request_limit');
    angka(formUbah.reqBulanan, potretUbah.reqBulanan, 'monthly_request_limit');
    angka(formUbah.tokenHarian, potretUbah.tokenHarian, 'daily_token_limit');
    angka(formUbah.tokenBulanan, potretUbah.tokenBulanan, 'monthly_token_limit');
    const ipKini = uraiIp(formUbah.ip);
    if (ipKini.join('\n') !== uraiIp(potretUbah.ip).join('\n')) {
      muatan.ip_allowlist = ipKini;
    }
    if (formUbah.kedaluwarsa !== potretUbah.kedaluwarsa) {
      if (!formUbah.kedaluwarsa) {
        muatan.expires_at = null;
      } else {
        const t = new Date(formUbah.kedaluwarsa);
        if (Number.isNaN(t.getTime())) {
          beritahu('Format kedaluwarsa tidak sah. Pakai format TTTT-BB-HH JJ:MM.', 'error');
          return;
        }
        muatan.expires_at = t.toISOString();
      }
    }
    const aktifBerubah = formUbah.aktif !== potretUbah.aktif;
    const cakupanBerubah =
      cakupanGagal === null &&
      (formUbah.models.slice().sort().join('\n') !== potretUbah.models.slice().sort().join('\n') ||
        formUbah.providers.slice().sort().join('\n') !==
          potretUbah.providers.slice().sort().join('\n'));
    if (Object.keys(muatan).length === 0 && !aktifBerubah && !cakupanBerubah) {
      beritahu('Tidak ada perubahan untuk disimpan.');
      return;
    }
    setMenyimpanUbah(true);
    try {
      if (Object.keys(muatan).length > 0) {
        await api.apiKeys.update(kunciUbah.id, muatan);
      }
      if (aktifBerubah) {
        // Status aktif/nonaktif TIDAK diterima handler update
        // backend — jalurnya toggle, sama seperti klasik.
        await api.apiKeys.toggle(kunciUbah.id, formUbah.aktif);
      }
      if (cakupanBerubah) {
        await api.apiKeys.setAllowed(kunciUbah.id, {
          model_ids: formUbah.models,
          provider_ids: formUbah.providers,
        });
      }
      beritahu(`Kunci API "${nama}" berhasil diperbarui.`);
      tutupUbah();
      void muat();
    } catch (err) {
      beritahu('Gagal menyimpan perubahan: ' + pesanDari(err), 'error');
    } finally {
      setMenyimpanUbah(false);
    }
  };

  const statusUbah = kunciUbah ? statusKunci(kunciUbah) : null;

  return (
    <VStack gap={6}>
      <VStack gap={1}>
        <Heading level={1}>Kunci API</Heading>
        <Text type="supporting">
          Buat dan kelola kunci API untuk klien yang mengakses gateway, termasuk
          cakupan akses dan status aktifnya.
        </Text>
      </VStack>
      <HStack gap={3}>
        <Button
          label="Segarkan"
          variant="secondary"
          isLoading={memuat}
          onClick={() => void muat()}
        />
        <Button label="Buat Kunci API" variant="primary" onClick={bukaBuat} />
      </HStack>

      {galatKunci && (
        <Banner
          status="error"
          title="Daftar kunci API gagal dimuat"
          description={galatKunci}
        />
      )}
      {sumberGagal.length > 0 && (
        <Banner
          status="warning"
          title="Sebagian sumber referensi gagal dimuat"
          description={`Daftar ${sumberGagal.join(', ')} gagal dimuat. Nama pemilik dan pilihan cakupan memakai data yang berhasil dimuat (atau kosong bila belum pernah termuat), bukan keadaan terukur saat ini.`}
        />
      )}
      {terpotong && (
        <Banner
          status="warning"
          title="Daftar kunci terpotong"
          description="Daftar kunci API berhenti dibaca sebelum seluruh data terbaca — jumlah yang tampil mungkin tidak lengkap."
        />
      )}

      {memuat ? (
        <Text type="supporting">Memuat daftar kunci API…</Text>
      ) : galatKunci && kunci.length === 0 ? (
        <Text type="supporting">
          Daftar kunci API belum terukur karena muatan gagal. Gunakan tombol
          Segarkan untuk mencoba lagi.
        </Text>
      ) : kunci.length === 0 ? (
        <VStack gap={3}>
          <Text type="supporting">
            Belum ada kunci API klien. Buat kunci API pertama untuk
            menghubungkan editor atau aplikasi Anda (Cursor, Cline, Open
            WebUI, LibreChat, atau skrip personal) ke gateway ini.
          </Text>
          <Button label="Buat Kunci API Pertama" variant="primary" onClick={bukaBuat} />
        </VStack>
      ) : (
        <TabelData
          data={kunci}
          idKey="id"
          columns={[
            {
              key: 'name',
              header: 'Kunci',
              renderCell: (k: APIKey) => (
                <VStack gap={1}>
                  <Text>{k.name}</Text>
                  <Text type="supporting">{k.masked_key}</Text>
                </VStack>
              ),
            },
            {
              key: 'owner_user_id',
              header: 'Pemilik',
              renderCell: (k: APIKey) => namaPemilik(k),
            },
            {
              key: 'status',
              header: 'Status',
              renderCell: (k: APIKey) => {
                const s = statusKunci(k);
                return (
                  <HStack gap={2}>
                    <StatusDot variant={varianStatus(s)} label={s} />
                    <Text>{s}</Text>
                  </HStack>
                );
              },
            },
            {
              key: 'scopes',
              header: 'Cakupan',
              renderCell: (k: APIKey) =>
                `${(k.scopes || []).join(', ') || '—'} · ${
                  k.allowed_models && k.allowed_models.length > 0
                    ? `${k.allowed_models.length} model`
                    : 'Semua model'
                } · ${
                  k.allowed_providers && k.allowed_providers.length > 0
                    ? `${k.allowed_providers.length} penyedia`
                    : 'Semua penyedia'
                }`,
            },
            {
              key: 'batas',
              header: 'Batas',
              renderCell: (k: APIKey) => ringkasanBatas(k),
            },
            {
              key: 'last_used_at',
              header: 'Terakhir Dipakai',
              renderCell: (k: APIKey) =>
                k.last_used_at ? formatTanggalWaktu(k.last_used_at) : 'Belum pernah',
            },
            {
              key: 'aksi',
              header: 'Aksi',
              renderCell: (k: APIKey) => (
                <HStack gap={2}>
                  <Button
                    label="Ubah"
                    variant="secondary"
                    onClick={() => void bukaUbah(k)}
                  />
                  {statusKunci(k) !== 'Dicabut' && (
                    <Button
                      label="Putar"
                      variant="ghost"
                      onClick={() => mintaPutar(k)}
                    />
                  )}
                  <Button
                    label="Cabut"
                    variant="ghost"
                    onClick={() => mintaCabut(k)}
                  />
                </HStack>
              ),
            },
          ]}
          emptyState={
            <Text type="supporting">Belum ada kunci API pada daftar ini.</Text>
          }
        />
      )}

      {/* Dialog buat kunci */}
      <Dialog
        isOpen={buatTerbuka}
        onOpenChange={(o) => {
          if (!o) setBuatTerbuka(false);
        }}
        purpose="form"
        padding={6}
      >
        <VStack gap={4}>
          <Text type="large">Buat Kunci API</Text>
          <TextInput
            label="Nama Kunci"
            value={buatNama}
            onChange={setBuatNama}
            description="Nama bebas untuk mengenali kunci ini, misalnya nama perangkat atau aplikasi."
          />
          <Selector
            label="Pemilik (opsional)"
            value={buatPemilik}
            onChange={setBuatPemilik}
            hasSearch
            options={[
              { value: '', label: 'Tanpa Pemilik' },
              ...pengguna.map((u) => ({
                value: u.id,
                label: u.display_name ? `${u.display_name} (${u.email})` : u.email,
              })),
            ]}
          />
          <VStack gap={2}>
            <Text type="label">Scope Akses</Text>
            <CheckboxInput
              label="inference — memanggil model lewat gateway"
              value={buatInference}
              onChange={setBuatInference}
            />
            <CheckboxInput
              label="models:read — membaca daftar model"
              value={buatModelsRead}
              onChange={setBuatModelsRead}
            />
          </VStack>
          <NumberInput
            label="Batas RPM (permintaan per menit, kosong = tanpa batas)"
            value={buatRpm}
            onChange={(v) => setBuatRpm(Number.isFinite(v) ? v : null)}
          />
          <NumberInput
            label="Batas permintaan harian (kosong = tanpa batas)"
            value={buatReqHarian}
            onChange={(v) => setBuatReqHarian(Number.isFinite(v) ? v : null)}
          />
          <HStack gap={3}>
            <Button
              label="Batal"
              variant="secondary"
              onClick={() => setBuatTerbuka(false)}
            />
            <Button
              label="Buat Kunci"
              variant="primary"
              isLoading={membuat}
              onClick={() => void simpanBuat()}
            />
          </HStack>
        </VStack>
      </Dialog>

      {/* Dialog kunci mentah — ditampilkan SEKALI */}
      <Dialog
        isOpen={kunciMentah !== null}
        onOpenChange={(o) => {
          if (!o) setKunciMentah(null);
        }}
        purpose="form"
        padding={6}
      >
        <VStack gap={4}>
          <Text type="large">Kunci API Baru</Text>
          <Banner
            status="warning"
            title="Ditampilkan sekali saja"
            description="Salin dan simpan kunci ini sekarang. Sesudah dialog ditutup, kunci mentah tidak dapat ditampilkan lagi — yang tersisa hanya bentuk tersamarnya."
          />
          <Text type="large">{kunciMentah ?? ''}</Text>
          <HStack gap={3}>
            <Button
              label="Salin Kunci"
              variant="secondary"
              onClick={() => {
                if (!kunciMentah) return;
                void copyTextToClipboard(kunciMentah).then(
                  () => beritahu('Kunci API disalin.'),
                  () => beritahu('Gagal menyalin kunci API.', 'error'),
                );
              }}
            />
            <Button
              label="Selesai"
              variant="primary"
              onClick={() => setKunciMentah(null)}
            />
          </HStack>
        </VStack>
      </Dialog>

      {/* Dialog ubah kunci */}
      <Dialog
        isOpen={kunciUbah !== null && formUbah !== null}
        onOpenChange={(o) => {
          if (!o) tutupUbah();
        }}
        purpose="form"
        padding={6}
      >
        {kunciUbah && formUbah && (
          <VStack gap={4}>
            <Text type="large">Ubah Kunci API</Text>
            <Text type="supporting">
              {kunciUbah.masked_key} · Status saat ini: {statusUbah}
            </Text>
            {statusUbah === 'Dicabut' ? (
              <Banner
                status="error"
                title="Kunci sudah dicabut"
                description="Kunci yang dicabut permanen tidak dapat diubah atau diaktifkan kembali. Buat kunci baru bila masih diperlukan."
              />
            ) : (
              <>
                <TextInput
                  label="Nama Kunci"
                  value={formUbah.nama}
                  onChange={(v) => setFormUbah({ ...formUbah, nama: v })}
                />
                <Switch
                  label="Kunci aktif"
                  value={formUbah.aktif}
                  onChange={(v) => setFormUbah({ ...formUbah, aktif: v })}
                />
                <NumberInput
                  label="Batas RPS (kosong = hapus batas)"
                  value={formUbah.rps}
                  onChange={(v) =>
                    setFormUbah({ ...formUbah, rps: Number.isFinite(v) ? v : null })
                  }
                />
                <NumberInput
                  label="Batas RPM (kosong = hapus batas)"
                  value={formUbah.rpm}
                  onChange={(v) =>
                    setFormUbah({ ...formUbah, rpm: Number.isFinite(v) ? v : null })
                  }
                />
                <NumberInput
                  label="Batas TPM (kosong = hapus batas)"
                  value={formUbah.tpm}
                  onChange={(v) =>
                    setFormUbah({ ...formUbah, tpm: Number.isFinite(v) ? v : null })
                  }
                />
                <NumberInput
                  label="Batas permintaan harian (kosong = hapus batas)"
                  value={formUbah.reqHarian}
                  onChange={(v) =>
                    setFormUbah({ ...formUbah, reqHarian: Number.isFinite(v) ? v : null })
                  }
                />
                <NumberInput
                  label="Batas permintaan bulanan (kosong = hapus batas)"
                  value={formUbah.reqBulanan}
                  onChange={(v) =>
                    setFormUbah({ ...formUbah, reqBulanan: Number.isFinite(v) ? v : null })
                  }
                />
                <NumberInput
                  label="Batas token harian (kosong = hapus batas)"
                  value={formUbah.tokenHarian}
                  onChange={(v) =>
                    setFormUbah({ ...formUbah, tokenHarian: Number.isFinite(v) ? v : null })
                  }
                />
                <NumberInput
                  label="Batas token bulanan (kosong = hapus batas)"
                  value={formUbah.tokenBulanan}
                  onChange={(v) =>
                    setFormUbah({ ...formUbah, tokenBulanan: Number.isFinite(v) ? v : null })
                  }
                />
                <TextInput
                  label="Kedaluwarsa (kosong = tanpa kedaluwarsa)"
                  value={formUbah.kedaluwarsa}
                  onChange={(v) => setFormUbah({ ...formUbah, kedaluwarsa: v })}
                  description="Format TTTT-BB-HH JJ:MM, contoh 2027-01-15 08:30. Waktu lampau ditolak server."
                />
                <TextArea
                  label="Daftar IP yang diizinkan (satu per baris, kosong = dari mana saja)"
                  value={formUbah.ip}
                  onChange={(v) => setFormUbah({ ...formUbah, ip: v })}
                />
                {cakupanGagal ? (
                  <Banner
                    status="error"
                    title="Cakupan tersimpan gagal dimuat"
                    description={`Cakupan model/penyedia tidak dapat dibaca (${cakupanGagal}), jadi perubahan cakupan dinonaktifkan pada sesi ubah ini. Field lain tetap dapat disimpan.`}
                  />
                ) : (
                  <>
                    <VStack gap={2}>
                      <Text type="label">Model yang Diizinkan (kosong = semua model)</Text>
                      {models.length === 0 ? (
                        <Text type="supporting">Daftar model kosong atau gagal dimuat.</Text>
                      ) : (
                        models.map((m) => (
                          <CheckboxInput
                            key={m.id}
                            label={m.display_name || m.model_id}
                            value={formUbah.models.includes(m.id)}
                            onChange={(cek) =>
                              setFormUbah({
                                ...formUbah,
                                models: cek
                                  ? [...formUbah.models, m.id]
                                  : formUbah.models.filter((x) => x !== m.id),
                              })
                            }
                          />
                        ))
                      )}
                    </VStack>
                    <VStack gap={2}>
                      <Text type="label">Penyedia yang Diizinkan (kosong = semua penyedia)</Text>
                      {providers.length === 0 ? (
                        <Text type="supporting">Daftar penyedia kosong atau gagal dimuat.</Text>
                      ) : (
                        providers.map((p) => (
                          <CheckboxInput
                            key={p.id}
                            label={p.display_name || p.name}
                            value={formUbah.providers.includes(p.id)}
                            onChange={(cek) =>
                              setFormUbah({
                                ...formUbah,
                                providers: cek
                                  ? [...formUbah.providers, p.id]
                                  : formUbah.providers.filter((x) => x !== p.id),
                              })
                            }
                          />
                        ))
                      )}
                    </VStack>
                  </>
                )}
                <HStack gap={3}>
                  <Button label="Batal" variant="secondary" onClick={tutupUbah} />
                  <Button
                    label="Simpan Perubahan"
                    variant="primary"
                    isLoading={menyimpanUbah}
                    onClick={() => void simpanUbah()}
                  />
                </HStack>
              </>
            )}
          </VStack>
        )}
      </Dialog>

      {/* Konfirmasi destruktif bersama (cabut/putar) */}
      <KonfirmasiHapus
        terbuka={konfirmasi !== null}
        judul={konfirmasi?.judul ?? ''}
        isi={konfirmasi?.isi ?? ''}
        labelHapus={konfirmasi?.label ?? 'Hapus Permanen'}
        sibuk={konfirmasiSibuk}
        onBatal={() => setKonfirmasi(null)}
        onHapus={() => void jalankanKonfirmasi()}
      />
    </VStack>
  );
}
