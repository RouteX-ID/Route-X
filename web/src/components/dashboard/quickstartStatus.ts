import type { RequestLog } from '../../types';

// D05 (zip kedua Astra): status Panduan Cepat dipisah menjadi
// "setup selesai" (penyedia aktif + model siap + akses Client) dan
// "bukti respons pertama berhasil" — keduanya TIDAK saling
// menggantikan. Penyedia aktif dan kunci bukan bukti inferensi.
//
// Definisi bukti (dari kontrak nyata, bukan metrik karangan):
// satu baris log permintaan tercatat yang memenuhi SEMUA syarat:
//   - status_code < 400 dan error_type kosong (definisi sukses yang
//     sama dengan agregat backend, internal/database/repo/traffic
//     stats.go + filter OnlySuccess query.go; aliran streaming 200
//     yang terputus ber-error_type sehingga tidak terhitung), DAN
//   - api_key_id terisi (permintaan klien terautentikasi kunci
//     Client, bukan diagnostik admin), DAN
//   - endpoint rute inferensi gateway (/v1/chat/completions,
//     /v1/responses, /v1/messages, /v1/v1/messages, /v1/embeddings).
// Syarat endpoint mengecualikan baris diagnostik uji-model admin
// (endpoint pola rute /api/admin/.../test-model, api_key_id kosong,
// internal/admin/provider_models.go catatJejakUjiModel) dan
// count_tokens (bacaan lokal tanpa upstream). Ringkasan
// observability success_requests TIDAK dipakai sebagai bukti:
// jendelanya mengikuti pilihan grafik dan agregatnya ikut memuat
// baris diagnostik uji-model.
//
// Keadaan tri-state per langkah: true = terbukti, false = terbukti
// belum, null = sumber gagal/belum termuat (belum terukur — tidak
// pernah ditampilkan sebagai "belum" definitif, dan tidak pernah
// ditandai selesai).

export interface StatusPanduan {
  penyediaAktif: boolean | null;
  modelSiap: boolean | null;
  aksesClient: boolean | null;
  buktiResponsPertama: boolean | null;
}

export type LangkahPanduan = 'penyedia' | 'model' | 'client' | 'uji';

const ENDPOINT_INFERENSI = new Set([
  '/v1/chat/completions',
  '/v1/responses',
  '/v1/messages',
  '/v1/v1/messages',
  '/v1/embeddings',
]);

// barisBuktiRespons: predikat satu baris log di atas.
export const barisBuktiRespons = (baris: RequestLog): boolean =>
  baris.status_code < 400 &&
  !baris.error_type &&
  !!baris.api_key_id &&
  !!baris.endpoint &&
  ENDPOINT_INFERENSI.has(baris.endpoint);

// setupSelesaiPanduan: setup = tiga langkah pertama terbukti;
// null bila ada yang belum terukur dan belum ada yang terbukti
// belum (keadaan setup sendiri belum dapat dinyatakan).
export const setupSelesaiPanduan = (status: StatusPanduan): boolean | null => {
  const langkah = [status.penyediaAktif, status.modelSiap, status.aksesClient];
  if (langkah.some((v) => v === false)) return false;
  if (langkah.some((v) => v === null)) return null;
  return true;
};

// langkahBerikutnya: tepat satu langkah pertama yang belum
// terbukti selesai, mengikuti urutan penyedia → model → akses
// Client → sambungkan alat & uji. null bila bukti respons pertama
// sudah tercatat (tidak ada langkah berikutnya). Langkah yang
// belum terukur tetap menjadi langkah berikutnya — sorotannya
// mengarahkan pemeriksaan, label statusnya menyatakan belum
// terukur, bukan mengklaim belum dikerjakan.
export const langkahBerikutnya = (status: StatusPanduan): LangkahPanduan | null => {
  if (status.penyediaAktif !== true) return 'penyedia';
  if (status.modelSiap !== true) return 'model';
  if (status.aksesClient !== true) return 'client';
  if (status.buktiResponsPertama !== true) return 'uji';
  return null;
};
