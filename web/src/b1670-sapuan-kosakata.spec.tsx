// b1670-sapuan-kosakata.spec.tsx — sensus pengunci PR Sapuan Kosakata
// (keluarga B-1670: B-1709, B-1711, B-1713, B-1715, B-1717, B-1724 +
// penanda tiket). Mengunci 31 string terlihat yang diterjemahkan /
// disamakan dari main fa175d2, plus pencabutan penanda tiket
// (B-149)/(B-154) dari deskripsi katalog CLI sisi Go.
//
// Yang SENGAJA dipertahankan (butir C penugasan) dan TIDAK diuji
// hilang di sini: "Direct (Tanpa Proxy)" (SettingsTab.tsx:341),
// "Unary HTTP", "Goroutines", "A Record", "Power Dev", label
// "Client", dan singkatan RPM/TPM/RPS/USD.
// Supersesi sapuan B-1762/B-1763: "Kirim event waktu-nyata" menjadi
// "Kirim peristiwa waktu-nyata", dan istilah drawer egress "Proxy"
// menjadi "Proksi" ("HTTP/HTTPS/SOCKS5 Proksi", "URL Proksi",
// "Protokol Proksi", judul "Tambah/Ubah Pool Proksi Egress" terkunci
// b1677; "Pool"/"SOCKS5" tetap).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { kamusId } from './lib/bahasa/kamus-id';
import { bacaSumber as baca } from './test/mock-bersama';

describe('B-1670: sapuan kosakata — string baru tampil, string lama hilang', () => {
  it('CredentialsTab: Kunci API', () => {
    // B-1904 R7 CredentialsTab tahap 1+2+3: form inline di FormTambahKredensial, pool OAuth di KartuSesiOAuth, pool standar di PoolKredensialStandar — penjaga membaca induk + 3 anak, assertion sama.
    const src = baca('components/providers/CredentialsTab.tsx') + baca('components/providers/FormTambahKredensial.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx');
    expect(src).toContain("t('penyedia.tambahKunciApiPertama')");
    expect(src).toContain("tJamak('penyedia.kunciApiRegulerSatu', 'penyedia.kunciApiRegulerLain'");
    expect(src).toContain("t('penyedia.masukkanKunciManual')");
    expect(src).toContain("t('penyedia.belumAdaKredensialPenyedia')");
    expect(src).toContain("t('penyedia.jalurKeluarProksiLabel')");
    expect(src).not.toContain('Tambah API Key Pertama');
    expect(src).not.toContain('API Key Reguler');
    expect(src).not.toContain('Masukkan API Key Manual');
    expect(src).not.toContain('Belum ada kredensial API key untuk penyedia ini.');
    expect(src).not.toContain('Jalur Keluar (Proxy):');
    // Ronde 1 PR #40: aria-label memakai "kunci API", bukan "API key".
    expect(src).not.toContain('Sembunyikan API key');
    expect(src).not.toContain('Tampilkan API key');
    expect(src).not.toContain('Nonaktifkan API key ke mode siaga');
    expect(src).not.toContain('Aktifkan API key');
    expect(src).not.toContain('Hapus API key');
    expect(src).toContain("t('penyedia.sembunyikanKunciApi')");
    expect(src).toContain("t('penyedia.tampilkanKunciApi')");
    expect(src).toContain("t('penyedia.nonaktifkanKunciSiagaAria')");
    expect(src).toContain("t('penyedia.aktifkanKunciApiAria')");
    expect(src).toContain("t('penyedia.hapusKunciApiAria')");
  });

  it('CloudProvisionDrawer: Analitik + dasbor', () => {
    const src = baca('components/egress/CloudProvisionDrawer.tsx');
    expect(src).toContain('egress.kumpulkanLogCf'); expect(kamusId['egress.kumpulkanLogCf']).toContain('Kumpulkan Log & Analitik di Cloudflare');
    expect(src).toContain('egress.cfAccountIdPetunjuk'); expect(kamusId['egress.cfAccountIdPetunjuk']).toContain('URL dasbor Cloudflare');
    expect(src).not.toContain('Kumpulkan Log & Analytics di Cloudflare');
    expect(src).not.toContain('URL dashboard Cloudflare');
  });

  it('CreateAPIKeyDrawer: batas henti otomatis', () => {
    const src = baca('components/apikeys/CreateAPIKeyDrawer.tsx');
    expect(src).toContain("t('kunciApi.petunjukAnggaran')");
    expect(src).not.toContain('hard-stop 80%');
  });

  it('Webhooks: Rahasia + Langganan Peristiwa', () => {
    // B-1904 R7 tahap 1+2: helper form pindah ke lib/webhookForm.ts,
    // JSX drawer ke components/webhooks/DrawerFormWebhook.tsx —
    // penjaga membaca ketiganya, assertion sama.
    const src = baca('pages/Webhooks.tsx') + baca('lib/webhookForm.ts') + baca('components/webhooks/DrawerFormWebhook.tsx');
    // PR-I5: teks kini kunci kamus; nilai id identik literal lama.
    expect(src).toContain("t('webhook.labelRahasia')"); expect(kamusId['webhook.labelRahasia']).toBe('Rahasia *');
    expect(src).toContain("t('webhook.labelRahasiaUbah')"); expect(kamusId['webhook.labelRahasiaUbah']).toBe('Rahasia (kosongkan bila tidak dirotasi)');
    expect(src).toContain("t('webhook.langgananPeristiwa')"); expect(kamusId['webhook.langgananPeristiwa']).toBe('Langganan Peristiwa');
    expect(src).toContain("t('webhook.kosongSemuaPeristiwa')"); expect(kamusId['webhook.kosongSemuaPeristiwa']).toContain('berlangganan semua peristiwa.');
    expect(src).toContain("'webhook.rahasiaWajib'"); expect(kamusId['webhook.rahasiaWajib']).toBe('Rahasia wajib diisi: payload webhook selalu ditandatangani dengan rahasia ini.');
    expect(src).not.toContain("'Secret *'");
    expect(src).not.toContain('Langganan Event');
    expect(src).not.toContain('Secret wajib diisi');
    // Ronde 1 PR #40: empat string tetangga diselaraskan ke keluarga
    // "Rahasia" / "Peristiwa".
    expect(src).toContain("t('webhook.semuaPeristiwa')"); expect(kamusId['webhook.semuaPeristiwa']).toBe('Semua Peristiwa');
    expect(src).toContain("t('webhook.rahasiaOtomatis')"); expect(kamusId['webhook.rahasiaOtomatis']).toContain('Rahasia tanda tangan dibuat otomatis oleh server');
    expect(src).toContain("t('webhook.peringatanVolume')"); expect(kamusId['webhook.peringatanVolume']).toContain('Peristiwa permintaan (request.completed / request.failed / semua peristiwa)');
    expect(kamusId['webhook.peringatanVolume']).toContain('peristiwa peringatan');
    expect(src).toContain("t('webhook.sembunyikanRahasia')"); expect(kamusId['webhook.sembunyikanRahasia']).toBe('Sembunyikan rahasia webhook');
    expect(src).toContain("t('webhook.tampilkanRahasia')"); expect(kamusId['webhook.tampilkanRahasia']).toBe('Tampilkan rahasia webhook');
    // Ronde 2 PR #40: pesan galat uji draf mode ubah ikut "rahasia".
    expect(src).toContain("'webhook.ujiDrafButuhRahasia'"); expect(kamusId['webhook.ujiDrafButuhRahasia']).toContain('Uji kirim draf pada mode ubah memerlukan rahasia diisi di formulir.');
    expect(src).not.toContain('memerlukan secret diisi');
    expect(src).not.toContain('Semua Event');
    expect(src).not.toContain('Secret tanda tangan dibuat otomatis');
    expect(src).not.toContain('Event permintaan (request.completed');
    expect(src).not.toContain('semua event) bervolume tinggi');
    expect(src).not.toContain('event peringatan');
    expect(src).not.toContain('Sembunyikan secret webhook');
    expect(src).not.toContain('Tampilkan secret webhook');
  });

  it('CLIToolCard: 2. Perutean', () => {
    const src = baca('components/cli/CLIToolCard.tsx');
    expect(src).toContain("t('cli.modePeruteanTombol')"); expect(kamusId['cli.modePeruteanTombol']).toBe('2. Perutean');
    expect(src).not.toContain('2. Routing');
  });

  it('Egress + ProviderCard + SettingsTab: proksi (kata benda umum)', () => {
    const egress = baca('pages/Egress.tsx');
    expect(egress).toContain('egress.deskripsi'); expect(kamusId['egress.deskripsi']).toContain('Kelola pool proksi keluar');
    expect(egress).toContain('egress.belumAdaPool'); expect(kamusId['egress.belumAdaPool']).toContain('Belum Ada Pool Proksi Egress');
    expect(egress).toContain('egress.tambahProksiDeskripsi'); expect(kamusId['egress.tambahProksiDeskripsi']).toContain('Tambahkan proksi keluar');
    expect(egress).not.toContain('Kelola pool proxy keluar');
    expect(egress).not.toContain('Belum Ada Pool Proxy Egress');
    expect(egress).not.toContain('Tambahkan proxy keluar');
    // Ronde 1 PR #40: pesan fallback galat uji koneksi ikut "Proksi".
    expect(egress).toContain('egress.proksiTidakMerespons'); expect(kamusId['egress.proksiTidakMerespons']).toContain('Proksi tidak merespons atau rute koneksi terputus.');
    expect(egress).not.toContain('Proxy tidak merespons atau rute koneksi terputus.');
    const kartu = baca('components/providers/ProviderCard.tsx');
    expect(kartu).toContain("t('penyedia.langsungTanpaProksi')");
    // Ronde 2 PR #40: aria-label tombol tambah kunci ikut "kunci API".
    expect(kartu).toContain("t('penyedia.tambahKunciAria'");
    expect(kartu).not.toContain('Tambah API key untuk');
    const pengaturan = baca('components/providers/SettingsTab.tsx');
    expect(pengaturan).toContain("t('penyedia.langsungTanpaProksi')");
    // Nama protokol/field teknis dipertahankan.
    expect(pengaturan).toContain("t('penyedia.langsungDirect')");
  });

  it('belum bertarif (bukan "belum berharga")', () => {
    expect(baca('components/dashboard/PerformanceMetricsRibbon.tsx')).toContain("'dasbor.belumBertarifLain'");
    expect(baca('pages/Observability.tsx')).toContain("'observabilitas.belumBertarifRinciLain'");
    expect(baca('components/dashboard/PerformanceMetricsRibbon.tsx')).not.toContain('belum berharga');
    expect(baca('pages/Observability.tsx')).not.toContain('belum berharga');
  });

  it('Circuit Breaker menjadi Pemutus Sirkuit (keluarga disamakan)', () => {
    for (const rel of [
      'components/routing/CreateRuleDrawer.tsx',
      'components/routing/EditRuleDrawer.tsx',
    ]) {
      const src = baca(rel);
      expect(src).toContain('Pemutus Sirkuit');
      expect(src).not.toContain('Circuit Breaker');
    }
    // Refaktor UI/UX Des 2026: dialog reset pemutus sirkuit kini juga
    // di Kesehatan Sistem — kosakata dikunci di lokasi barunya.
    // Tahap 2 Pantau: salinan di Perutean (Gateway, belum migrasi)
    // masih ada; penghapusannya menyusul tahap Gateway.
    expect(baca('pages/RoutingRules.tsx')).toContain('perutean.setelUlangSirkuitJudul');
    const aturan = baca('pages/SystemHealth.tsx');
    expect(aturan).toContain('perutean.setelUlangSirkuitJudul'); expect(kamusId['perutean.setelUlangSirkuitJudul']).toContain('Setel Ulang Pemutus Sirkuit');
    expect(aturan).not.toContain('Setel Ulang Circuit Breaker');
    // Ronde 1 PR #40: isi dialog + toast diselaraskan ke keluarga
    // "Pemutus Sirkuit" (pengenal kode handleResetBreaker dipertahankan).
    expect(aturan).toContain('perutean.setelUlangSirkuitPesan'); expect(kamusId['perutean.setelUlangSirkuitPesan']).toContain('Setel ulang pemutus sirkuit');
    expect(aturan).toContain('perutean.yaSetelUlangSirkuit'); expect(kamusId['perutean.yaSetelUlangSirkuit']).toContain('Ya, Setel Ulang Pemutus Sirkuit');
    expect(aturan).toContain('perutean.sirkuitDisetelUlang'); expect(kamusId['perutean.sirkuitDisetelUlang']).toContain('Pemutus sirkuit berhasil disetel ulang');
    expect(aturan).toContain('perutean.sirkuitDisetelUlangJudul'); expect(kamusId['perutean.sirkuitDisetelUlangJudul']).toContain('Pemutus Sirkuit Disetel Ulang');
    expect(aturan).toContain('perutean.gagalSetelUlangSirkuit'); expect(kamusId['perutean.gagalSetelUlangSirkuit']).toContain('Gagal menyetel ulang pemutus sirkuit');
    expect(aturan).not.toContain('Setel ulang circuit breaker');
    expect(aturan).not.toContain("confirmText: 'Ya, Setel Ulang Breaker'");
    expect(aturan).not.toContain('Circuit breaker berhasil disetel ulang');
    expect(aturan).not.toContain('Breaker Disetel Ulang');
    expect(aturan).not.toContain('Gagal menyetel ulang circuit breaker');
  });

  it('ModelsTab: badge konteks tebakan dihapus (B-1901)', () => {
    const src = baca('components/providers/ModelsTab.tsx');
    expect(src).not.toContain("let context");
    expect(src).not.toContain("'Standard'");
  });

  it('RateLimit/Budget: Permintaan + Gateway Global', () => {
    const batas = baca('components/budgets/CreateRateLimitDrawer.tsx');
    expect(batas).toContain("t('anggaran.permintaanPerMenitLabel')"); expect(kamusId['anggaran.permintaanPerMenitLabel']).toBe('Permintaan / Menit (RPM)');
    // B-1764 (6 Des 2026): "Burst" → "Lonjakan" — supersesi sadar
    // sebagian atas kunci PR #40: kata "Burst" tidak pernah masuk
    // daftar pertahankan b1670, dan "Lonjakan" menyelaraskan dengan
    // preset "Pelindung Lonjakan" di drawer yang sama.
    expect(batas).toContain("t('anggaran.permintaanPerDetikLabel')"); expect(kamusId['anggaran.permintaanPerDetikLabel']).toBe('Permintaan / Detik (Lonjakan RPS)');
    expect(batas).not.toContain('Burst RPS');
    expect(batas).toContain("t('anggaran.gatewayGlobal')"); expect(kamusId['anggaran.gatewayGlobal']).toBe('Gateway Global');
    expect(batas).not.toContain('Req / Menit');
    expect(batas).not.toContain('Req / Detik');
    expect(batas).not.toContain('Global Gateway');
    expect(baca('components/budgets/CreateBudgetDrawer.tsx')).toContain("t('anggaran.gatewayGlobal')");
    expect(baca('components/budgets/CreateBudgetDrawer.tsx')).not.toContain('Global Gateway');
    // Ronde 1 PR #40: kartu penampil selaras dengan formulir ("Req" hilang).
    const kartuBatas = baca('components/budgets/RateLimitCard.tsx');
    expect(kartuBatas).toContain("t('anggaran.permintaanPerMenitSingkat')"); expect(kamusId['anggaran.permintaanPerMenitSingkat']).toBe('Permintaan / Mnt');
    expect(kartuBatas).not.toContain('Req / Mnt');
    const util = baca('components/budgets/utils.ts');
    expect(util).toContain("t('anggaran.gatewayGlobal')");
    expect(util).not.toContain('Global Gateway');
  });

  it('Client: badge inference tampil sebagai Inferensi (data scopes tidak diubah)', () => {
    // B-1904 R7 Client tahap 4: pembuatan kunci wizard pindah ke hook.
    const src = baca('pages/Client.tsx') + baca('lib/useKelolaKunciKlien.ts');
    // B-1904 R7 Client tahap 1: badge cakupan modal ubah pindah ke
    // ModalUbahKlien — penjaga diarahkan ke anak.
    const anak = baca('components/client/ModalUbahKlien.tsx');
    expect(anak).toContain("s === 'inference' ? t('client.inferensi')"); expect(kamusId['client.inferensi']).toBe('Inferensi');
    // Nilai data mentah tetap 'inference' saat membuat kunci.
    expect(src).toContain("['inference', 'models:read']");
  });

  it('DomainTab: Jenis Record; Budgets: jendela geser Redis', () => {
    const domain = baca('components/settings/DomainTab.tsx');
    expect(domain).toContain("t('pengaturan.jenisRecord')"); expect(kamusId['pengaturan.jenisRecord']).toBe('Jenis Record');
    expect(domain).not.toContain('Tipe Record');
    const anggaran = baca('pages/Budgets.tsx');
    expect(anggaran).toContain("t('anggaran.batasKosongDeskripsi')"); expect(kamusId['anggaran.batasKosongDeskripsi']).toContain('terdistribusi melalui jendela geser Redis');
    expect(anggaran).not.toContain('sliding-window');
  });

  it('tools.go: deskripsi katalog CLI berbahasa Indonesia, tanpa penanda tiket', () => {
    const src = readFileSync(
      join(process.cwd(), '..', 'internal', 'cliconfig', 'tools.go'),
      'utf8',
    );
    for (const baru of [
      'Asisten coding terminal sumber terbuka dengan dukungan banyak penyedia model AI.',
      'Perkakas pair programming AI di terminal yang langsung menyunting dan meng-commit kode ke git.',
      'Agen developer sumber terbuka dari Block untuk mengotomatisasi pekerjaan rekayasa perangkat lunak.',
      'Asisten CLI resmi GitHub untuk menjelaskan perintah shell dan membantu perintah git.',
      'CLI coding agentic resmi OpenAI yang berjalan lokal di terminal.',
      'Agen coding CLI resmi xAI dengan mode TUI dan headless.',
      'CLI coding agentic sumber terbuka dari tim Qwen (Alibaba) untuk terminal.',
      'Agen coding terminal dari Charm dengan dukungan banyak penyedia model.',
      'Agen otonom sumber terbuka dari Nous Research dengan perangkat terminal dan memori persisten.',
      'Agen coding CLI sumber terbuka dari tim Cline untuk terminal dan CI.',
    ]) {
      expect(src).toContain(baru);
    }
    // Ronde 1 PR #40: "dikelola tool itu" menjadi "dikelola perkakas itu".
    expect(src).toContain('dikelola perkakas itu, bukan berkas Route-X');
    expect(src).not.toContain('dikelola tool itu');
    expect(src).not.toContain('(B-149)');
    expect(src).not.toContain('(B-154)');
    expect(src).not.toContain('Terminal coding assistant opensource');
    expect(src).not.toContain('AI pair programming tool');
  });

  it('SettingsTab: baris hapus memakai "ikut kunci + model" (ronde 1 PR #40)', () => {
    const src = baca('components/providers/SettingsTab.tsx');
    expect(src).toContain("t('penyedia.hapusPermanenCatatan')");
    expect(src).not.toContain('ikut key + model');
  });
});

describe('B-1842/B-1845/B-1854: sapuan backlog 9 Des 2026 — label baru tampil, label lama hilang', () => {
  it('SystemTelemetrySection: Waktu Aktif & Komputasi, RSS Proses, Sejak mulai', () => {
    // Refaktor UI/UX Des 2026: SystemTelemetrySection dilebur ke panel
    // Runtime Kesehatan Sistem — butir "Waktu Aktif" + "RSS Proses"
    // dipertahankan; blok "Sejak mulai" kini nilai total jaringan
    // berlabel "Total Trafik Jaringan".
    const src = baca('components/health/PanelRuntime.tsx');
    expect(src).toContain("t('kesehatan.waktuAktif')");
    expect(src).toContain("t('dasbor.rssProses')");
    expect(src).toContain("t('dasbor.totalTrafikJaringan')");
    expect(src).not.toContain('Uptime &amp; Komputasi');
    expect(src).not.toContain('RSS Process');
    expect(src).not.toContain('Sejak boot');
    // B-1842: "Goroutines" SENGAJA dipertahankan (terkunci korpus
    // B-1112/paket 29 Nov) — bukan bagian sapuan ini.
    expect(src).toContain("t('dasbor.goroutines')");
  });

  it('SettingsTab + CloudProvisionDrawer: Jalur Egress Keluar', () => {
    const settings = baca('components/providers/SettingsTab.tsx');
    expect(settings).toContain("t('penyedia.jalurEgressKeluar')");
    expect(settings).not.toContain('Jalur Egress Outbound');
    // Rujukan label yang sama di teks bantuan CloudProvisionDrawer
    // ikut disesuaikan (B-1845).
    const cloud = baca('components/egress/CloudProvisionDrawer.tsx');
    expect(cloud).toContain("t('penyedia.jalurEgressKeluar')"); expect(kamusId['penyedia.jalurEgressKeluar']).toContain('Jalur Egress Keluar');
    expect(cloud).not.toContain('Jalur Egress Outbound');
    // B-1845: "Direct (Tanpa Proxy)" dan "Priority Failover" TIDAK
    // disentuh (terkunci korpus/keputusan).
    expect(settings).toContain("t('penyedia.langsungDirect')");
    expect(baca('components/providers/CredentialsTab.tsx')).toContain("t('penyedia.priorityFailover')");
  });

  it('AddModelModal: Sesuai dokumentasi penyedia.', () => {
    const src = baca('components/providers/AddModelModal.tsx');
    expect(src).toContain("t('penyedia.petunjukModel')");
    expect(src).not.toContain('Sesuai dokumentasi provider.');
    // B-1854: nilai kamus ikut dikunci — kunci yang sama dengan nilai
    // lama "provider" tidak boleh lolos hanya karena literal di
    // komponen sudah hilang (sapuan grup D, verifikasi main 5404e398).
    expect(kamusId['penyedia.petunjukModel']).toBe('Sesuai dokumentasi penyedia.');
  });
});
