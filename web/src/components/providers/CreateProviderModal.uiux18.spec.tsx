import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CreateProviderModal } from './CreateProviderModal';
import type { api as ApiClient } from '../../api/client';

// B-1024 (Putaran Bersih UI/UX #18, Lane 3 K-06): label "Nama Akun /
// Label Kredensial *" + required adalah penanda wajib SEMU — kedua
// jalur simpan modal ini mengganti label kosong dengan nama bawaan
// (`Kredensial #…` / 'Kunci API Utama'). Penanda disamakan dengan
// perilaku nyata: '*' dan required dicabut, bawaan dinyatakan di
// teks bantu. Spec ini MERAH di basis dan HIJAU sesudah perbaikan.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { default: Passthrough };
});

vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

const toastStub = { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() };

describe('CreateProviderModal — penanda label kredensial jujur (B-1024)', () => {
  it('label tanpa asterisk, input tanpa required, teks bantu menyatakan bawaan', () => {
    render(
      <CreateProviderModal
        isOpen={true}
        onClose={vi.fn()}
        selectedPreset={null}
        providers={[]}
        egressPools={[]}
        loadData={vi.fn(async () => undefined)}
        handleOpenDrawer={vi.fn()}
        toast={toastStub}
        api={{} as unknown as typeof ApiClient}
      />,
    );
    expect(screen.getByText('Nama Akun / Label Kredensial')).toBeInTheDocument();
    expect(screen.queryByText('Nama Akun / Label Kredensial *')).toBeNull();
    const input = document.getElementById('provider-account-label') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.required).toBe(false);
    expect(screen.getByText(/Boleh dikosongkan/)).toBeInTheDocument();
  });
});
