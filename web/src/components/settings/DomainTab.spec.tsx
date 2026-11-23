import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DomainTab } from './DomainTab';
import type { DomainTabProps } from './types';
import type { DomainConfig } from '../../types';

// B-546: cabang basi DomainTab berpenanda PERSISTEN — muatan
// berhasil sebelumnya masih tampil (data menang), tetapi
// penyegaran terakhir yang gagal tidak boleh hanya tampil
// sebagai toast sesaat di halaman induk sementara lencana
// "Aktif & Terlindungi"/"DNS Terverifikasi" tetap definitif.

const CONFIG_AKTIF: DomainConfig = {
  domain: 'ai.contoh.id',
  mode: 'letsencrypt',
  status: 'active',
  public_url: 'https://ai.contoh.id',
  base_url: 'https://ai.contoh.id/v1',
  server_ip: '203.0.113.10',
  dns_matched: true,
};

const propsDasar = (sebagian: Partial<DomainTabProps>): DomainTabProps => ({
  domainConfig: null,
  inputDomain: '',
  inputMode: 'letsencrypt',
  isDomainLoading: false,
  isDomainSaving: false,
  isDomainDeleting: false,
  domainFeedback: null,
  domainError: null,
  serverIP: '203.0.113.10',
  setInputDomain: vi.fn(),
  setInputMode: vi.fn(),
  onRefresh: vi.fn(),
  onSaveDomain: vi.fn((e: React.FormEvent) => e.preventDefault()),
  onDeleteDomain: vi.fn(),
  ...sebagian,
});

describe('DomainTab — penanda cabang basi (B-546)', () => {
  it('konfigurasi ada + segarkan terakhir gagal → penanda basi PERSISTEN tampil di samping lencana definitif', () => {
    render(
      <DomainTab
        {...propsDasar({
          domainConfig: CONFIG_AKTIF,
          inputDomain: 'ai.contoh.id',
          domainError: 'jaringan putus',
        })}
      />,
    );
    expect(screen.getByText('Aktif & Terlindungi')).toBeInTheDocument();
    expect(
      screen.getByText(/Segarkan terakhir gagal: jaringan putus Status di bawah adalah data terakhir yang berhasil dimuat/),
    ).toBeInTheDocument();
  });

  it('konfigurasi ada + tanpa galat → tidak ada penanda basi', () => {
    render(
      <DomainTab
        {...propsDasar({ domainConfig: CONFIG_AKTIF, inputDomain: 'ai.contoh.id' })}
      />,
    );
    expect(screen.queryByText(/Segarkan terakhir gagal/)).not.toBeInTheDocument();
    expect(screen.queryByText(/belum dapat dimuat/)).not.toBeInTheDocument();
  });

  it('tanpa konfigurasi + galat → banner gagal-muat B-451 tetap yang tampil (bukan penanda basi)', () => {
    render(
      <DomainTab {...propsDasar({ domainConfig: null, domainError: 'jaringan putus' })} />,
    );
    expect(screen.getByText(/Konfigurasi domain belum dapat dimuat/)).toBeInTheDocument();
    expect(screen.queryByText(/Segarkan terakhir gagal/)).not.toBeInTheDocument();
  });
});

describe('DomainTab — tombol submit nonaktif selama simpan berjalan (B-842)', () => {
  // Perwakilan geometri ketiga kelompok B-842: tombol submit DI DALAM
  // formulir, keadaan pending milik induk (Settings) yang disetel
  // serempak sebelum await API pertamanya. Yang dikunci di sini adalah
  // kabelnya: prop isDomainSaving → tombol nonaktif (Button bersama:
  // disabled || isLoading) — selama nonaktif, klik maupun implicit
  // submission tidak dapat mengirim ulang (HTML Standard §4.10.22.2).
  it('isDomainSaving=true membuat tombol submit nonaktif', () => {
    render(<DomainTab {...propsDasar({ isDomainSaving: true })} />);
    expect(
      screen.getByRole('button', { name: /Verifikasi & Aktifkan HTTPS/ }),
    ).toBeDisabled();
  });

  it('isDomainSaving=false membuat tombol submit aktif', () => {
    render(<DomainTab {...propsDasar({ isDomainSaving: false })} />);
    expect(
      screen.getByRole('button', { name: /Verifikasi & Aktifkan HTTPS/ }),
    ).not.toBeDisabled();
  });
});

describe('DomainTab — asosiasi feedback simpan ke field (B-840)', () => {
  it('feedback galat ber-id "domain-feedback" dan dirujuk input custom-domain', () => {
    render(
      <DomainTab
        {...propsDasar({
          domainFeedback: { type: 'error', message: 'Nama domain tidak sah.' },
        })}
      />,
    );
    const feedback = screen.getByRole('alert');
    expect(feedback).toHaveAttribute('id', 'domain-feedback');
    const input = screen.getByLabelText(/Nama Domain FQDN/);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'domain-feedback');
  });

  it('tanpa feedback, input tidak merujuk dan tidak invalid', () => {
    render(<DomainTab {...propsDasar({})} />);
    const input = screen.getByLabelText(/Nama Domain FQDN/);
    expect(input).not.toHaveAttribute('aria-describedby');
    expect(input).not.toHaveAttribute('aria-invalid');
  });
});

describe('DomainTab — penanda wajib dua arah field domain (B-936)', () => {
  it('label berasterisk dan input custom-domain ber-atribut required', () => {
    render(<DomainTab {...propsDasar({})} />);
    expect(screen.getByText('Nama Domain FQDN *')).toBeInTheDocument();
    const input = screen.getByLabelText(/Nama Domain FQDN/);
    expect(input).toHaveAttribute('required');
  });
});

describe('DomainTab — urutan footer selaras DOM/visual/tab (B-862)', () => {
  it('tombol submit mendahului Lepas Domain dalam DOM dan wadah tanpa flex-col-reverse', () => {
    render(
      <DomainTab
        {...propsDasar({
          domainConfig: CONFIG_AKTIF,
          inputDomain: 'ai.contoh.id',
        })}
      />
    );
    const submit = screen.getByRole('button', { name: /Perbarui & Verifikasi Domain/ });
    const lepas = screen.getByRole('button', { name: /Lepas Domain/ });
    // DOCUMENT_POSITION_FOLLOWING pada lepas terhadap submit berarti
    // lepas datang SESUDAH submit dalam urutan DOM (= urutan tab).
    expect(
      submit.compareDocumentPosition(lepas) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const wadah = submit.parentElement;
    expect(wadah?.className).not.toContain('flex-col-reverse');
    expect(wadah?.className).toContain('flex-col');
  });
});
