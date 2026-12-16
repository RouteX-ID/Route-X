package cliconfig

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// shellQuote mengutip nilai environment untuk shell POSIX tanpa membuka ruang
// ekspansi command, variabel, atau pemutusan perintah.
func shellQuote(value string) (string, error) {
	if strings.ContainsAny(value, "\x00\r\n") {
		return "", fmt.Errorf("nilai environment memuat karakter terlarang")
	}
	return "'" + strings.ReplaceAll(value, "'", `'"'"'`) + "'", nil
}

// kunciMapTerurut mengembalikan kunci map dalam urutan abjad yang
// deterministik (B-281): iterasi map Go bersifat acak, sehingga
// berkas yang disusun dari map yang sama bisa berbeda byte antar
// dua lari identik — diff berisik dan uji idempotensi byte gagal
// sesekali. Pola yang sama sudah dipakai susunKontenKeyEnv.
func kunciMapTerurut(vars map[string]string) []string {
	kunci := make([]string, 0, len(vars))
	for k := range vars {
		kunci = append(kunci, k)
	}
	sort.Strings(kunci)
	return kunci
}

// buildSnippet menyusun teks export shell untuk terminal.
func (m *Manager) buildSnippet(vars map[string]string) string {
	var sb strings.Builder
	for _, k := range kunciMapTerurut(vars) {
		v := vars[k]
		quoted, err := shellQuote(v)
		if err != nil {
			continue
		}
		sb.WriteString(fmt.Sprintf("export %s=%s\n", k, quoted))
	}
	return strings.TrimRight(sb.String(), "\n")
}

// diawaliShebangBash melaporkan apakah baris PERTAMA berkas
// adalah shebang bash (B-736): "#!/bin/bash" persis, atau
// diikuti spasi/tab lalu argumen ("#!/bin/bash -e"); CR penutup
// baris pada berkas CRLF ditoleransi. Jalur lain yang kebetulan
// berawalan sama ("#!/bin/bashrc") BUKAN shebang bash dan tidak
// dihitung — berkas semacam itu menempuh cabang tempel-header
// B-704 seperti berkas tanpa shebang lain.
func diawaliShebangBash(konten string) bool {
	baris := konten
	if idx := strings.Index(baris, "\n"); idx >= 0 {
		baris = baris[:idx]
	}
	baris = strings.TrimSuffix(baris, "\r")
	return baris == "#!/bin/bash" ||
		strings.HasPrefix(baris, "#!/bin/bash ") ||
		strings.HasPrefix(baris, "#!/bin/bash\t")
}

// sudahMemuatKeyEnv melaporkan apakah isi skrip SUDAH memuat
// baris pemuat key.env SUNGGUHAN: sebuah perintah source/titik
// yang benar-benar memuat berkas .routex/key.env saat skrip
// dijalankan. Penyebutan string "key.env" di tempat lain —
// komentar, nilai ekspor, catatan migrasi — BUKAN pemuat:
// gerbang substring lama tertipu penyebutan semacam itu
// sehingga baris pemuat tak pernah terpasang tetapi Configure
// melaporkan sukses (sukses-tanpa-fungsi, B-743). Sejak Fase
// 39 (B-747…B-751) penilaiannya adalah PENILAIAN ARGUMEN atas
// tokenisasi shell utuh — lihat penilai_pemuat.go untuk model
// dan keputusan sadarnya.
func sudahMemuatKeyEnv(konten string) bool {
	return skripMemuatKeyEnv(konten)
}

// barisMemuatKeyEnv menilai SATU baris sebagai fragmen skrip
// dengan penilai yang sama (dipakai penilaian per baris di
// test). Baris pemeriksa keberadaan semata ("if [ -f ... ]")
// tanpa perintah muat tidak dihitung — pemuat yang hilang
// separuh tetap diperbaiki.
func barisMemuatKeyEnv(baris string) bool {
	return skripMemuatKeyEnv(baris)
}

// syncGlobalEnvScript memperbarui berkas skrip lingkungan terpadu ~/.routex/cli-env.sh.
func (m *Manager) syncGlobalEnvScript(homeDir string, tool ToolDef, vars map[string]string) error {
	if homeDir == "" {
		return nil
	}

	routexDir := filepath.Join(homeDir, ".routex")
	if err := os.MkdirAll(routexDir, 0755); err != nil {
		return err
	}

	envFile := filepath.Join(routexDir, "cli-env.sh")

	// Baca konten lama jika ada. B-494: lewat bacaReguler — cli-env.sh
	// adalah berkas milik Route-X sendiri yang dibaca pada SETIAP
	// Configure; FIFO di jalurnya menggantungkan Configure sambil
	// memegang mutex manajer. Berkas khusus ditolak bernama di sini
	// (tulisAtomik di bawah juga akan menolaknya, tetapi gagal di
	// baca lebih jujur daripada membangun konten pengganti dulu).
	var existing string
	if data, err := bacaReguler(envFile); err == nil {
		existing = string(data)
	} else if errors.Is(err, errBerkasKhusus) {
		// B-1592: penolakan berkas khusus adalah keadaan berkas milik
		// pengguna yang bisa ia perbaiki dari pesannya — kelas validasi
		// (B-1547), bukan 500 generik. Sentinel dipertahankan di titik
		// produksi (bacaReguler) karena pemanggil membedakan perilaku
		// darinya; konversi jenis terjadi di sini, di batas penerusan.
		return &ValidationError{Message: err.Error()}
	}

	header := "#!/bin/bash\n# Route-X Personal AI Gateway - CLI Environments\n# Muat skrip ini dengan: source ~/.routex/cli-env.sh\n\nif [ -f \"$HOME/.routex/key.env\" ]; then\n    . \"$HOME/.routex/key.env\"\nfi\n\n"
	if existing == "" {
		existing = header
	} else if !diawaliShebangBash(existing) {
		// B-704: berkas ADA tetapi tidak berawalan shebang bash
		// (dibuat tangan tanpa shebang, terpotong, atau ditulis
		// tool lain): isinya adalah isi PENGGUNA — header
		// ditempel DI ATASNYA, bukan menggantikannya. Versi
		// lama memakai cabang ini untuk mengganti SELURUH isi
		// secara senyap (Configure sukses, ekspor pengguna
		// hilang tanpa catatan).
		existing = header + existing
	} else if !sudahMemuatKeyEnv(existing) {
		// B-736: berkas berawalan shebang bash tetapi pemuat
		// key.env belum terpasang — ganti SELURUH baris shebang
		// pertamanya dengan header kanonis. Versi lama mengganti
		// teks persis "#!/bin/bash\n", yang meleset pada dua
		// varian sah — shebang berargumen ("#!/bin/bash -e") dan
		// shebang ber-CRLF ("#!/bin/bash\r\n") — sehingga
		// penggantiannya no-op SENYAP: isi lama lestari, tetapi
		// pemuat key.env tak pernah terpasang sementara
		// Configure melaporkan sukses (sukses-tanpa-fungsi).
		// B-743: keputusan "belum terpasang" diuji terhadap
		// baris pemuat SUNGGUHAN (sudahMemuatKeyEnv), bukan
		// keberadaan substring "key.env" di mana pun — gerbang
		// substring tertipu penyebutan di komentar/nilai ekspor
		// dan mengulangi no-op senyap yang sama pada cabang ini.
		if idx := strings.Index(existing, "\n"); idx >= 0 {
			existing = header + existing[idx+1:]
		} else {
			// Berkas hanya berisi baris shebang itu sendiri.
			existing = header
		}
	}

	markerStart := fmt.Sprintf("# --- BEGIN ROUTE-X %s ---", strings.ToUpper(tool.ID))
	markerEnd := fmt.Sprintf("# --- END ROUTE-X %s ---", strings.ToUpper(tool.ID))

	adaSeksi := strings.Contains(existing, markerStart) && strings.Contains(existing, markerEnd)

	newContent := ""
	if len(vars) == 0 {
		// B-1587: tool yang menyumbang NOL baris env (opencode/
		// crush/cline sesudah B-1585) tidak meninggalkan pasangan
		// penanda seksi kosong di cli-env.sh — penanda tanpa isi
		// menyiratkan seksi yang sebenarnya tidak ada. Seksi lama
		// dari tulisan gaya lama dibersihkan sekalian (penanda
		// DAN isinya) supaya tidak tertinggal sebagai baris basi;
		// seksi tool lain di berkas yang sama tidak disentuh.
		newContent = existing
		if adaSeksi {
			before := existing[:strings.Index(existing, markerStart)]
			after := existing[strings.Index(existing, markerEnd)+len(markerEnd):]
			if strings.HasSuffix(before, "\n") && strings.HasPrefix(after, "\n") {
				after = after[1:]
			}
			newContent = before + after
		}
	} else {
		var block strings.Builder
		block.WriteString(markerStart + "\n")
		for _, k := range kunciMapTerurut(vars) {
			v := vars[k]
			quoted, err := shellQuote(v)
			if err != nil {
				return err
			}
			block.WriteString(fmt.Sprintf("export %s=%s\n", k, quoted))
		}
		block.WriteString(markerEnd)

		if adaSeksi {
			before := existing[:strings.Index(existing, markerStart)]
			after := existing[strings.Index(existing, markerEnd)+len(markerEnd):]
			newContent = before + block.String() + after
		} else {
			newContent = existing + "\n" + block.String() + "\n"
		}
	}

	// Hapus assignment API key legacy dari file host, lalu batasi izin file.
	newContent = m.removeAPIKeysFromScript(newContent)
	if err := tulisAtomik(envFile, []byte(newContent), 0600); err != nil {
		return err
	}

	return m.ensureShellAutoLoad(homeDir)
}

// hookShellTerpasang menilai hook shell rc Route-X terpasang
// hanya bila STRUKTUR blok terkelolanya utuh (B-1423): baris
// penanda awal, baris pemuat cli-env.sh, lalu baris penanda
// akhir, berurutan. Versi lama memakai strings.Contains atas
// nama penanda saja di ensureShellAutoLoad, sehingga penyebutan
// di komentar (mis. catatan pengguna yang sudah mencabut
// hook-nya) dianggap terpasang: hook tak pernah dipasang tetapi
// Configure melaporkan sukses (kelas B-743). Berkas rc adalah
// skrip shell, bukan YAML, jadi pemecahan barisnya memakai
// pemisah baris biasa (SplitSeq).
func hookShellTerpasang(data string) bool {
	tahap := 0 // 0: cari penanda awal, 1: cari baris pemuat, 2: cari penanda akhir
	for baris := range strings.SplitSeq(data, "\n") {
		baris = strings.TrimSpace(baris)
		switch tahap {
		case 0:
			if baris == penandaHookAwal {
				tahap = 1
			}
		case 1:
			if baris == barisPemuatHook {
				tahap = 2
			}
		case 2:
			if baris == penandaHookAkhir {
				return true
			}
		}
	}
	return false
}

// Penanda dan isi kanonik blok hook rc Route-X (B-1590): satu-satunya
// sumber kebenaran bentuk blok yang ditulis pasangHook, dipakai
// penilai struktural di atas dan penilai rentang blok di bawah.
const (
	penandaHookAwal  = "# >>> Route-X AI Gateway CLI Auto-Loader >>>"
	penandaHookAkhir = "# <<< Route-X AI Gateway CLI Auto-Loader <<<"
	barisPemuatHook  = ". \"$HOME/.routex/cli-env.sh\""
)

// interiorHookKanonik adalah tiga baris di antara penanda awal dan
// penanda akhir pada blok hook yang kanonik.
var interiorHookKanonik = []string{
	"if [ -f \"$HOME/.routex/cli-env.sh\" ]; then",
	"    " + barisPemuatHook,
	"fi",
}

// blokHookKanonik adalah teks satu blok hook utuh (penanda awal sampai
// penanda akhir, masing-masing baris diakhiri '\n').
var blokHookKanonik = penandaHookAwal + "\n" +
	interiorHookKanonik[0] + "\n" +
	interiorHookKanonik[1] + "\n" +
	interiorHookKanonik[2] + "\n" +
	penandaHookAkhir + "\n"

// rentangBlokHook adalah rentang byte satu blok berpenanda Route-X di
// berkas rc: dari awal baris penanda awal sampai sesudah baris penanda
// akhir (termasuk pemisah barisnya).
type rentangBlokHook struct {
	mulai, akhir int
	interior     []string // baris-baris mentah di antara kedua penanda
}

// cariRentangBlokHook menemukan semua blok berpenanda Route-X: setiap
// baris penanda awal dipasangkan dengan baris penanda akhir TERDEKAT
// sesudahnya; blok tidak tumpang tindih. Baris penanda akhir tanpa
// pasangan bukan blok (isi pengguna, tidak disentuh).
func cariRentangBlokHook(data string) []rentangBlokHook {
	type barisBerkas struct {
		mulai, akhir int // akhir = awal baris berikutnya (sesudah '\n')
		teks         string
	}
	var baris []barisBerkas
	for pos := 0; pos < len(data); {
		ujung := strings.IndexByte(data[pos:], '\n')
		var teks string
		var berikut int
		if ujung < 0 {
			teks = data[pos:]
			berikut = len(data)
		} else {
			teks = data[pos : pos+ujung]
			berikut = pos + ujung + 1
		}
		baris = append(baris, barisBerkas{mulai: pos, akhir: berikut, teks: teks})
		pos = berikut
	}
	var hasil []rentangBlokHook
	for i := 0; i < len(baris); i++ {
		if strings.TrimSpace(baris[i].teks) != penandaHookAwal {
			continue
		}
		for j := i + 1; j < len(baris); j++ {
			if strings.TrimSpace(baris[j].teks) == penandaHookAkhir {
				r := rentangBlokHook{mulai: baris[i].mulai, akhir: baris[j].akhir}
				for k := i + 1; k < j; k++ {
					r.interior = append(r.interior, baris[k].teks)
				}
				hasil = append(hasil, r)
				i = j // lanjut sesudah blok ini
				break
			}
		}
	}
	return hasil
}

// kanonik menilai interior blok persis tiga baris kanonik (B-1590
// K-1): baris tambahan apa pun di dalam blok — termasuk ekspor
// variabel basi — membuat blok menyimpang.
func (r rentangBlokHook) kanonik() bool {
	if len(r.interior) != len(interiorHookKanonik) {
		return false
	}
	for i, b := range r.interior {
		if strings.TrimSpace(b) != strings.TrimSpace(interiorHookKanonik[i]) {
			return false
		}
	}
	return true
}

// memuatPemuat menilai blok memuat baris pemuat cli-env.sh yang
// persis — blok semacam itu lulus penilai struktural
// hookShellTerpasang walau interiornya menyimpang.
func (r rentangBlokHook) memuatPemuat() bool {
	for _, b := range r.interior {
		if strings.TrimSpace(b) == barisPemuatHook {
			return true
		}
	}
	return false
}

// buangRentangBlokHook menghapus semua rentang blok berpenanda dari
// data (B-1590 K-2); isi di luar blok dipertahankan byte-persis.
func buangRentangBlokHook(data string, rentang []rentangBlokHook) string {
	if len(rentang) == 0 {
		return data
	}
	var sb strings.Builder
	pos := 0
	for _, r := range rentang {
		sb.WriteString(data[pos:r.mulai])
		pos = r.akhir
	}
	sb.WriteString(data[pos:])
	return sb.String()
}

// ensureShellAutoLoad memastikan skrip login shell otomatis memuat ~/.routex/cli-env.sh.
// Kegagalan memasang hook di berkas MILIK PENGGUNA (.bashrc/.zshrc)
// dikembalikan ke pemanggil (audit F5): versi lama menelan semua error
// sehingga status "terkonfigurasi" bisa berarti hook tidak pernah
// terpasang dan env tidak pernah termuat di shell baru. SATU pengecualian:
// hook sistem /etc/profile.d bersifat best-effort — direktori itu milik
// root, dan menggagalkan seluruh Configure untuk gateway yang berjalan
// sebagai pengguna biasa akan mematahkan fitur padahal hook per-pengguna
// sudah cukup. Kegagalannya dicatat sebagai peringatan, bukan ditelan
// diam-diam.
func (m *Manager) ensureShellAutoLoad(homeDir string) error {
	if homeDir == "" {
		return nil
	}
	hook := "\n" + blokHookKanonik

	// B-1423: penilaian "hook sudah terpasang" memakai penilai
	// struktural hookShellTerpasang, bukan substring penanda.

	// Berkas rc ditulis ulang dengan MODE ASLINYA dan mengikuti symlink
	// (audit3 V-LN-33): versi lama memaksa 0644 (menurunkan 0600 milik
	// pengguna) dan tulisAtomik menimpa symlink itu sendiri dengan berkas
	// reguler, memutus tautan ke target yang dikelola dotfiles pengguna.
	pasangHook := func(rcPath string, prepend bool) error {
		// B-494: lewat bacaReguler — FIFO di .bashrc/.zshrc
		// menggantungkan ReadFile tanpa batas. Berkas khusus yang
		// ADA ditolak bernama (melewatinya senyap akan mengklaim
		// hook terpasang padahal tidak); galat baca biasa tetap
		// berarti "tidak ada: tidak dibuatkan" seperti sebelumnya.
		data, err := bacaReguler(rcPath)
		if err != nil {
			if errors.Is(err, errBerkasKhusus) {
				// B-1592: kelas validasi (B-1547) — konversi di batas
				// penerusan, sentinel utuh di bacaReguler.
				return &ValidationError{Message: err.Error()}
			}
			return nil // berkas tidak ada: tidak dibuatkan.
		}
		kontenAsli := string(data)

		// B-1590 (Putaran #76, K-1 + K-2, satu akar): nilai blok
		// berpenanda yang sudah ada sebelum memutuskan menulis —
		// versi lama hanya menambah blok dan tidak pernah memperbaiki
		// atau membersihkan blok yang sudah ada.
		rentang := cariRentangBlokHook(kontenAsli)
		var konten string
		switch {
		case len(rentang) == 1 && rentang[0].kanonik():
			// Blok tunggal sudah kanonik: jangan menulis apa pun —
			// idempotensi byte-identik tetap terjaga.
			return nil
		case len(rentang) == 1 && rentang[0].memuatPemuat():
			// K-1: penilai struktural lulus tetapi interior blok
			// menyimpang dari tiga baris kanonik (mis. ekspor basi
			// di dalam blok yang mengalahkan konfigurasi terkini
			// di shell baru) — ganti HANYA rentang blok itu dengan
			// hook kanonik; isi di luar blok byte-persis.
			r := rentang[0]
			konten = kontenAsli[:r.mulai] + blokHookKanonik + kontenAsli[r.akhir:]
		default:
			// K-2 + jalur penambahan lama: buang dulu SETIAP blok
			// berpenanda Route-X yang ada (blok basi berpenanda sama
			// tidak boleh terakumulasi), lalu tulis blok kanonik
			// pada posisi aturan berkas ini.
			bersih := buangRentangBlokHook(kontenAsli, rentang)
			konten = bersih + hook
			if prepend {
				konten = hook + "\n" + bersih
			}
		}
		target := rcPath
		if terurai, errEval := filepath.EvalSymlinks(rcPath); errEval == nil {
			target = terurai
		}
		perm := os.FileMode(0644)
		if fi, errStat := os.Stat(target); errStat == nil {
			perm = fi.Mode().Perm()
		}
		if err := tulisAtomik(target, []byte(konten), perm); err != nil {
			return fmt.Errorf("memasang hook di %s: %w", rcPath, err)
		}
		return nil
	}

	if err := pasangHook(filepath.Join(homeDir, ".bashrc"), true); err != nil {
		return err
	}
	if err := pasangHook(filepath.Join(homeDir, ".zshrc"), false); err != nil {
		return err
	}

	profilePath := "/etc/profile.d/routex.sh"
	if fi, err := os.Stat("/etc/profile.d"); err == nil && fi.IsDir() {
		// B-494: bacaan pemeriksa ini juga lewat bacaReguler — berkas
		// khusus di jalur sistem tidak dibaca dan tidak ditimpa;
		// cukup dicatat sebagai peringatan best-effort (semantik
		// blok ini memang best-effort).
		if data, err := bacaReguler(profilePath); errors.Is(err, errBerkasKhusus) {
			if m.logger != nil {
				m.logger.Warn("hook /etc/profile.d dilewati: berkas tujuan bukan berkas reguler",
					"path", profilePath, "error", err)
			}
		} else if err != nil || !hookShellTerpasang(string(data)) {
			if err := tulisAtomik(profilePath, []byte(hook), 0644); err != nil {
				// Best-effort (lihat komentar fungsi): catat, jangan gagalkan.
				if m.logger != nil {
					m.logger.Warn("hook /etc/profile.d tidak terpasang (best-effort); hook per-pengguna tetap berlaku",
						"path", profilePath, "error", err)
				}
			}
		}
	}
	return nil
}
