// Setup global tes frontend: matcher jest-dom untuk assert DOM.
import "@testing-library/jest-dom";
import { configure } from "@testing-library/dom";

// B-788/B-789 (Fase 43): timeout bawaan utilitas asinkron
// pustaka (1000 ms) terlalu sempit untuk titik tunggu
// keadaan yang dimuat asinkron di bawah beban CPU berat —
// keluarga flake B-760/B-785 berulang di titik-titik yang
// masih memakainya (enumerasi Fase 43: 453 dari 468 titik
// tunggu di 60 berkas spec). Bawaan BERSAMA dinaikkan ke
// 10000 ms, sejajar timeout eksplisit per-titik yang sudah
// terbukti; timeout eksplisit per panggilan tetap menang.
// Dikunci oleh src/test/setup.spec.ts: bila baris ini
// hilang atau melemah, test pengunci itu gagal.
configure({ asyncUtilTimeout: 10000 });
