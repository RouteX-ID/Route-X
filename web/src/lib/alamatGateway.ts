/**
 * Basis URL Gateway (tanpa /v1) untuk cuplikan dan tampilan.
 *
 * Sumbernya gateway_url yang dilaporkan API (hierarki tepercaya
 * backend: domain kustom → PUBLIC_URL → turunan request), BUKAN origin
 * dasbor — keduanya berbeda bila dasbor dibuka lewat alamat lain dari
 * tujuan CLI. gateway_url kanonik berujung /v1; pemanggil menambahkan
 * /v1 sendiri bila perlu. Origin dasbor hanya cadangan bila API belum
 * atau tidak melaporkan alamat yang dapat dipakai.
 */
export function basisGateway(gatewayUrl?: string | null): string {
  const dariApi = (gatewayUrl || '').trim().replace(/\/+$/, '');
  const basis = dariApi.endsWith('/v1') ? dariApi.slice(0, -3).replace(/\/+$/, '') : dariApi;
  if (/^https?:\/\/\S+$/.test(basis)) return basis;
  if (typeof window !== 'undefined') return window.location.origin;
  return 'http://localhost:8080';
}
