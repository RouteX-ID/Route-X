import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Sapuan B-1865+B-1866 (pengambilalihan Agen A di sesi utama —
// Agen B terblokir gerbang risiko eksekusi klon, 9 Des 2026).
// B-1866: tiga situs tombol mata Egress mengikuti pola keluarga
// 44px ponsel / 28px desktop (B-1833/B-1862). B-1865 dikunci
// penjaga runtime di APIKeys.uiux19.spec.tsx; di sini dikunci
// sumbernya (kedua situs timer memakai scrollTimerRef).
// Ronde 2 (tinjauan Sonnet PR #85): normalisasi CRLF → LF agar
// penjaga regex multi-baris di bawah tidak rapuh terhadap akhir
// baris Windows maupun perubahan indentasi.
const baca = (rel: string) =>
  readFileSync(resolve(process.cwd(), rel), 'utf-8').replace(/\r\n/g, '\n');

describe('Sapuan B-1865+B-1866', () => {
  it('B-1866: tombol mata absolut CloudProvisionDrawer 44px ponsel / 28px desktop + input pr-14', () => {
    const s = baca('src/components/egress/CloudProvisionDrawer.tsx');
    // Dua tombol mata (token Cloudflare + token Deno): pola PR #83
    // (Users.tsx) — 44px ponsel, h-7/w-7 desktop.
    const tombol = (s.match(/min-h-\[44px\] min-w-\[44px\] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7/g) || []).length;
    expect(tombol).toBe(2);
    // Ronde 2 (tinjauan Sonnet PR #85, Minor): pola keluarga
    // Users.tsx juga memuat p-1.5 — kedua tombol mata di sini
    // disamakan persis agar tidak menyimpang dari keluarganya.
    const bantalan = (s.match(/hover:text-white p-1\.5 min-h-\[44px\]/g) || []).length;
    expect(bantalan).toBe(2);
    expect(s).not.toContain('min-w-[28px] min-h-[28px]');
    // Input di belakang tombol: pr-14 ponsel agar teks tidak
    // tertutup tombol 44px; pr-10 kembali di desktop.
    const input = (s.match(/pr-14 sm:pr-10 bg-bg-surface-2/g) || []).length;
    expect(input).toBe(2);
  });

  it('B-1866: tombol teks Tampilkan/Sembunyikan Egress 44px ponsel / 28px desktop', () => {
    for (const rel of [
      'src/components/egress/CreateEgressDrawer.tsx',
      'src/components/egress/EditEgressDrawer.tsx',
    ]) {
      const s = baca(rel);
      expect(s).toContain('min-h-[44px] sm:min-h-[28px] px-1 -my-2 sm:-my-1');
      expect(s).not.toContain('min-h-[28px] px-1 -my-1 focus:outline-none');
      // Ikon mata dekoratif ber-aria-hidden (pola PR #83).
      expect(s).toContain('<EyeOff className="w-3 h-3" aria-hidden="true" />');
      expect(s).toContain('<Eye className="w-3 h-3" aria-hidden="true" />');
    }
  });

  it('B-1865: kedua timer gulir wizard memakai scrollTimerRef yang dibatalkan saat unmount', () => {
    // B-1904 R7 Client tahap 4: timer gulir wizard pindah ke hook kelola.
    const s = baca('src/lib/useKelolaKunciKlien.ts');
    expect(s).toContain('const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);');
    const pakai = (s.match(/scrollTimerRef\.current = setTimeout\(\(\) => \{\s*\n\s*document\.getElementById\('wizard-klien'\)\?\.scrollIntoView/g) || []).length;
    expect(pakai).toBe(2);
    expect(s).toContain('if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);');
    // Ronde 2 (tinjauan Sonnet PR #85): pernyataan negatif lama
    // bergantung indentasi + akhir baris persis sehingga rapuh.
    // Ronde 3 (saran Sonnet ronde 2): hitung SEMUA rujukan
    // getElementById('wizard-klien') dalam bentuk apa pun —
    // termasuk timer tanpa kurung kurawal
    // (setTimeout(() => document.getElementById(...), 50)) yang
    // lolos dari regex bentuk badan fungsi. Jumlahnya wajib sama
    // dengan situs timer ber-scrollTimerRef di atas; selisih
    // berarti ada akses wizard-klien di luar timer yang
    // dibatalkan saat unmount. Ronde 4 (saran minor Sonnet ronde
    // 3): kedua gaya kutip diterima — proyek tidak punya
    // konfigurasi lint/prettier yang memaksa kutip tunggal.
    // Batas penjaga yang disadari: id lewat variabel tidak
    // terhitung hitungan sumber ini; jalur runtime rotasi
    // ditutupi tes di APIKeys.uiux19.spec.tsx.
    const totalWizard = (s.match(/getElementById\(['"]wizard-klien['"]\)/g) || []).length;
    expect(totalWizard).toBe(pakai);
    // Penjaga komponen-terpasang untuk jalur async sesudah await:
    // timer tidak boleh dijadwalkan sesudah unmount di tengah
    // await. Ronde 4 (temuan rendah Sonnet ronde 3): ada DUA
    // situs penjaga ini (handleCopy + handler rotasi) — hitung
    // kemunculannya agar penghapusan salah satu membuat tes
    // merah, bukan lolos lewat toContain.
    const penjaga = (s.match(/if \(!terpasangRef\.current\) return;/g) || []).length;
    expect(penjaga).toBe(2);
    expect(s).toContain('terpasangRef.current = false;');
  });
});
