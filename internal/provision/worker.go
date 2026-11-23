package provision

// WorkerRelayScriptTemplate adalah skrip Cloudflare Workers untuk relay
// egress generik Route-X, padanan DenoProxyScriptTemplate di platform
// Workers. Pengguna memasangnya pada Worker-nya sendiri (lewat dashboard
// Cloudflare atau wrangler), menyetel secret ROUTEX_RELAY_TOKEN pada
// Worker itu, lalu membuat egress pool berisi URL Worker dengan token
// yang sama sebagai password userinfo — gateway mengenali host
// workers.dev sebagai keluarga relay generik (security.RelayWorker) dan
// mengirim host tujuan asli lewat x-target-host serta token lewat
// x-relay-token, persis protokol relay Deno.
//
// Perbedaan yang disengaja dari template Deno — keduanya fail-closed:
//
//   - Token WAJIB di kedua ujung. Gateway menolak pool Worker tanpa
//     token (targetRelayWorker di factory), dan Worker ini menolak
//     SEMUA request bila secret ROUTEX_RELAY_TOKEN belum disetel
//     (503), bukan hanya yang tokennya salah. Template Deno
//     mentoleransi pemasangan tanpa env karena riwayat pool lamanya;
//     keluarga Worker lahir sesudah audit relay 9router membuktikan
//     relay tanpa token (berbekal kerahasiaan URL semata) adalah open
//     relay, jadi toleransi itu tidak diwariskan.
//   - Tanpa header x-target-host request DITOLAK (400): tidak ada host
//     bawaan yang ditebak. Template Deno jatuh ke api.openai.com —
//     tebakan yang justru pernah salah mengirim kredensial vendor lain
//     (audit3 V-EO-02) — sedangkan gateway Route-X selalu mengirim
//     header ini untuk keluarga relay, jadi ketiadaannya berarti
//     pemanggil bukan gateway.
//
// Higiene penerusan menyamai template Deno: header kendali
// (x-relay-token & x-target-host) dibuang sebelum diteruskan; header
// hop-by-hop standar plus header apa pun yang dinamai nilai Connection
// dibuang (B-726); body 502 berisi pesan umum saja dan rincian galat
// fetch hanya masuk log Worker lewat console.error (B-727); token
// dibandingkan konstan-waktu (B-728). Respons diteruskan apa adanya
// termasuk alirannya (streaming) — fetch Workers meneruskan body
// respons sebagai stream tanpa menampung.
//
// BATAS YANG DITERIMA & DIDOKUMENTASIKAN (menyamai B-729 untuk Deno):
// relay tidak membatasi ukuran body dan tidak memasang timeout
// fetch-nya sendiri; batas praktisnya datang dari timeout klien HTTP
// gateway dan batas baca adapter. Platform Workers sendiri memasang
// batas CPU/request miliknya — itu wilayah operator Worker.
const WorkerRelayScriptTemplate = `// tokenSama membandingkan dua string secara konstan-waktu
// (B-728): !== biasa berhenti pada beda pertama dan membuka
// kanal waktu atas token relay.
function tokenSama(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }
  let beda = 0;
  for (let i = 0; i < a.length; i++) {
    beda |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return beda === 0;
}

function responsGalat(status, pesan) {
  return new Response(JSON.stringify({ error: pesan }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export default {
  async fetch(req, env) {
    // Fail-closed: tanpa secret token, Worker menolak semua request.
    // Gateway memang menolak pool Worker tanpa token, jadi keadaan
    // ini selalu berarti pemasangan belum selesai — lebih jujur
    // menolak keras daripada menjadi open relay.
    const relayToken = env.ROUTEX_RELAY_TOKEN;
    if (!relayToken) {
      return responsGalat(503, "relay token belum dikonfigurasi");
    }
    if (!tokenSama(req.headers.get("x-relay-token") ?? "", relayToken)) {
      return responsGalat(401, "unauthorized");
    }

    // Host tujuan WAJIB dinyatakan gateway; tidak ada tebakan bawaan.
    const targetHost = req.headers.get("x-target-host");
    if (!targetHost) {
      return responsGalat(400, "x-target-host wajib ada");
    }
    const url = new URL(req.url);
    url.hostname = targetHost;
    url.protocol = "https:";
    url.port = "443";

    const newHeaders = new Headers(req.headers);
    newHeaders.delete("host");
    newHeaders.delete("x-target-host");
    newHeaders.delete("x-relay-token");
    // Header hop-by-hop hanya sah untuk satu hop (B-726) — buang
    // daftar standar plus header apa pun yang dinamai nilai
    // Connection (RFC 9110 §7.6.1); Proxy-Authorization yang lolos
    // membocorkan kredensial proxy klien ke upstream.
    const hopByHop = [
      "connection", "keep-alive", "proxy-connection",
      "proxy-authorization", "proxy-authenticate",
      "te", "trailer", "upgrade",
    ];
    const koneksi = req.headers.get("connection");
    if (koneksi) {
      for (const nama of koneksi.split(",")) {
        hopByHop.push(nama.trim().toLowerCase());
      }
    }
    for (const nama of hopByHop) {
      newHeaders.delete(nama);
    }

    const init = {
      method: req.method,
      headers: newHeaders,
      redirect: "follow",
    };
    if (req.method !== "GET" && req.method !== "HEAD") {
      init.body = req.body;
    }

    try {
      // Respons diteruskan apa adanya; body streaming mengalir
      // lewat tanpa ditampung Worker.
      return await fetch(url.toString(), init);
    } catch (err) {
      // B-727: rincian galat (URL target + rincian TLS/DNS) hanya
      // ke log Worker; pemanggil menerima pesan umum.
      console.error("relay fetch gagal:", err);
      return responsGalat(502, "relay upstream error");
    }
  },
};`
