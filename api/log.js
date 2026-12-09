// API log agen FaktaKuy Studio — Vercel serverless function (Node.js biasa).
//
// Endpoint sederhana agar web kantor 3D bisa menerima update status agen
// secara realtime dari Muse AI Agent, TANPA database:
//
//   POST /api/log  { agent, topic, status, bubble, report }
//                  status ∈ working | waiting_acc | urgent | idle
//   GET  /api/log  -> { updated_at, agents: [entri terbaru per agen] }
//
// State disimpan IN-MEMORY di level modul (objek Map di bawah). Konsekuensi:
// state bisa reset saat function mengalami cold-start / instance Vercel
// berganti — Muse perlu POST ulang status terakhir semua agen di awal
// produksi agar halaman langsung menampilkan keadaan terbaru.

const STATUS_VALID = ['working', 'waiting_acc', 'urgent', 'idle'];

/** Nama agen (apa adanya, mis. "Vino") -> entri status terakhirnya. */
const state = new Map();
/** ISO timestamp update terakhir dari agen mana pun (null bila belum ada). */
let updatedAtGlobal = null;

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function kirimJSON(res, kode, obj) {
  setCors(res);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.writeHead(kode);
  res.end(JSON.stringify(obj));
}

/**
 * Baca body JSON dari request. Di Vercel, body JSON biasanya sudah diparsing
 * ke `req.body`; bila belum (mis. uji lokal node:http), baca stream mentahnya.
 * Mengembalikan objek, {} untuk body kosong, atau null bila JSON rusak.
 */
async function bacaBodyJSON(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object') return req.body;
    if (typeof req.body === 'string') {
      const mentah = req.body.trim();
      if (!mentah) return {};
      try { return JSON.parse(mentah); } catch { return null; }
    }
    return {};
  }
  const potongan = [];
  for await (const potong of req) potongan.push(potong);
  const mentah = Buffer.concat(potongan).toString('utf8').trim();
  if (!mentah) return {};
  try { return JSON.parse(mentah); } catch { return null; }
}

function teksAtauKosong(nilai) {
  return typeof nilai === 'string' ? nilai : '';
}

export default async function handler(req, res) {
  // Preflight CORS
  if (req.method === 'OPTIONS') {
    setCors(res);
    res.setHeader('Cache-Control', 'no-store');
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'GET') {
    const agents = [...state.values()].sort(
      (a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)
    );
    kirimJSON(res, 200, { updated_at: updatedAtGlobal, agents });
    return;
  }

  if (req.method === 'POST') {
    const body = await bacaBodyJSON(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      kirimJSON(res, 400, { ok: false, error: 'Body harus JSON objek yang valid.' });
      return;
    }
    const agent = typeof body.agent === 'string' ? body.agent.trim() : '';
    if (!agent) {
      kirimJSON(res, 400, { ok: false, error: 'Field "agent" wajib string non-kosong.' });
      return;
    }
    if (!STATUS_VALID.includes(body.status)) {
      kirimJSON(res, 400, {
        ok: false,
        error: `Field "status" harus salah satu dari: ${STATUS_VALID.join(', ')}.`,
      });
      return;
    }
    const entri = {
      agent,
      topic: teksAtauKosong(body.topic),
      status: body.status,
      bubble: teksAtauKosong(body.bubble),
      report: teksAtauKosong(body.report),
      updated_at: new Date().toISOString(),
    };
    state.set(agent, entri);
    updatedAtGlobal = entri.updated_at;
    kirimJSON(res, 200, { ok: true, saved: entri });
    return;
  }

  kirimJSON(res, 405, { ok: false, error: 'Method tidak didukung. Gunakan GET atau POST.' });
}
