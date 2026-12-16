package gateway

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/NexGen-X/Route-X/internal/providers"
)

// pembangunPesan mengumpulkan isi SATU pesan sumber Anthropic menjadi pesan
// kanonik. Ia ada karena block tool_result harus menjadi pesan berperan tool
// SENDIRI di bentuk kanonik, terpisah dari teks yang mengapitnya — memisahkannya
// belakangan, sesudah seluruh teks dikumpulkan, membalik urutan percakapan
// (audit3 V-GW-25). Pemanggil menyiram pembangun ini setiap kali tool_result
// muncul, sehingga urutan block klien adalah urutan pesan kanonik, persis.
type pembangunPesan struct {
	role       providers.Role
	teks       []string
	parts      []providers.ContentPart
	multimodal bool
	toolCalls  []providers.ToolCall
	reasoning  []string
	signatures []string
}

func (p *pembangunPesan) kosong() bool {
	return len(p.teks) == 0 && len(p.parts) == 0 && len(p.toolCalls) == 0 && len(p.reasoning) == 0
}

func (p *pembangunPesan) jadi() providers.Message {
	m := providers.Message{Role: p.role, ToolCalls: p.toolCalls}
	if p.multimodal {
		m.Parts = p.parts
	} else {
		m.Content = strings.Join(p.teks, "\n")
	}
	if len(p.reasoning) > 0 {
		m.ReasoningContent = strings.Join(p.reasoning, "")
		// Tanda tangan hanya bisa dibawa bila riwayat memuat TEPAT SATU block
		// thinking: tanda tangan mengesahkan isi block-nya sendiri, jadi
		// memasangkan tanda tangan satu block ke gabungan beberapa block akan
		// ditolak upstream. Sisanya adapter membuang jejak penalarannya juga —
		// keduanya berjalan bersama atau tidak sama sekali (audit3 V-GW-23).
		if len(p.signatures) == 1 && len(p.reasoning) == 1 {
			m.ReasoningSignature = p.signatures[0]
		}
	}
	return m
}

func (p *pembangunPesan) tambahTeks(teks string) {
	p.teks = append(p.teks, teks)
	p.parts = append(p.parts, providers.ContentPart{Type: providers.PartTypeText, Text: teks})
}

// tambahDokumen melampirkan satu bagian dokumen biner (PDF) pada posisi
// block-nya di dalam pesan. Berbeda dari tambahTeks, dokumen TIDAK masuk
// daftar teks: ia tidak punya padanan teks dan harus tiba di adapter
// Anthropic sebagai bagiannya sendiri (Batch C2).
func (p *pembangunPesan) tambahDokumen(dok *providers.Document) {
	p.multimodal = true
	p.parts = append(p.parts, providers.ContentPart{Type: providers.PartTypeDocument, Document: dok})
}

// maksByteDokumen adalah batas ukuran SATU dokumen sesudah base64 didekode.
//
// Batasnya dinyatakan di sini, bukan diwarisi diam-diam dari batas body:
// body gateway menampung 32 MiB untuk SELURUH permintaan (dan base64
// mengembang ±4/3), jadi dokumen tunggal 10 MiB menyisakan ruang bagi
// beberapa lampiran plus percakapannya, sementara dokumen di atas itu
// hampir pasti berkas yang salah tempat di badan chat.
const maksByteDokumen = 10 << 20

// hasilDokumen adalah keluaran terjemahan satu block document: tepat satu
// dari teks / dok yang terisi.
//
//   - teks: dokumen yang setia sebagai teks di semua dialek (sumber teks,
//     sumber content, dan base64 text/plain yang didekode). Ia diinjeksi ke
//     pesan kanonik sebagai teks biasa, pada posisi block-nya.
//   - dok: dokumen biner (PDF base64) yang berjalan sebagai bagian kanonik
//     sendiri sampai adapter Anthropic — satu-satunya adapter yang bisa
//     meneruskannya utuh (Batch C2).
type hasilDokumen struct {
	teks string
	dok  *providers.Document
}

// terjemahkanDokumen menerjemahkan sumber satu block document.
//
// Yang tidak didukung ditolak eksplisit, tidak pernah diabaikan diam-diam —
// model yang menjawab tanpa lampirannya lebih berbahaya daripada penolakan
// yang jelas (audit3 V-GW-22):
//
//   - sumber "url": gateway TIDAK mengambil berkas dari URL pilihan klien
//     (itu SSRF yang dijaga di seluruh repositori ini), jadi ditolak walau
//     API Anthropic sendiri menerimanya.
//   - sumber lain (file, dsb.) dan media_type di luar yang didukung: ditolak
//     dengan menyebut alasannya.
func terjemahkanDokumen(b anthropicBlock) (hasilDokumen, error) {
	if b.Source == nil {
		return hasilDokumen{}, errors.New("block 'document' tanpa sumber tidak bisa diterjemahkan")
	}
	switch b.Source.Type {
	case "text":
		if mt := b.Source.MediaType; mt != "" && mt != "text/plain" {
			return hasilDokumen{}, fmt.Errorf("block 'document' bersumber teks dengan media_type %q tidak didukung; sumber teks hanya menerima text/plain", mt)
		}
		return hasilDokumen{teks: b.Source.Data}, nil
	case "content":
		var parts []string
		for _, sub := range b.Source.Content {
			if sub.Type == "text" && sub.Text != "" {
				parts = append(parts, sub.Text)
			}
		}
		return hasilDokumen{teks: strings.Join(parts, "\n")}, nil
	case "base64":
		return dokumenBase64(b.Source)
	case "url":
		return hasilDokumen{}, errors.New("block 'document' dengan sumber \"url\" tidak didukung gateway ini; kirim isi dokumen sebagai teks atau base64")
	default:
		return hasilDokumen{}, fmt.Errorf("block 'document' dengan sumber %q tidak didukung gateway ini; kirim isi dokumen sebagai teks atau base64", b.Source.Type)
	}
}

// dokumenBase64 mengurai sumber base64 satu block document.
func dokumenBase64(src *anthropicImage) (hasilDokumen, error) {
	// Spasi dan baris baru di dalam base64 ditoleransi (sebagian klien
	// membungkus base64 per baris); selain itu penguraiannya ketat.
	bersih := strings.Map(func(r rune) rune {
		if r == ' ' || r == '\n' || r == '\r' || r == '\t' {
			return -1
		}
		return r
	}, src.Data)
	// Perkiraan ukuran terdékode diperiksa SEBELUM mendekode sungguhan,
	// supaya lampiran raksasa ditolak tanpa mengalokasikan isinya.
	if len(bersih)/4*3 > maksByteDokumen {
		return hasilDokumen{}, fmt.Errorf("dokumen melebihi batas ukuran %d byte sesudah didekode", maksByteDokumen)
	}
	mentah, err := base64.StdEncoding.DecodeString(bersih)
	if err != nil {
		return hasilDokumen{}, errors.New("block 'document' memuat data base64 yang tidak sah")
	}
	if len(mentah) > maksByteDokumen {
		return hasilDokumen{}, fmt.Errorf("dokumen melebihi batas ukuran %d byte sesudah didekode", maksByteDokumen)
	}

	switch src.MediaType {
	case "application/pdf":
		if len(mentah) == 0 {
			return hasilDokumen{}, errors.New("block 'document' PDF tidak memuat data")
		}
		// Data yang disimpan adalah base64 BERSIH (tanpa jeda baris), supaya
		// bentuk kanoniknya satu-satunya dan sidiknya stabil.
		return hasilDokumen{dok: &providers.Document{MediaType: "application/pdf", Data: bersih}}, nil
	case "text/plain":
		if !utf8.Valid(mentah) {
			return hasilDokumen{}, errors.New("block 'document' base64 text/plain tidak didekode menjadi teks UTF-8 yang sah")
		}
		return hasilDokumen{teks: string(mentah)}, nil
	default:
		return hasilDokumen{}, fmt.Errorf("block 'document' base64 dengan media_type %q tidak didukung; yang didukung application/pdf dan text/plain", src.MediaType)
	}
}

// decodePesanAnthropic menerjemahkan satu pesan Anthropic menjadi satu atau
// lebih pesan kanonik, menjaga urutan block.
func decodePesanAnthropic(m anthropicMsg) ([]providers.Message, error) {
	role := providers.Role(m.Role)
	if len(m.Content) == 0 {
		return nil, nil
	}
	var s string
	if err := json.Unmarshal(m.Content, &s); err == nil {
		if s == "" {
			return nil, nil
		}
		return []providers.Message{{Role: role, Content: s}}, nil
	}
	var blocks []anthropicBlock
	if err := json.Unmarshal(m.Content, &blocks); err != nil {
		// B-292: jalur bersarang ini dulu meneruskan %w apa adanya —
		// nama tipe internal (gateway.anthropicBlock) dan frasa stdlib
		// "cannot unmarshal" bocor ke klien, padahal tingkat-atas sudah
		// disanitasi B-253. Lewatkan penerjemah yang sama.
		return nil, fmt.Errorf("konten pesan Anthropic tidak sah: %w", pesanDecodeAnthropic(err))
	}

	pb := &pembangunPesan{role: role}
	var hasil []providers.Message
	siram := func() {
		if !pb.kosong() {
			hasil = append(hasil, pb.jadi())
			pb = &pembangunPesan{role: role}
		}
	}

	for _, b := range blocks {
		switch b.Type {
		case "text":
			pb.tambahTeks(b.Text)
		case "image":
			// Gambar tanpa sumber yang bisa dipakai DITOLAK, bukan
			// dibuang senyap: pengirim mengirim gambar itu untuk
			// dibaca model, dan meloloskannya tanpa part berarti
			// menjawab atas permintaan yang berbeda (B-1390, pola
			// B-1308).
			part, ok := partGambarAnthropic(b)
			if !ok {
				return nil, fmt.Errorf("block image tanpa sumber yang bisa dipakai tidak bisa diterjemahkan")
			}
			pb.multimodal = true
			pb.parts = append(pb.parts, part)
		case "document":
			hasil, err := terjemahkanDokumen(b)
			if err != nil {
				return nil, err
			}
			if hasil.dok != nil {
				pb.tambahDokumen(hasil.dok)
			} else if hasil.teks != "" {
				pb.tambahTeks(hasil.teks)
			}
		case "thinking":
			// Jejak penalaran riwayat assistant dibawa beserta tanda tangannya
			// supaya adapter Anthropic bisa mengirimkannya kembali utuh
			// (audit3 V-GW-23).
			pb.reasoning = append(pb.reasoning, b.Thinking)
			if b.Signature != "" {
				pb.signatures = append(pb.signatures, string(b.Signature))
			}
		case "redacted_thinking":
			// Muatannya terenkripsi dan hanya bisa dipakai ulang oleh Anthropic
			// sebagai block yang sama persis; bentuk kanonik tidak punya tempat
			// untuknya. Berbeda dari thinking biasa, di sini tidak ada isi yang
			// hilang dari sudut pandang model — block ini memang buram.
			continue
		case "tool_use":
			// Panggilan tanpa nama tidak bisa dipasangkan ke deklarasi
			// tool mana pun; codec Chat menolak padanannya di pintu, jadi
			// permukaan ini pun menolaknya di sini alih-alih membiarkannya
			// gagal sebagai error provider di hilir (B-1310).
			if b.Name == "" {
				return nil, fmt.Errorf("block tool_use tanpa nama fungsi tidak bisa diterjemahkan")
			}
			pb.toolCalls = append(pb.toolCalls, providers.ToolCall{
				ID:   b.ID,
				Type: "function",
				Function: providers.FunctionCall{
					Name:      b.Name,
					Arguments: string(b.Input),
				},
			})
		case "tool_result":
			// Siram dulu isi yang mendahului, barulah hasil tool menjadi pesan
			// sendiri: [tool_result, text] harus tetap hasil-tool mendahului
			// teks, bukan sebaliknya (audit3 V-GW-25). is_error ikut dibawa —
			// menghilangkannya mengubah kegagalan menjadi keberhasilan di mata
			// model (audit3 V-GW-24).
			siram()
			teksHasil, partsHasil, err := uraikanHasilTool(b.Content)
			if err != nil {
				return nil, err
			}
			pesanTool := providers.Message{
				Role:       providers.RoleTool,
				ToolCallID: b.ToolUseID,
				IsError:    b.IsError,
			}
			if partsHasil != nil {
				pesanTool.Parts = partsHasil
			} else {
				pesanTool.Content = teksHasil
			}
			hasil = append(hasil, pesanTool)
		default:
			// Block yang tidak dikenal TIDAK diabaikan diam-diam: klien harus
			// tahu bahwa sebagian permintaannya tidak bisa diterjemahkan,
			// bukan menerima jawaban atas permintaan yang berbeda.
			return nil, fmt.Errorf("block konten bertipe %q belum didukung gateway ini", b.Type)
		}
	}
	siram()
	return hasil, nil
}
