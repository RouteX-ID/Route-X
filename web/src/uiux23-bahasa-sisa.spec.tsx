import { kamusId } from './lib/bahasa/kamus-id';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ToastProvider } from './context/ToastContext';
import { APIKeyCard } from './components/apikeys/APIKeyCard';
import { QuickStartGuide } from './components/dashboard/QuickStartGuide';
import { PanelRuntime } from './components/health/PanelRuntime';
import { RequestInspectorModal } from './components/requests/RequestInspectorModal';
import type { APIKey, RequestLog, SystemOverview } from './types';
import { bacaSumber as baca } from './test/mock-bersama';

// Putaran Bersih UI/UX #23 — MR-4 (B-1164, B-1173..B-1187): Bahasa
// permukaan sisa — kata/istilah Inggris yang lolos dari sensus #22 di
// judul batas galat widget, drawer provision, batas galat global, panduan
// cepat, modal inspector, seksi observabilitas/telemetri, dialog
// pengaturan, tooltip CLI, tab domain, aria-label rotasi kunci, dan
// penanda grafik Observabilitas.
// Spec pengunci ditulis MERAH-DULU di atas basis ca0c90f4: sensus sumber
// (frasa lama hilang, padanan Indonesia tampil) + render komponen dengan
// pustaka ASLI — ToastProvider asli, FocusTrap-react asli lewat Modal —
// TANPA vi.mock apa pun di berkas ini.
//
// Keputusan yang dikunci di sini:
// - B-1164 (a) TERJEMAHKAN: "Navigasi Bilah Sisi" / "Panel Tajuk" /
//   "Bilah Sisi Navigasi" / "Perluas/Ciutkan Bilah Sisi" — mengikuti
//   preseden Breadcrumb→"Jalur navigasi" (B-1134) dan Command Palette→
//   "Palet Perintah Cepat" (B-1135): nama komponen berbahasa Inggris
//   yang tampil sebagai judul batas galat/tooltip/aria-label
//   diterjemahkan, bukan dipertahankan sebagai nama komponen.
// - B-1175 (a) "White Screen of Death" → "layar putih kosong" dan
//   "crash" → "kegagalan total": frasa deskriptif, bukan nama produk;
//   kalimat penjelasnya sudah berbahasa Indonesia penuh di luar dua
//   kata itu.
// - B-1186 "Rotasi kunci API untuk …": mengikuti label tombol yang
//   terlihat sendiri ("Rotasi"), bukan "Putar kunci API …" — aria-label
//   menggema label tampak agar pembaca layar konsisten.
// - B-1173: kata kerja "Deploy" → "Sebarkan" untuk aksi relay, tetapi
//   "diterapkan" untuk versi frontend (bukan "disebarkan").
// - "Deno Deploy" sebagai nama produk dan "Header" sebagai istilah HTTP
//   dipertahankan (penjaga di akhir berkas).

describe('B-1164: nama komponen layout diterjemahkan', () => {
  it('judul batas galat + aria-label + tooltip Sidebar/Header berbahasa Indonesia', () => {
    const app = baca('App.tsx');
    expect(app).not.toContain('title="Navigasi Sidebar"');
    expect(app).not.toContain('title="Header Panel"');
    expect(app).toContain("title={t('umum.batasNavigasi')}");
    expect(app).toContain("title={t('umum.batasPanelTajuk')}");
    const sidebar = baca('components/layout/Sidebar.tsx');
    expect(sidebar).not.toContain('aria-label="Sidebar Navigasi"');
    expect(sidebar).not.toContain("'Perluas Sidebar'");
    expect(sidebar).not.toContain("'Ciutkan Sidebar'");
    expect(sidebar).toContain("aria-label={t('navigasi.bilahSisi')}");
    expect(sidebar).toContain("t('navigasi.perluas')");
    expect(sidebar).toContain("t('navigasi.ciutkan')");
  });
});

describe('B-1173: kata kerja "Deploy" menjadi "Sebarkan" / "diterapkan"', () => {
  it('judul seksi + tombol provision + toast memakai "Sebarkan"/"disebarkan"', () => {
    const drawer = baca('components/egress/CloudProvisionDrawer.tsx');
    expect(drawer).not.toContain('Deploy Otomatis Relay Proksi Cloud');
    expect(drawer).not.toContain('Deploy & Hubungkan Cloudflare Otomatis');
    expect(drawer).not.toContain('Deploy & Hubungkan Deno Otomatis');
    expect(drawer).not.toContain('Script streaming relay berhasil di-deploy ke Deno.');
    expect(drawer).toContain('egress.sebarkanOtomatis'); expect(kamusId['egress.sebarkanOtomatis']).toContain('Sebarkan Otomatis Relay Proksi Cloud');
    expect(drawer).toContain('egress.sebarkanCf'); expect(kamusId['egress.sebarkanCf']).toContain('Sebarkan & Hubungkan Cloudflare Otomatis');
    expect(drawer).toContain('egress.sebarkanDeno'); expect(kamusId['egress.sebarkanDeno']).toContain('Sebarkan & Hubungkan Deno Otomatis');
    expect(drawer).toContain('egress.denoDisebarkan'); expect(kamusId['egress.denoDisebarkan']).toContain('Skrip relay streaming berhasil disebarkan ke Deno.');
    const egress = baca('pages/Egress.tsx');
    expect(egress).not.toContain('Deploy Otomatis Relay Proksi Cloud');
    expect(egress).toContain('egress.sebarkanOtomatis'); expect(kamusId['egress.sebarkanOtomatis']).toContain('Sebarkan Otomatis Relay Proksi Cloud');
  });

  it('versi frontend: "dideploy" menjadi "diterapkan"', () => {
    const src = baca('components/common/GlobalErrorBoundary.tsx');
    expect(src).not.toContain('Versi frontend baru telah dideploy ke server.');
    expect(src).toContain("t('umum.versiFrontendBaru')"); expect(kamusId['umum.versiFrontendBaru']).toContain('Versi frontend baru telah diterapkan ke server.');
  });
});

describe('B-1174: "Script"/"script" menjadi "Skrip"', () => {
  it('toast provision + prosa panduan memakai "Skrip"/"skrip"', () => {
    const drawer = baca('components/egress/CloudProvisionDrawer.tsx');
    expect(drawer).toContain('egress.denoDisebarkan'); expect(kamusId['egress.denoDisebarkan']).toContain('Skrip relay streaming berhasil disebarkan ke Deno.');
    const panduan = baca('components/dashboard/QuickStartGuide.tsx');
    expect(panduan).not.toContain('mengautentikasi aplikasi, script, dan CLI Anda.');
    expect(baca('lib/bahasa/kamus-id.ts')).toContain('mengautentikasi aplikasi, skrip, dan CLI Anda.');
  });
});

describe('B-1175: "crash" + "White Screen of Death" di batas galat global', () => {
  it('"crash total (White Screen of Death)" menjadi "kegagalan total (layar putih kosong)"', () => {
    const src = baca('components/common/GlobalErrorBoundary.tsx');
    expect(src).not.toContain('dicegah dari crash total (White Screen of Death)');
    expect(src).toContain("t('umum.pengecualianRender')"); expect(kamusId['umum.pengecualianRender']).toContain('dicegah dari kegagalan total (layar putih kosong)');
  });
});

describe('B-1176: label tab "Shell Env" menjadi "Variabel Shell"', () => {
  it('label tab di sumber berbahasa Indonesia', () => {
    const src = baca('components/dashboard/QuickStartGuide.tsx');
    expect(src).not.toContain("label: 'Shell Env'");
    expect(src).toContain('label: labelShell');
  });

  it('render: tab "Variabel Shell" tampil, "Shell Env" tidak ada', () => {
    render(
      <ToastProvider>
        <QuickStartGuide onNavigate={vi.fn()} collapsed={false} onToggleCollapse={vi.fn()} />
      </ToastProvider>,
    );
    expect(screen.getByText('Variabel Shell')).toBeInTheDocument();
    expect(screen.queryByText('Shell Env')).not.toBeInTheDocument();
  });
});

describe('B-1177: "Timeline" menjadi "Linimasa" di modal inspector', () => {
  it('judul modal + label tab di sumber berbahasa Indonesia', () => {
    const src = baca('components/requests/RequestInspectorModal.tsx');
    expect(src).not.toContain('Detail Permintaan & Timeline Peristiwa');
    expect(src).not.toContain('Timeline Peristiwa (Failover &amp; Percobaan)');
    expect(src).toContain('permintaan.inspectorJudul'); expect(kamusId['permintaan.inspectorJudul']).toContain('Detail Permintaan & Linimasa Peristiwa');
    expect(src).toContain('permintaan.linimasa'); expect(kamusId['permintaan.linimasa']).toContain('Linimasa Peristiwa (Failover & Percobaan)');
  });

  it('render: judul + tab "Linimasa Peristiwa" tampil, "Timeline" tidak ada', () => {
    render(
      <ToastProvider>
        <RequestInspectorModal
          isOpen
          onClose={() => {}}
          request={MOCK_REQUEST}
          events={[]}
          payload={null}
        />
      </ToastProvider>,
    );
    expect(screen.getByText('Detail Permintaan & Linimasa Peristiwa')).toBeInTheDocument();
    expect(screen.getByText('Linimasa Peristiwa (Failover & Percobaan)')).toBeInTheDocument();
    expect(screen.queryByText(/Timeline/)).not.toBeInTheDocument();
  });
});

describe('B-1178: label tab "HTTP Headers" menjadi "Header HTTP"', () => {
  it('label tab di sumber berbahasa Indonesia', () => {
    const src = baca('components/requests/RequestInspectorModal.tsx');
    expect(src).not.toContain('<span>HTTP Headers</span>');
    expect(src).not.toContain("label: 'HTTP Headers'");
    // Refaktor UI/UX Des 2026: tab inspektor dirender dari satu larik
    // (kontrol segmen); labelnya kini literal di larik itu.
    expect(src).toContain("label: 'Header HTTP'");
  });

  it('render: tab "Header HTTP" tampil', () => {
    render(
      <ToastProvider>
        <RequestInspectorModal
          isOpen
          onClose={() => {}}
          request={MOCK_REQUEST}
          events={[]}
          payload={null}
        />
      </ToastProvider>,
    );
    expect(screen.getByText('Header HTTP')).toBeInTheDocument();
    expect(screen.queryByText('HTTP Headers')).not.toBeInTheDocument();
  });
});

describe('B-1179: aria-label tablist "inspector" menjadi "pemeriksa"', () => {
  it('aria-label tablist di sumber berbahasa Indonesia', () => {
    const src = baca('components/requests/RequestInspectorModal.tsx');
    expect(src).not.toContain('aria-label="Tab konten inspector"');
    expect(src).toContain('permintaan.tabKontenAria'); expect(kamusId['permintaan.tabKontenAria']).toContain('Tab konten pemeriksa');
  });

  it('render: tablist ber-aria-label "Tab konten pemeriksa"', () => {
    render(
      <ToastProvider>
        <RequestInspectorModal
          isOpen
          onClose={() => {}}
          request={MOCK_REQUEST}
          events={[]}
          payload={null}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole('tablist', { name: 'Tab konten pemeriksa' })).toBeInTheDocument();
  });
});

describe('B-1180: "offline!" menjadi "luring!" di pesan diagnostik', () => {
  it('pesan hasil uji di sumber memakai "luring!"', () => {
    // Refaktor UI/UX Des 2026: toast hasil uji kini di hook
    // health/useUjiLangsung (pecahan SystemHealthSection).
    const src = baca('components/health/useUjiLangsung.ts');
    expect(src).not.toContain('} offline!');
    expect(src).toContain("t('observabilitas.toastLuring'");
  });
});

describe('B-1181: "API native" menjadi "API bawaan"', () => {
  it('prosa keunggulan Deno Deploy Relay memakai "bawaan"', () => {
    const src = baca('components/egress/CloudProvisionDrawer.tsx');
    expect(src).not.toContain('Didukung Web Streams API native tanpa batas timeout 30 detik.');
    expect(src).toContain('egress.keunggulanDenoIsi'); expect(kamusId['egress.keunggulanDenoIsi']).toContain('Didukung Web Streams API bawaan tanpa batas timeout 30 detik.');
  });
});

describe('B-1182: satuan "cores" menjadi "inti"', () => {
  // Refaktor UI/UX Des 2026: SystemTelemetrySection dilebur ke panel
  // Runtime Kesehatan Sistem — kuota CPU kini sub-nilai butir CPU proksi.
  it('lencana batas CPU di sumber memakai "inti"', () => {
    const src = baca('components/health/PanelRuntime.tsx');
    expect(src).not.toContain('} cores`');
    expect(src).toContain("'dasbor.intiLain'");
  });

  it('render: lencana menampilkan "2,5 inti", bukan "cores"', () => {
    render(<PanelRuntime overview={MOCK_OVERVIEW} diag={null} />);
    expect(screen.getByText('2,5 inti')).toBeInTheDocument();
    expect(screen.queryByText(/cores/)).not.toBeInTheDocument();
  });
});

describe('B-1183: "IP publik default" menjadi "IP publik bawaan"', () => {
  it('dialog konfirmasi lepas domain memakai "bawaan"', () => {
    const src = baca('pages/Settings.tsx');
    expect(src).not.toContain('mengembalikan akses ke IP publik default?');
    expect(src).toContain("message: t('pengaturan.lepasDomainPesan')"); expect(kamusId['pengaturan.lepasDomainPesan']).toContain('mengembalikan akses ke IP publik bawaan?');
  });
});

describe('B-1184: "(test token)" menjadi "(token uji)"', () => {
  it('tooltip uji sambungan CLI memakai "(token uji)"', () => {
    const src = baca('components/cli/CLIToolCard.tsx');
    expect(src).not.toContain('Uji sambungan inferensi nyata (test token) ke endpoint Route-X');
    expect(src).toContain("title={t('cli.ujiSambunganTitle')}"); expect(kamusId['cli.ujiSambunganTitle']).toBe('Uji sambungan inferensi nyata (token uji) ke endpoint Route-X');
  });
});

describe('B-1185: "Web Panel:" menjadi "Panel Web:"', () => {
  it('label baris URL panel web di tab Domain memakai urutan Indonesia', () => {
    const src = baca('components/settings/DomainTab.tsx');
    expect(src).not.toContain('>Web Panel:</span>');
    expect(src).toContain(">{t('pengaturan.panelWeb')}</span>"); expect(kamusId['pengaturan.panelWeb']).toBe('Panel Web:');
  });
});

describe('B-1186: "Putar rotasi" menjadi "Rotasi kunci API"', () => {
  it('aria-label tombol rotasi di sumber mengikuti label tombol "Rotasi"', () => {
    const src = baca('components/apikeys/APIKeyCard.tsx');
    expect(src).not.toContain('Putar rotasi kunci API untuk');
    expect(src).toContain("t('kunciApi.rotasiKunciAria'");
  });

  it('render: tombol rotasi ber-aria-label "Rotasi kunci API untuk Kunci Uji"', () => {
    const kunci: APIKey = {
      id: 'key-1',
      name: 'Kunci Uji',
      masked_key: 'sk-••••1234',
      scopes: [],
      allowed_models: [],
      allowed_providers: [],
      enabled: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    render(
      <ToastProvider>
        <APIKeyCard
          apiKey={kunci}
          onOpenAllowed={() => {}}
          onRotate={() => {}}
          onToggleEnabled={() => {}}
          onDelete={() => {}}
        />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Detail kunci/ }));
    expect(
      screen.getByLabelText('Rotasi kunci API untuk Kunci Uji'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/Putar rotasi/)).not.toBeInTheDocument();
  });
});

describe('B-1187: "Tingkat error" menjadi "Tingkat galat"', () => {
  it('penanda grafik Observabilitas memakai "Tingkat galat"', () => {
    const src = baca('pages/Observability.tsx');
    expect(src).not.toContain('Tingkat error belum terukur');
    expect(src).toContain("t('observabilitas.tingkatGalatBelumTerukur')");
  });
});

describe('Batas MR-4 (penjaga): yang dinyatakan dipertahankan tetap ada', () => {
  it('"Deno Deploy" sebagai nama produk dipertahankan', () => {
    const src = baca('components/egress/CloudProvisionDrawer.tsx');
    expect(src).toContain('Deno Deploy');
  });

  it('"Header" sebagai istilah HTTP dipertahankan di isi tab inspector', () => {
    const src = baca('components/requests/RequestInspectorModal.tsx');
    expect(src).toContain('permintaan.headerPermintaan'); expect(kamusId['permintaan.headerPermintaan']).toContain('Header Permintaan:');
    expect(src).toContain('permintaan.headerRespons'); expect(kamusId['permintaan.headerRespons']).toContain('Header Respons:');
  });
});

const MOCK_REQUEST: RequestLog = {
  id: 'req-1',
  request_id: 'req-uuid-1',
  provider_id: 'openai-main',
  provider_name: 'OpenAI Production',
  model_id: 'gpt-4o',
  requested_model: 'gpt-4o',
  status_code: 200,
  duration_ms: 180,
  prompt_tokens: 150,
  completion_tokens: 200,
  total_tokens: 350,
  cost_usd: '0.000700',
  client_ip: '192.168.1.10',
  is_stream: false,
  created_at: '2026-09-25T10:00:00Z',
};

const MOCK_OVERVIEW: SystemOverview = {
  pid: 1,
  os_arch: 'linux/amd64',
  uptime_seconds: 3600,
  go_version: 'go1.27.3',
  in_flight_requests: 0,
  process_rss_bytes: 1024,
  host_ram_total_bytes: 1024,
  host_ram_used_bytes: 512,
  container_ram_bytes: 1024,
  go_heap_bytes: 1024,
  go_sys_bytes: 1024,
  stack_inuse_bytes: 1024,
  num_gc: 1,
  net_total_bytes: 1024,
  net_recv_bytes: 512,
  net_sent_bytes: 512,
  net_rate_mb_s: 0,
  net_recv_rate_mb_s: 0,
  net_sent_rate_mb_s: 0,
  egress_total_routes: 0,
  egress_http_count: 0,
  egress_active_mode: 'langsung',
  container_cpu_cap: 2.5,
  proxy_cpu_pct: 0,
  host_cpu_pct: 0,
  num_goroutine: 10,
};
