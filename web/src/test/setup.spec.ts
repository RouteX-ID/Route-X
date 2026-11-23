import { describe, it, expect } from "vitest";
import { waitFor } from "@testing-library/dom";

// Pengunci bawaan timeout asinkron bersama (Fase 43,
// B-788/B-789): keadaan yang baru menetap sesudah 1500 ms
// WAJIB ditemukan oleh waitFor TANPA timeout eksplisit —
// mustahil pada bawaan pustaka 1000 ms. Bila configure
// asyncUtilTimeout di src/test/setup.ts hilang atau
// melemah di bawah kebutuhan keluarga titik tunggu
// asinkron, test ini gagal.
describe("setup tes: bawaan timeout asinkron bersama", () => {
  it("waitFor tanpa timeout eksplisit menemukan keadaan yang menetap pada 1500 ms", async () => {
    let menetap = false;
    setTimeout(() => {
      menetap = true;
    }, 1500);
    await waitFor(() => expect(menetap).toBe(true));
  });
});
