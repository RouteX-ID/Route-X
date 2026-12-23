import { fireEvent, screen, within } from '@testing-library/react';

// Tahap 4 refaktor UI/UX: aksi dan rincian kunci API hidup di drawer
// Detail per baris. Helper ini membuka detail kunci `nama` dan
// mengembalikan kueri yang dibatasi ke drawer itu.
export async function bukaDetailKunci(nama = 'Kunci Uji') {
  fireEvent.click(await screen.findByRole('button', { name: `Detail kunci ${nama}` }));
  return within(await screen.findByRole('dialog', { name: nama }));
}
