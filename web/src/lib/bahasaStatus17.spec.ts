import { kamusId } from './bahasa/kamus-id';
import { describe, it, expect } from 'vitest';
import {
  labelKesehatan,
  labelStatusPekerjaan,
  labelAksiAnggaran,
  labelModel,
  labelPeran,
} from './labelStatus';
import { bacaSumber as bacaSrc } from '../test/mock-bersama';

// B-988..B-996 (Putaran Bersih UI/UX #17, Lane 4): bahasa status &
// residu. Spec pengunci — ditulis MERAH-DULU atas basis lama, lalu
// perbaikan membuatnya hijau.
//
// KEPUTUSAN PEMETAAN (dibuktikan dari sumber, bukan karangan):
// - B-988: enum kesehatan SystemHealthSection adalah
//   'healthy'|'degraded'|'offline'|'unknown' (tipe di
//   SystemHealthSection.tsx:35). 'offline' → 'Luring' (padanan baku
//   bahasa Indonesia untuk offline); 'unknown' → 'Belum Diuji'
//   (label yang SUDAH dipakai UI itu sendiri untuk keadaan ini).
//   Status pekerjaan latar: enum backend dibuktikan dari
//   internal/worker/worker.go:179 — "ok", "failed", "running",
//   "idle" ('idle' kini juga ada di tipe TS BackgroundJob —
//   ditambahkan oleh B-1015, Putaran #18). ok → 'Berhasil', running → 'Berjalan',
//   failed → 'Gagal', idle → 'Siaga'. Pekerjaan yang belum pernah
//   berjalan (last_status kosong) tetap 'Siaga' di situs pemanggil,
//   mempertahankan render 'IDLE' lama.
// - B-990: fallback model tak tercatat → 'Tidak diketahui', dipakai
//   di keempat permukaan kembar (LiveRequestsFeed ×2, RequestCardMobile,
//   RequestTableRow) — menyatukan inkonsistensi '-' di RequestTableRow.
// - B-991: breakdown Observability: provider → 'Penyedia',
//   model → 'Model', api_key → 'Kunci API'.
// - B-992: sakelar Live satu label kanonis per keadaan, keduanya
//   Indonesia: aktif 'Pemantauan Berkala Aktif', nonaktif
//   'Pemantauan Berkala Nonaktif' (pola nama-mengikuti-keadaan yang sama
//   seperti sakelar lain; aria-pressed tetap B-966).
// - B-993: aksi anggaran: block → 'Blokir Permintaan',
//   warn → 'Peringatan Saja' (kepala label yang sama dengan opsi di
//   CreateBudgetDrawer).
// - B-994: 'Success' di bidang Respons/Error webhook → 'Berhasil'.
// - B-995: fallback region kosong → 'Bawaan'.
// - B-996: peran: 'Admin' → 'Admin', 'User' → 'Pengguna'.
//   Fallback kanonis saat roles kosong adalah 'Pengguna' — peran
//   bawaan pembuatan pengguna adalah 'user' (Users.tsx:60) dan
//   is_admin=false berarti pengguna biasa (AGENTS.md: Arsitektur
//   Identitas); fallback 'Admin' lama di Header adalah klaim hak
//   yang salah.
//
// ATURAN KEJUJURAN (keras, warisan labelStatus): nilai enum yang
// TIDAK dikenal helper tampil apa adanya — kecuali fallback peran
// kosong yang SUDAH diputuskan kanonis di atas ('Pengguna').

describe('labelKesehatan: perluasan B-988 (offline & unknown)', () => {
  it("memetakan 'offline' ke Luring dan 'unknown' ke Belum Diuji", () => {
    expect(labelKesehatan('offline')).toBe('Luring');
    expect(labelKesehatan('unknown')).toBe('Belum Diuji');
  });

  it('nilai tak dikenal tetap tampil mentah apa adanya', () => {
    expect(labelKesehatan('maintenance')).toBe('maintenance');
  });
});

describe('labelStatusPekerjaan (B-988: status pekerjaan latar)', () => {
  it('memetakan enum status pekerjaan backend ke Bahasa Indonesia', () => {
    expect(labelStatusPekerjaan('ok')).toBe('Berhasil');
    expect(labelStatusPekerjaan('running')).toBe('Berjalan');
    expect(labelStatusPekerjaan('failed')).toBe('Gagal');
    expect(labelStatusPekerjaan('idle')).toBe('Siaga');
  });

  it('nilai tak dikenal tampil mentah apa adanya', () => {
    expect(labelStatusPekerjaan('paused')).toBe('paused');
  });

  it('nilai kosong menjadi string kosong (fallback Siaga urusan pemanggil)', () => {
    expect(labelStatusPekerjaan('')).toBe('');
    expect(labelStatusPekerjaan(null)).toBe('');
    expect(labelStatusPekerjaan(undefined)).toBe('');
  });
});

describe('labelAksiAnggaran (B-993)', () => {
  it('memetakan aksi anggaran ke label Indonesia drawer', () => {
    expect(labelAksiAnggaran('block')).toBe('Blokir Permintaan');
    expect(labelAksiAnggaran('warn')).toBe('Peringatan Saja');
  });

  it('nilai tak dikenal tampil mentah apa adanya', () => {
    expect(labelAksiAnggaran('notify')).toBe('notify');
  });
});

describe('labelModel (B-990: fallback model tak tercatat)', () => {
  it('mempertahankan nama model yang ada', () => {
    expect(labelModel('gpt-4.1')).toBe('gpt-4.1');
  });

  it('model kosong/tak tercatat menjadi Tidak diketahui', () => {
    expect(labelModel('')).toBe('Tidak diketahui');
    expect(labelModel(null)).toBe('Tidak diketahui');
    expect(labelModel(undefined)).toBe('Tidak diketahui');
  });
});

describe('labelPeran (B-996: label peran + fallback kanonis)', () => {
  it("memetakan 'User' ke Pengguna dan mempertahankan 'Admin'", () => {
    expect(labelPeran('Admin')).toBe('Admin');
    expect(labelPeran('User')).toBe('Pengguna');
  });

  it('roles kosong memakai fallback kanonis Pengguna, bukan Admin', () => {
    expect(labelPeran('')).toBe('Pengguna');
    expect(labelPeran(null)).toBe('Pengguna');
    expect(labelPeran(undefined)).toBe('Pengguna');
  });

  it('nilai peran tak dikenal tampil mentah apa adanya', () => {
    expect(labelPeran('SuperAdmin')).toBe('SuperAdmin');
  });
});

// Sensus permukaan: tiap permukaan B-988..B-996 WAJIB memakai helper /
// label kanonis — spec gagal bila ada permukaan tertinggal yang masih
// merender nilai mentah / string Inggris keras.

describe('sensus permukaan B-988..B-996', () => {
  it('B-988: SystemHealthSection memakai helper untuk kedua badge status', () => {
    // Refaktor UI/UX Des 2026: kedua badge kini di panel Pemeriksaan dan
    // panel Pekerja Latar halaman Kesehatan Sistem.
    const src =
      bacaSrc('components/health/PanelPemeriksaan.tsx') +
      bacaSrc('components/health/PanelPekerjaLatar.tsx');
    expect(src).toContain("from '../../lib/labelStatus'");
    expect(src).toContain('labelKesehatan(check.status)');
    expect(src).toContain('labelStatusPekerjaan(j.last_status)');
    expect(src).not.toContain('check.status.toUpperCase()');
    expect(src).not.toContain('j.last_status?.toUpperCase()');
    expect(src).not.toContain("|| 'IDLE'");
    expect(src).not.toContain("? 'BELUM DIUJI'");
  });

  it('B-989: toast probe provider memakai labelKesehatan', () => {
    const src = bacaSrc('pages/Providers.tsx');
    expect(src).toContain('labelKesehatan(res.status)');
    expect(src).not.toContain('res.status.toUpperCase()');
  });

  it('B-990: keempat permukaan model memakai labelModel, tanpa fallback unknown', () => {
    for (const rel of [
      'components/dashboard/LiveRequestsFeed.tsx',
      'components/requests/RequestCardMobile.tsx',
      'components/requests/RequestTableRow.tsx',
    ]) {
      const src = bacaSrc(rel);
      expect(src, rel).toContain('labelModel(');
      expect(src, rel).not.toContain("|| 'unknown'");
    }
    expect(bacaSrc('components/requests/RequestTableRow.tsx')).not.toContain(
      "request.model_id || '-'",
    );
  });

  it('B-991: tombol breakdown Observability memakai label kanonis Indonesia', () => {
    const src = bacaSrc('pages/Observability.tsx');
    expect(src).toContain('LABEL_BREAKDOWN');
    expect(src).toContain("'observabilitas.dimensiPenyedia'");
    expect(src).toContain("'observabilitas.dimensiKunciApi'");
    expect(src).not.toContain("{b.replace('_', ' ')}");
  });

  it('B-992: sakelar Pemantauan Berkala memakai satu label kanonis Indonesia di kedua keadaan', () => {
    const src = bacaSrc('pages/Requests.tsx');
    // Refaktor UI/UX Des 2026: satu label kanonis kini harfiah SATU —
    // Toggle berlabel tetap; keadaan dibawa aria-checked, bukan teks.
    expect(src).toContain("ariaLabel={t('permintaan.segarkanOtomatis')}"); expect(kamusId['permintaan.segarkanOtomatis']).toBe('Segarkan otomatis');
    expect(src).toContain('checked={isLiveFeed}');
    expect(src).not.toContain('Live Stream');
  });

  it('B-993: BudgetCard memakai labelAksiAnggaran, tanpa kode mentah', () => {
    const src = bacaSrc('components/budgets/BudgetCard.tsx');
    expect(src).toContain('labelAksiAnggaran(');
    // Literal 'block' BOLEH hidup sebagai input bawaan di dalam
    // pemanggilan helper; yang dilarang adalah ia dirender mentah
    // sebagai isi elemen (pola lama: {... || 'block'}</span>).
    expect(src).not.toContain("|| 'block'}</span>");
    expect(src).not.toContain("|| 'block'}");
  });

  it("B-994: bidang Respons/Error webhook memakai 'Berhasil', bukan 'Success'", () => {
    // B-1904 R7 tahap 1+3: helper di lib/webhookForm.ts, modal detail di DrawerPengiriman.
    const src = bacaSrc('pages/Webhooks.tsx') + bacaSrc('lib/webhookForm.ts') + bacaSrc('components/webhooks/DrawerPengiriman.tsx');
    // FE-31 (PR-F7): fallback datar `error_message || 'Berhasil'`
    // diganti helper teksIsiDetailPengiriman — 'Berhasil' kini hanya
    // untuk status delivered, status lain mengikuti statusnya.
    // Maksud B-994 dipertahankan penuh: teks sukses bidang ini
    // 'Berhasil', tidak pernah 'Success'.
    expect(src).toContain('teksIsiDetailPengiriman');
    expect(bacaSrc('components/webhooks/DrawerPengiriman.tsx')).toContain('teksIsiDetailPengiriman(deliveryDetails, t)');
    expect(src).toContain("case 'delivered':");
    // PR-I5: teks sukses kini kunci kamus; nilai id identik.
    expect(src).toContain("return t('webhook.pengirimanBerhasil');");
    expect(kamusId['webhook.pengirimanBerhasil']).toBe('Berhasil');
    expect(src).not.toContain("'Success'");
    expect(src).not.toContain("|| 'Berhasil'");
  });

  it("B-995: keempat deskripsi opsi egress memakai fallback 'Bawaan'", () => {
    // B-1904 R7 tahap 3: field registrasi + egress + pengaturan
    // lanjutan pindah ke FieldRegistrasiProvider.tsx — penjaga
    // membaca induk + anak, assertion sama (negatif + hitungan
    // gabungan tetap menjangkau keduanya).
    const modal = bacaSrc('components/providers/CreateProviderModal.tsx') + bacaSrc('components/providers/FieldRegistrasiProvider.tsx');
    expect(modal).toContain("region: ep.region || t('penyedia.regionBawaan')");
    expect(modal).not.toContain("Region: ${ep.region || 'Default'}");
    // B-1904 R7 tahap 1+2+3: 1 situs egress per anak (3 anak) — hitungan gabungan tetap 3.
    const kred = bacaSrc('components/providers/CredentialsTab.tsx') + bacaSrc('components/providers/FormTambahKredensial.tsx') + bacaSrc('components/providers/KartuSesiOAuth.tsx') + bacaSrc('components/providers/PoolKredensialStandar.tsx');
    expect(kred.match(/region: ep\.region \|\| t\('penyedia\.regionBawaan'\)/g)?.length).toBe(3);
    expect(kred).not.toContain("Region: ${ep.region || 'Default'}");
  });

  it('B-996: Header & Sidebar memakai labelPeran dengan satu fallback kanonis', () => {
    const header = bacaSrc('components/layout/Header.tsx');
    // Refaktor UI/UX Des 2026: pil peran dibuang dari Header (duplikat
    // baris akun bilah sisi) — Header tidak lagi merender peran sama sekali.
    expect(header).not.toContain('labelPeran(');
    expect(header).not.toContain("|| 'Admin'");
    const sidebar = bacaSrc('components/layout/Sidebar.tsx');
    expect(sidebar.match(/labelPeran\(principal\?\.roles\[0\]\)/g)?.length).toBe(2);
    expect(sidebar).not.toContain("|| 'User'");
  });
});
