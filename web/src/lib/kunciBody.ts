// Kunci gulir body bersama (B-1904 R2): satu penghitung di window
// dipakai semua lapisan (Drawer, Modal, Select sheet, CommandPalette,
// Sidebar mobile) agar lapisan bertumpuk tidak saling melepas kunci
// (B-929/B-934). Sebelumnya definisi yang sama disalin di lima berkas;
// semantik dipertahankan persis: pengambil pertama menyimpan nilai
// overflow asli, pelepas terakhir memulihkannya.

export function __acquireBodyLock(): void {
  window.__routexBodyLockCount = (window.__routexBodyLockCount || 0) + 1;
  if (window.__routexBodyLockCount === 1) {
    window.__routexBodyLockPrevOverflow = document.body.style.overflow;
  }
  document.body.style.overflow = 'hidden';
}

export function __releaseBodyLock(): void {
  const count = window.__routexBodyLockCount ?? 0;
  if (count <= 0) return;
  window.__routexBodyLockCount = count - 1;
  if (window.__routexBodyLockCount === 0) {
    document.body.style.overflow = window.__routexBodyLockPrevOverflow ?? '';
  }
}
