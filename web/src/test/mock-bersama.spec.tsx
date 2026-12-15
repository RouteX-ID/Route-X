// B-1904 R1a: pengunci perilaku helper uji bersama.
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiErrorMock, bacaSumber, buatUseToastMock, Passthrough } from './mock-bersama';
import type { ApiError } from '../api/client';

describe('mock-bersama (B-1904 R1a/R1b)', () => {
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

  it('ApiErrorMock setia tanda tangan kelas asli', () => {
    const e = new ApiErrorMock(404, 'tidak_ditemukan', 'Tidak ada', 'id', 'kunci.x', { n: 1 });
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('ApiError');
    expect(e.status).toBe(404);
    expect(e.code).toBe('tidak_ditemukan');
    expect(e.message).toBe('Tidak ada');
    expect(e.param).toBe('id');
    expect(e.kunciPesan).toBe('kunci.x');
    expect(e.nilaiPesan).toEqual({ n: 1 });
    const polos = new ApiErrorMock(500, 'galat', 'Rusak');
    expect(polos.param).toBeUndefined();
    expect(polos.kunciPesan).toBeUndefined();
    // Paritas tipe: setiap argumen sah untuk kelas asli wajib sah untuk mock.
    const paritas = (...a: ConstructorParameters<typeof ApiError>) => new ApiErrorMock(...a);
    expect(paritas(400, 'x', 'y')).toBeInstanceOf(ApiErrorMock);
  });
});
