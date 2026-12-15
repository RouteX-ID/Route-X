// B-1904 R1a: pengunci perilaku helper uji bersama.
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { bacaSumber, buatUseToastMock, Passthrough } from './mock-bersama';

describe('mock-bersama (B-1904 R1a)', () => {
  it('bawaan: empat metode + showToast vi.fn, confirmModal true', async () => {
    const useToast = buatUseToastMock();
    const { toast, showToast, confirmModal } = useToast();
    toast.success('halo');
    showToast('info', 'halo');
    expect(toast.success).toHaveBeenCalledWith('halo');
    expect(showToast).toHaveBeenCalledWith('info', 'halo');
    await expect(confirmModal({ title: 't', message: 'm' })).resolves.toBe(true);
    // Instans sama pada panggilan berikutnya (spy stabil per factory).
    expect(useToast().toast).toBe(toast);
  });

  it('spy eksternal diteruskan apa adanya', async () => {
    const success = vi.fn();
    const confirmModal = vi.fn(async () => false);
    const useToast = buatUseToastMock(() => ({ success, confirmModal }));
    expect(useToast().toast.success).toBe(success);
    await expect(useToast().confirmModal({ title: 't', message: 'm' })).resolves.toBe(false);
  });

  it('confirmModal vi.fn() eksplisit tetap undefined', () => {
    const useToast = buatUseToastMock(() => ({ confirmModal: vi.fn() }));
    expect(useToast().confirmModal({ title: 't', message: 'm' })).toBeUndefined();
  });

  it('objek toast utuh menang atas spy per-metode', () => {
    const toast = { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() };
    const useToast = buatUseToastMock(() => ({ toast, success: vi.fn() }));
    expect(useToast().toast).toBe(toast);
  });

  it('thunk spy dievaluasi malas, sekali', () => {
    let panggilan = 0;
    const success = vi.fn();
    const useToast = buatUseToastMock(() => {
      panggilan += 1;
      return { success };
    });
    expect(panggilan).toBe(0);
    expect(useToast().toast.success).toBe(success);
    useToast();
    expect(panggilan).toBe(1);
  });

  it('Passthrough meneruskan children', () => {
    render(
      <Passthrough>
        <span>isi-anak</span>
      </Passthrough>,
    );
    expect(screen.getByText('isi-anak')).toBeTruthy();
  });

  it('bacaSumber membaca relatif web/src', () => {
    expect(bacaSumber('test/mock-bersama.ts')).toContain('buatUseToastMock');
  });
});
