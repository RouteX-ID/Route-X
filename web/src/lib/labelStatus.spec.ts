import { describe, it, expect } from 'vitest';
import {
  labelKesehatan,
  labelStatusPengguna,
  labelStatusPengiriman,
  labelStatusEgress,
  labelStatusBiaya,
  labelAksiAudit,
  labelSumberDayaAudit,
} from './labelStatus';
import { kamusId } from './bahasa/kamus-id';
import { bacaSumber as bacaSrc } from '../test/mock-bersama';

// B-955..B-960 (Putaran Bersih UI/UX #16): helper lokalisasi status
// bersama. Kontrak kejujuran: nilai enum yang TIDAK dikenal helper
// tampil apa adanya (nilai mentah) — tidak dikarang terjemahannya
// dan tidak diganti label umum yang menyembunyikan nilai asli.

describe('labelKesehatan (B-955, B-959)', () => {
  it('memetakan enum kesehatan API ke kosakata StatusDot', () => {
    expect(labelKesehatan('healthy')).toBe('Sehat');
    expect(labelKesehatan('degraded')).toBe('Terdegradasi');
    expect(labelKesehatan('unhealthy')).toBe('Terganggu');
    expect(labelKesehatan('disabled')).toBe('Nonaktif');
    expect(labelKesehatan('active')).toBe('Aktif');
    // B-988: enum lengkap SystemHealthSection — 'offline' dan
    // 'unknown' adalah nilai yang dikenal, bukan nilai tak dikenal.
    expect(labelKesehatan('offline')).toBe('Luring');
    expect(labelKesehatan('unknown')).toBe('Belum Diuji');
  });

  it('nilai tak dikenal tampil mentah apa adanya', () => {
    expect(labelKesehatan('maintenance')).toBe('maintenance');
  });

  it('nilai kosong menjadi string kosong, bukan label karangan', () => {
    expect(labelKesehatan('')).toBe('');
    expect(labelKesehatan(null)).toBe('');
    expect(labelKesehatan(undefined)).toBe('');
  });
});

describe('labelStatusPengguna (B-956)', () => {
  it('memetakan status pengguna API', () => {
    expect(labelStatusPengguna('active')).toBe('Aktif');
    expect(labelStatusPengguna('disabled')).toBe('Nonaktif');
    expect(labelStatusPengguna('locked')).toBe('Terkunci');
  });

  it('nilai tak dikenal tampil mentah apa adanya', () => {
    expect(labelStatusPengguna('suspended')).toBe('suspended');
  });
});

describe('labelStatusPengiriman (B-957)', () => {
  // Nilai yang benar-benar dikirim API dibuktikan dari konstanta
  // backend internal/webhooks/webhooks.go: pending, delivering,
  // delivered, failed, abandoned.
  it('memetakan status pengiriman webhook API', () => {
    expect(labelStatusPengiriman('pending')).toBe('Menunggu');
    expect(labelStatusPengiriman('delivering')).toBe('Sedang Dikirim');
    expect(labelStatusPengiriman('delivered')).toBe('Terkirim');
    expect(labelStatusPengiriman('failed')).toBe('Gagal');
    expect(labelStatusPengiriman('abandoned')).toBe('Ditinggalkan');
  });

  it('nilai tak dikenal tampil mentah apa adanya', () => {
    // 'success' TIDAK pernah dikirim API untuk pengiriman webhook —
    // ia tidak boleh dikarang menjadi label Indonesia.
    expect(labelStatusPengiriman('success')).toBe('success');
    expect(labelStatusPengiriman('queued')).toBe('queued');
  });
});

describe('labelStatusEgress (B-958)', () => {
  it('memetakan status aktif pool egress', () => {
    expect(labelStatusEgress('active')).toBe('Aktif');
    expect(labelStatusEgress('disabled')).toBe('Nonaktif');
  });

  it('nilai tak dikenal tampil mentah apa adanya', () => {
    expect(labelStatusEgress('paused')).toBe('paused');
  });
});

describe('labelStatusBiaya (B-960)', () => {
  it('memetakan keadaan belum berharga ke label Indonesia', () => {
    expect(labelStatusBiaya('UNPRICED')).toBe('Belum Ada Harga');
  });

  it('nilai tak dikenal tampil mentah apa adanya', () => {
    expect(labelStatusBiaya('FREE')).toBe('FREE');
  });
});

// Spec sensus: setiap permukaan yang dienumerasi B-955..B-960 WAJIB
// memakai helper bersama — spec gagal bila ada permukaan tertinggal
// yang masih merender nilai mentah / string Inggris keras.

describe('sensus permukaan pemakai helper labelStatus (B-955..B-960)', () => {
  it('B-955: ProviderHealthMatrix memakai labelKesehatan, bukan label mentah API', () => {
    const src = bacaSrc('components/dashboard/ProviderHealthMatrix.tsx');
    expect(src).toContain("from '../../lib/labelStatus'");
    expect(src).toContain('labelKesehatan(');
    expect(src).not.toContain('label={p.last_health_status');
    expect(src).not.toContain("'unknown'");
  });

  it('B-956: Users memakai labelStatusPengguna di kedua badge status', () => {
    const src = bacaSrc('components/users/TabelPengguna.tsx');
    expect(src).toContain("from '../../lib/labelStatus'");
    expect(src.match(/labelStatusPengguna\(u\.status\)/g)?.length).toBe(2);
    expect(src).not.toContain('>{u.status}</Badge>');
  });

  it('B-957: Webhooks memakai labelStatusPengiriman; tanpa Disabled/N-A keras', () => {
    // B-1904 R7 tahap 3: badge pengiriman pindah ke DrawerPengiriman;
    // penjaga membaca halaman + anak, assertion sama.
    const src = bacaSrc('pages/Webhooks.tsx') + bacaSrc('components/webhooks/DrawerPengiriman.tsx');
    expect(src).toContain("from '../lib/labelStatus'");
    expect(src).toContain('labelStatusPengiriman(d.status)');
    expect(src).toContain('labelStatusPengiriman(deliveryDetails.status)');
    expect(src).not.toContain('>{d.status}</Badge>');
    expect(src).not.toContain('>{deliveryDetails.status}</Badge>');
    expect(src).not.toContain('>Disabled</Badge>');
    expect(src).not.toContain("'N/A'");
  });

  it('B-958: EgressPoolCard memakai labelStatusEgress; fallback bertopeng Indonesia', () => {
    const src = bacaSrc('components/egress/EgressPoolCard.tsx');
    expect(src).toContain('labelStatus');
    expect(src).toContain('labelStatusEgress(');
    expect(src).not.toContain("{pool.enabled ? 'active' : 'disabled'}");
    expect(src).not.toContain('[ENCRYPTED AT REST]');
    // Audit tahap 3: masked_hint kosong tampil '—' (belum terukur),
    // bukan klaim '[Terenkripsi]' karangan; kuncinya dihapus.
    expect(src).toContain("pool.masked_hint || '—'");
  });

  it('B-959: badge kesehatan drawer Providers seluruhnya dari labelKesehatan', () => {
    const src = bacaSrc('components/providers/DrawerProvider.tsx');
    expect(src).toContain('labelStatus');
    expect(src).toContain('labelKesehatan(');
    expect(src).not.toContain("teks: 'HEALTHY");
    expect(src).not.toContain("teks: 'DEGRADED'");
    expect(src).not.toContain("teks: 'UNHEALTHY'");
  });

  it('B-960: tiga permukaan permintaan memakai labelStatusBiaya, tanpa teks UNPRICED', () => {
    for (const rel of [
      'components/requests/RequestCardMobile.tsx',
      'components/requests/RequestTableRow.tsx',
      'components/requests/RequestInspectorModal.tsx',
    ]) {
      const src = bacaSrc(rel);
      expect(src, rel).toContain('labelStatusBiaya(');
      expect(src, rel).not.toMatch(/^\s*UNPRICED\s*$/m);
    }
  });
});

describe('sensus kanonisasi label lain (B-953, B-954, B-961, B-962)', () => {
  it('B-953: Observability memakai satu label kanonis Tingkat Kesalahan', () => {
    const src = bacaSrc('pages/Observability.tsx');
    expect(src).not.toContain('Tingkat Error');
    expect(src).not.toContain('(Error Rate)');
    expect(src).toContain("error_rate: 'observabilitas.tingkatKesalahan'");
  });

  it('B-954: permukaan log permintaan memakai kanonis Permintaan', () => {
    const umpan = bacaSrc('components/dashboard/LiveRequestsFeed.tsx');
    expect(umpan).toContain("t('dasbor.judulUmpan')");
    expect(umpan).not.toContain('Live Requests Feed');
    expect(umpan).not.toContain('Inspeksi request');
    expect(umpan).not.toContain('Jejak Audit Request');
    // Refaktor UI/UX Des 2026: kolom gabungan "Status & ID Permintaan"
    // dipecah; kepala tabel + kerangka berbagi KepalaTabelPermintaan.
    const kepala = bacaSrc('components/requests/KepalaTabelPermintaan.tsx');
    expect(kepala).toContain("t('permintaan.kolomStatus')");
    expect(kepala).toContain("t('permintaan.kolomId')");
    expect(bacaSrc('pages/Requests.tsx')).toContain('<KepalaTabelPermintaan />');
    expect(bacaSrc('components/requests/RequestTableSkeleton.tsx')).toContain('<KepalaTabelPermintaan />');
    expect(kamusId['permintaan.kolomStatus']).toBe('Status');
  });

  it('B-961: RuleCard mengambil label strategi dari LABEL_STRATEGI kanonis', () => {
    const src = bacaSrc('components/routing/RuleCard.tsx');
    expect(src).toContain('LABEL_STRATEGI');
    expect(src).not.toContain('Weighted Probabilistic');
    expect(src).not.toContain('Lowest-Latency First');
    expect(src).not.toContain('Lowest-Cost First');
  });

  it('B-962: sisa string Inggris permukaan utama terlokalisasi', () => {
    expect(bacaSrc('components/dashboard/DashboardHero.tsx')).toContain("t('dasbor.kontrolGateway')");
    expect(bacaSrc('components/layout/Header.tsx')).not.toContain('<span>API Docs</span>');
    const ikon = bacaSrc('components/providers/ProviderIcons.tsx');
    expect(ikon).not.toContain('Default port:');
    // PR-I3: teks preset kini kunci kamus — nilai id dikunci di kamus.
    expect(kamusId['penyedia.presetOllamaBantuanKunci']).toBe('Port bawaan: 11434');
    expect(kamusId['penyedia.presetLmStudioBantuanKunci']).toBe('Port bawaan: 1234');
    expect(kamusId['penyedia.presetVllmBantuanKunci']).toBe('Port bawaan: 8000');
    const grafik = bacaSrc('components/dashboard/TrafficChart.tsx');
    expect(grafik).not.toContain('P95 Latency (ms)');
    // Label metrik dipersingkat "Latensi" (instruksi Arpay 22 Nov
    // 2026); audit UI/UX Des 2026: nama tooltip persis "Latensi"
    // (umum.latensi), satuan ms ikut nilai — nilai tetap p95.
    expect(grafik).toContain("p95_latency_ms: t('umum.latensi')");
    expect(grafik).not.toContain('dasbor.latensiMs');
    const kred = bacaSrc('components/providers/CredentialsTab.tsx') + bacaSrc('components/providers/FormTambahKredensial.tsx') + bacaSrc('components/providers/KartuSesiOAuth.tsx') + bacaSrc('components/providers/PoolKredensialStandar.tsx');
    expect(kred).not.toContain("'Antigravity Session Token'");
    expect(kred).not.toContain("'Auth Login Credential'");
    expect(kred).not.toContain("'Primary API Key'");
  });
});

describe('label audit Reset Data (B-1676)', () => {
  it('memetakan aksi dan sumber daya catatan audit reset data', () => {
    // Catatan audit reset_data/database adalah satu-satunya baris
    // yang tersisa sesudah Reset Pabrik — label mentahnya tidak
    // boleh tampil sebagai snake_case di halaman Log Audit.
    expect(labelAksiAudit('reset_data')).toBe('Reset Data');
    expect(labelSumberDayaAudit('database')).toBe('Basis Data');
    expect(labelSumberDayaAudit('database_backup')).toBe('Cadangan Basis Data');
  });

  it('aksi dan sumber daya tak dikenal tetap tampil mentah', () => {
    expect(labelAksiAudit('aksi_belum_dikenal')).toBe('aksi_belum_dikenal');
    expect(labelSumberDayaAudit('sumber_belum_dikenal')).toBe('sumber_belum_dikenal');
  });
});

describe('label audit Uji Draf (B-1702)', () => {
  it('aksi test_draft tampil sebagai label Indonesia, bukan nama mentah', () => {
    // Temuan Neon Verifikasi Live PR #29: chip Log Audit untuk
    // peristiwa uji kirim dari draf webhook tampil 'test_draft'.
    // Aksi itu ditulis backend di internal/admin/automation.go
    // (writeAudit "test_draft" saat uji kirim draf preset tujuan,
    // PR #27). Pola korpus peta: test → 'Uji', test_ping →
    // 'Uji Ping', jadi test_draft → 'Uji Draf'.
    expect(labelAksiAudit('test_draft')).toBe('Uji Draf');
  });

  it('sensus: seluruh 52 aksi audit produksi terpetakan (tidak satu pun kembali mentah)', () => {
    // Sensus B-1702 dari sumber backend (angka dikoreksi ronde 1
    // Neon PR #33): 39 aksi literal writeAudit* di internal/ + 13
    // konstanta Action* di internal/database/repo/identity/audit.go
    // = 52. Delapan konstanta non-auth (provider.*, api_key.*,
    // routing.*, setting.*) terdefinisi tapi belum pernah dipanggil
    // di luar audit.go — peta tetap menguncinya supaya tidak tampil
    // mentah bila kelak tercatat.
    const aksiProduksi = [
      'auth.login',
      'auth.logout',
      'auth.login_failed',
      'auth.password_change',
      'auth.password_change_failed',
      'provider.create',
      'provider.update',
      'provider.delete',
      'api_key.create',
      'api_key.rotate',
      'api_key.revoke',
      'routing.update',
      'setting.update',
      'create',
      'update',
      'delete',
      'put',
      'toggle',
      'reset',
      'rotate',
      'revoke',
      'revoke_all_sessions',
      'revoke_sessions',
      'export',
      'restore',
      'reset_data',
      'flush',
      'lift',
      'unlock',
      'probe',
      'test',
      'test_ping',
      'test_draft',
      'trigger_job',
      'force_reset_password',
      'set_allowed',
      'set_pricing',
      'set_providers',
      'add_alias',
      'remove_alias',
      'attach_provider',
      'detach_provider',
      'add_provider_model',
      'configure',
      'connect_oauth',
      'delete_oauth_session',
      'refresh_oauth_session',
      'toggle_oauth_session',
      'provision',
      'sync_models',
      'update_credential_strategy',
      'update_egress_pool',
    ];
    expect(aksiProduksi).toHaveLength(52);
    for (const aksi of aksiProduksi) {
      expect(labelAksiAudit(aksi), aksi).not.toBe(aksi);
    }
  });
});
