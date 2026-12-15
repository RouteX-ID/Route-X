import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { __acquireBodyLock, __releaseBodyLock } from './kunciBody';

// B-1904 R2: spec pengunci modul kunci body bersama. Perilaku
// komposisi lintas permukaan dikunci kunci-gulir-body.spec.tsx dan
// kunci-gulir-komposisi.spec.tsx; di sini semantik penghitungnya
// sendiri: simpan overflow asli pada pengambil pertama, pulihkan
// pada pelepas terakhir, tidak pernah negatif.

describe('kunciBody — penghitung bersama (B-1904 R2)', () => {
  beforeEach(() => {
    document.body.style.overflow = '';
    window.__routexBodyLockCount = 0;
    window.__routexBodyLockPrevOverflow = undefined;
  });
  afterEach(() => {
    document.body.style.overflow = '';
    window.__routexBodyLockCount = 0;
    window.__routexBodyLockPrevOverflow = undefined;
  });

  it('pengambil pertama menyimpan overflow asli; pelepas terakhir memulihkannya', () => {
    document.body.style.overflow = 'auto';
    __acquireBodyLock();
    expect(document.body.style.overflow).toBe('hidden');
    expect(window.__routexBodyLockPrevOverflow).toBe('auto');
    __acquireBodyLock();
    expect(window.__routexBodyLockCount).toBe(2);
    __releaseBodyLock();
    expect(document.body.style.overflow).toBe('hidden');
    __releaseBodyLock();
    expect(document.body.style.overflow).toBe('auto');
    expect(window.__routexBodyLockCount).toBe(0);
  });

  it('lepas berlebih tidak membuat penghitung negatif', () => {
    __releaseBodyLock();
    expect(window.__routexBodyLockCount).toBe(0);
    expect(document.body.style.overflow).toBe('');
  });

  it('lepas berlebih tidak menimpa overflow yang diubah pihak lain', () => {
    document.body.style.overflow = 'auto';
    __acquireBodyLock();
    __releaseBodyLock();
    expect(document.body.style.overflow).toBe('auto');
    document.body.style.overflow = 'scroll';
    __releaseBodyLock();
    expect(document.body.style.overflow).toBe('scroll');
    expect(window.__routexBodyLockCount).toBe(0);
  });
});
