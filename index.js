// Shutter count reader: finds the camera's shutter (or image) counter in an original photo.
// Pure functions over a Uint8Array, no dependencies; runs in a Web Worker and in Node tests.
//
// The locations, cipher and model rules below are ported from ExifTool by Phil Harvey
// (https://exiftool.org, lib/Image/ExifTool/{Nikon,Sony,FujiFilm,Pentax,Canon,MakerNotes}.pm,
// version 13.64). ExifTool is free software under the same terms as Perl itself (Artistic
// License or GPL). Only the facts needed to read one counter are reproduced here; see the
// licenses page for the list of what was ported.

const TYPE_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4, 0, 0, 8, 8, 8];

// Test hook: called with (offset, length) for every byte range the parser reads.
let recorder = null;
export function setReadRecorder(fn) { recorder = fn; }

class Bin {
  constructor(u8) { this.u8 = u8; this.dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); this.len = u8.byteLength; }
  ok(p, n) { return p >= 0 && n >= 0 && p + n <= this.len; }
  need(p, n) { if (!this.ok(p, n)) throw new RangeError('truncated'); if (recorder) recorder(p, n); }
  u8at(p) { this.need(p, 1); return this.u8[p]; }
  u16(p, le) { this.need(p, 2); return this.dv.getUint16(p, le); }
  u32(p, le) { this.need(p, 4); return this.dv.getUint32(p, le); }
  u64(p) { this.need(p, 8); return this.dv.getUint32(p, false) * 2 ** 32 + this.dv.getUint32(p + 4, false); }
  str(p, n) { this.need(p, n); let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(this.u8[p + i]); return s; }
  cstr(p, n) { return this.str(p, Math.min(n, this.len - p)).replace(/\0[\s\S]*$/, '').trim(); }
}

// Read one IFD. `base` is what value offsets are relative to.
function readIFD(b, pos, le, base) {
  const n = b.u16(pos, le);
  if (n === 0 || n > 1000) throw new RangeError('bad IFD');
  const entries = new Map();
  for (let i = 0; i < n; i++) {
    const e = pos + 2 + i * 12;
    if (!b.ok(e, 12)) break;
    const tag = b.u16(e, le), type = b.u16(e + 2, le), count = b.u32(e + 4, le);
    const size = (TYPE_SIZE[type] || 1) * count;
    // the value/offset field is only read when the entry is used
    if (!entries.has(tag)) entries.set(tag, { tag, type, count, size, entry: e, get at() { return size <= 4 ? e + 8 : base + b.u32(e + 8, le); } });
  }
  const nextAt = pos + 2 + n * 12;
  const next = b.ok(nextAt, 4) ? b.u32(nextAt, le) : 0;
  return { entries, next };
}

// Byte order of an IFD when the container does not say: pick the one that gives a sane entry count and types.
function guessLE(b, pos, preferLE) {
  for (const le of [preferLE, !preferLE]) {
    if (!b.ok(pos, 14)) continue;
    const n = b.u16(pos, le), t = b.u16(pos + 4, le);
    if (n > 0 && n < 512 && t >= 1 && t <= 13) return le;
  }
  return preferLE;
}

const asString = (b, e) => (e ? b.cstr(e.at, e.count) : '');
function asUint(b, e, le) {
  if (!e) return null;
  if (e.type === 3 || e.type === 8) return b.u16(e.at, le);
  if (e.type === 4 || e.type === 9 || e.type === 13) return b.u32(e.at, le);
  if (e.type === 1 || e.type === 7) return b.u8at(e.at);
  return null;
}

// ---------- containers ----------

function findJpegExif(b, start) {
  if (b.u16(start, false) !== 0xffd8) return null;
  let p = start + 2;
  while (b.ok(p, 4)) {
    if (b.u8at(p) !== 0xff) return null;
    const m = b.u8at(p + 1);
    if (m === 0xff) { p++; continue; }
    if (m === 0xd9 || m === 0xda) return null;
    if (m >= 0xd0 && m <= 0xd7) { p += 2; continue; }
    const len = b.u16(p + 2, false);
    if (m === 0xe1 && b.ok(p + 4, 6) && b.str(p + 4, 6) === 'Exif\0\0') return p + 10;
    p += 2 + len;
  }
  return null;
}

function isTiffAt(b, p) {
  if (!b.ok(p, 8)) return false;
  const bo = b.str(p, 2);
  if (bo !== 'II' && bo !== 'MM') return false;
  const magic = b.u16(p + 2, bo === 'II');
  return magic === 42 || magic === 0x4f52 || magic === 0x5352 || magic === 0x55; // TIFF, ORF, RW2
}

// Parse IFD0 + Exif IFD of a TIFF structure at tiffBase.
function readTiff(b, tiffBase) {
  const le = b.str(tiffBase, 2) === 'II';
  const out = { le, tiffBase, make: '', model: '', software: '', date: '', makerNote: null, dngPrivate: null };
  const ifd0 = readIFD(b, tiffBase + b.u32(tiffBase + 4, le), le, tiffBase);
  const g = (t) => ifd0.entries.get(t);
  out.make = asString(b, g(0x010f));
  out.model = asString(b, g(0x0110));
  out.software = asString(b, g(0x0131));
  out.date = asString(b, g(0x0132));
  const dng = g(0xc634);
  if (dng && b.ok(dng.at, 22) && b.str(dng.at, 10) === 'Adobe\0MakN') out.dngPrivate = dng.at;
  const exifPtr = g(0x8769);
  if (exifPtr) {
    try {
      const exif = readIFD(b, tiffBase + asUint(b, exifPtr, le), le, tiffBase);
      const mn = exif.entries.get(0x927c);
      if (mn && mn.count > 6 && b.ok(mn.at, Math.min(mn.count, 16))) out.makerNote = { at: mn.at, len: mn.count, base: tiffBase };
      const dto = exif.entries.get(0x9003);
      if (dto) out.date = asString(b, dto) || out.date;
    } catch (_) { /* Exif IFD unreadable: treat as missing */ }
  }
  // DNG: the original maker notes are kept in DNGPrivateData with their original file offset.
  if (!out.makerNote && out.dngPrivate) {
    const p = out.dngPrivate + 10;
    const len = b.u32(p, false);
    const origOffset = b.u32(p + 6, false);
    const at = p + 10;
    if (len > 16 && b.ok(at, 16)) out.makerNote = { at, len: len - 6, base: at - origOffset, dng: true, le: b.str(p + 4, 2) === 'II' };
  }
  return out;
}

// ---------- ISO base media (Canon CR3) ----------

function boxes(b, start, end) {
  const list = [];
  let p = start;
  while (p + 8 <= end && b.ok(p, 8)) {
    let size = b.u32(p, false); const type = b.str(p + 4, 4); let hdr = 8;
    if (size === 1) { size = b.u64(p + 8); hdr = 16; } else if (size === 0) size = end - p;
    if (size < hdr || p + size > end) break;
    let uuid = '';
    if (type === 'uuid' && b.ok(p + hdr, 16)) { for (let i = 0; i < 16; i++) uuid += b.u8at(p + hdr + i).toString(16).padStart(2, '0'); hdr += 16; }
    list.push({ type, uuid, start: p, data: p + hdr, end: p + size });
    p += size;
  }
  return list;
}
const child = (b, box, type) => boxes(b, box.data, box.end).find((x) => x.type === type);
const CANON_UUID = '85c0b687820f11e08111f4ce462b6a48';

function readCR3(b) {
  const top = boxes(b, 0, b.len);
  const moov = top.find((x) => x.type === 'moov');
  if (!moov) throw new Error('This CR3 file has no movie header (it may be incomplete).');
  const kids = boxes(b, moov.data, moov.end);
  const canon = kids.find((x) => x.type === 'uuid' && x.uuid === CANON_UUID);
  const res = { make: '', model: '', software: '', date: '', makerNotes: [], ctmd: false };
  if (canon) {
    for (const c of boxes(b, canon.data, canon.end)) {
      if (!isTiffAt(b, c.data)) continue;
      if (c.type === 'CMT1') { const t = readTiff(b, c.data); res.make = t.make; res.model = t.model; res.software = t.software; res.date = t.date || res.date; }
      if (c.type === 'CMT3') res.makerNotes.push({ tiff: c.data, src: 'CMT3' });
    }
  }
  // Canon timed metadata track: its first sample holds ExifInfo records with more maker notes.
  for (const trak of kids.filter((x) => x.type === 'trak')) {
    try {
      const stbl = child(b, child(b, child(b, trak, 'mdia'), 'minf'), 'stbl');
      const stsd = child(b, stbl, 'stsd');
      if (!stsd || b.str(stsd.data + 12, 4) !== 'CTMD') continue;
      const stsz = child(b, stbl, 'stsz');
      const stco = child(b, stbl, 'stco') || child(b, stbl, 'co64');
      let size = b.u32(stsz.data + 4, false);
      if (!size) size = b.u32(stsz.data + 12, false);
      const off = stco.type === 'co64' ? b.u64(stco.data + 8) : b.u32(stco.data + 8, false);
      if (!b.ok(off, size)) { res.ctmdTruncated = true; continue; }
      res.ctmd = true;
      let p = off;
      while (p + 12 <= off + size) {
        const rs = b.u32(p, true), rt = b.u16(p + 4, true);
        if (rs < 12 || p + rs > off + size) break;
        if (rt === 7 || rt === 8 || rt === 9) {
          let q = p + 12;
          while (q + 8 < p + rs) {
            const len = b.u32(q, true), tag = b.u32(q + 4, true);
            if (len < 8 || q + len > p + rs || (tag !== 0x8769 && tag !== 0x927c)) break;
            if (tag === 0x927c && isTiffAt(b, q + 8)) res.makerNotes.push({ tiff: q + 8, src: `CTMD${rt}` });
            q += len;
          }
        }
        p += rs;
      }
    } catch (_) { /* not a CTMD track */ }
  }
  return res;
}

// ---------- brands ----------

export function brandOf(make, model = '') {
  const m = (make || '').toUpperCase();
  if (/NIKON/.test(m)) return 'nikon';
  if (/^SONY/.test(m) && !/ERICSSON/.test(m)) return 'sony';
  if (/FUJI/.test(m)) return 'fujifilm';
  if (/CANON/.test(m)) return 'canon';
  if (/PENTAX|ASAHI|RICOH/.test(m) || /PENTAX/i.test(model)) return 'pentax';
  if (/OLYMPUS|OM DIGITAL/.test(m)) return 'olympus';
  if (/PANASONIC/.test(m)) return 'panasonic';
  if (/LEICA/.test(m)) return 'leica';
  if (!m) return '';
  return 'other';
}

// Nikon: MakerNotes tag 0x00a7 ShutterCount (Nikon.pm). Type-3 maker notes carry their own TIFF header.
function nikon(b, mk) {
  const h = b.str(mk.at, Math.min(8, mk.len));
  if (!h.startsWith('Nikon\0')) return { reason: 'model' };
  if (b.u8at(mk.at + 6) !== 0x02) return { reason: 'model' }; // Coolpix type-2 notes: no counter
  const base = mk.at + 10;
  const le = b.str(base, 2) === 'II';
  const { entries } = readIFD(b, base + b.u32(base + 4, le), le, base);
  const e = entries.get(0x00a7);
  if (!e) return { reason: 'model' };
  const v = asUint(b, e, le);
  if (v === 4294965247) return { reason: 'model' }; // "n/a"
  return { count: v, kind: 'shutter', tag: 'Nikon MakerNotes 0x00A7 ShutterCount' };
}

// Fujifilm: MakerNotes 0x1438 ImageCount. ExifTool (FujiFilm.pm) keeps only the low 15 bits for every model.
// This tool goes further for the models below, following how the counter is coded per model
// (amluk, ExifTool discussion #577, 2026-12-30; matches our X-T1, X-T3, X-T5, X-S10, X-M5, X-T6 files):
// - FUJI_TOPBIT_SET: the top bit starts at 1, so the low 15 bits are the count; after 32,767 the top bit
//   clears and the stored value starts again from 0, so the real count is 32,768 + the stored value.
//   X-T2 / X-Pro2 on early firmware write a fixed 1 instead of a count.
// - FUJI_TOPBIT_CLEAR (X-T4 and later): the top bit starts at 0, so all 16 bits are the count (up to 65,535).
// Other models: low 15 bits, as ExifTool.
const fujiModel = (model) => String(model || '').toUpperCase().replace(/\s+/g, '');
const FUJI_TOPBIT_SET = new Set(['X-T1', 'X-T2', 'X-PRO2', 'X-E3', 'X-H1', 'X-PRO3', 'X-T20', 'X-T3', 'X-T30', 'X100F', 'X100V', 'GFX50R', 'GFX50S', 'GFX100']);
const FUJI_TOPBIT_CLEAR = new Set(['X-T4', 'X-E4', 'X-E5', 'X-H2', 'X-H2S', 'X-HF1', 'X-M5', 'X-S10', 'X-S20', 'X-T5', 'X-T6', 'X-T30II', 'X-T30III', 'X-T50', 'X100VI', 'GFX50SII', 'GFX100II', 'GFX100RF', 'GFX100S']);
export function fujiCount(raw, model) {
  const m = fujiModel(model);
  if (FUJI_TOPBIT_CLEAR.has(m)) return { count: raw, fuji: 'full' };
  if (FUJI_TOPBIT_SET.has(m)) {
    if (raw & 0x8000) return { count: raw & 0x7fff, fuji: 'first' };
    if (raw <= 1) return { reason: 'fuji-firmware' };
    return { count: 32768 + raw, fuji: 'second' };
  }
  return { count: raw & 0x7fff, fuji: 'masked' };
}
function fujifilm(b, mk, model) {
  const h = b.str(mk.at, 8);
  if (h !== 'FUJIFILM' && h !== 'GENERALE') return { reason: 'model' };
  const { entries } = readIFD(b, mk.at + b.u32(mk.at + 8, true), true, mk.at);
  const e = entries.get(0x1438);
  if (!e) return { reason: 'model' };
  const raw = asUint(b, e, true);
  return { ...fujiCount(raw, model), raw, kind: 'images', tag: 'Fujifilm MakerNotes 0x1438 ImageCount' };
}

// Pentax: 0x005d ShutterCount, encrypted with the 0x0006 Date and 0x0007 Time tags (Pentax.pm CryptShutterCount).
function pentax(b, mk) {
  let ifdAt, base, le;
  const h = b.str(mk.at, Math.min(8, mk.len));
  if (h.startsWith('AOC\0')) {
    ifdAt = mk.at + 6; base = mk.base;
    const bo = b.str(mk.at + 4, 2);
    le = bo === 'II' ? true : bo === 'MM' ? false : guessLE(b, ifdAt, mk.le ?? true);
  } else if (h === 'PENTAX \0') {
    ifdAt = mk.at + 10; base = mk.at; le = b.str(mk.at + 8, 2) === 'II';
  } else if (h.startsWith('RICOH\0II') || h.startsWith('RICOH\0MM')) {
    ifdAt = mk.at + 8; base = mk.at; le = h.startsWith('RICOH\0II');
  } else return { reason: 'model' };
  const { entries } = readIFD(b, ifdAt, le, base);
  const sc = entries.get(0x005d), d = entries.get(0x0006), t = entries.get(0x0007);
  if (!sc || sc.count !== 4) return { reason: 'model' };
  if (!d || d.count !== 4 || !t || t.count < 3) return { reason: 'model' };
  const raw = b.u32(sc.at, false);
  const date = b.u32(d.at, false);
  const time = ((b.u8at(t.at) << 24) | (b.u8at(t.at + 1) << 16) | (b.u8at(t.at + 2) << 8)) >>> 0;
  const v = (raw ^ date ^ (0xffffffff - time)) >>> 0;
  return { count: v, kind: 'shutter', tag: 'Pentax MakerNotes 0x005D ShutterCount (decrypted)' };
}

// Sony: tag 0x9050 is enciphered with c = b^3 mod 249 (Sony.pm Decipher); the counter offset depends on the model.
const SONY_DECIPHER = (() => {
  const t = new Uint8Array(256);
  for (let i = 0; i < 256; i++) t[i] = i;
  for (let x = 2; x <= 247; x++) t[(x * x * x) % 249] = x;
  return t;
})();
export function sonyDecipher(bytes) { const o = new Uint8Array(bytes.length); for (let i = 0; i < bytes.length; i++) o[i] = SONY_DECIPHER[bytes[i]]; return o; }

// The four layouts of tag 0x9050, with ExifTool's model conditions (Sony.pm, Tag9050a-d).
export function sonyLayout(model, firstBytes) {
  if (/^(DSC-|Stellar)/.test(model)) return null;
  if (/^(ILCE-(1M2|7M5|7RM6))/.test(model)) return firstBytes && firstBytes.slice(0, 5).every((x) => x === 0) ? 'd' : 'd-electronic';
  if (/^(ILCE-(6700|7CM2|7CR)|ILME-FX2|ZV-(E1|E10M2))\b/.test(model)) return 'd';
  if (/^(ILCE-(1\b|7M4|7RM5|7SM3)|ILME-FX3)/.test(model)) return 'c';
  if (/^(ILCE-(6100A?|6300|6400A?|6500|6600|7C|7M3|7RM2|7RM3A?|7RM4A?|7SM2|9|9M2)|ILCA-99M2|ZV-E10)\b/.test(model)) return 'b';
  if (!/^(ILCE-(1|6100|6300|6400|6500|6600|6700|7C|7M3|7M4|7M5|7RM2|7RM3A?|7RM4A?|7RM5|7RM6|7SM2|7SM3|9|9M2)|ILCA-99M2|ILME-(FX2|FX3)|ZV-)/.test(model)) return 'a';
  return null;
}
const SONY_OFFSET = { a: 0x32, b: 0x3a, c: 0x3a, d: 0x0a };

function sony(b, mk, model) {
  const h = b.str(mk.at, Math.min(12, mk.len));
  let ifdAt;
  if (/^SONY (DSC|CAM|MOBILE)/.test(h)) ifdAt = mk.at + 12;
  else if (/^(SONY PI|PREMI|SEMC)/.test(h)) return { reason: 'model' };
  else ifdAt = mk.at; // headerless (ARW/SR2)
  const le = guessLE(b, ifdAt, mk.le ?? true);
  const { entries } = readIFD(b, ifdAt, le, mk.base);
  const e = entries.get(0x9050);
  if (!e || e.size < 0x40 || !b.ok(e.at, Math.min(e.size, 0x40))) return { reason: 'model' };
  const n = Math.min(e.size, 0x100);
  b.need(e.at, n);
  const data = sonyDecipher(b.u8.subarray(e.at, e.at + n));
  const layout = sonyLayout(model, data);
  if (!layout) return { reason: 'model' };
  if (layout === 'd-electronic') return { reason: 'electronic', layout: 'd' };
  if (layout === 'd' && !/^(ILCE-(1M2|6700|7CM2|7CR|7M5|7RM6)|ILME-FX2)/.test(model)) return { reason: 'model' };
  const o = SONY_OFFSET[layout];
  const v = (data[o] | (data[o + 1] << 8) | (data[o + 2] << 16)) >>> 0; // int32u & 0x00ffffff
  return { count: v, kind: layout === 'd' ? 'mechanical' : 'images', layout, tag: `Sony MakerNotes 0x9050 (layout ${layout}, offset 0x${o.toString(16)})` };
}

// Canon: ShutterCount sits at a model-specific offset of CameraInfo (tag 0x000d) for a few models (Canon.pm).
// [model test, offset, extra test on (count, first bytes, firmware, fileType), adjust]
const CANON_TABLES = [
  { name: '1D Mark III', re: /\b1Ds? Mark III$/, off: 0x176, add: 1 },
  { name: 'R3', re: /\bEOS R3$/, off: 0x0fa9, when: (c, bytes) => c === 4608 && bytes[0] === 0xbb && bytes[1] === 0xcc, zeroInvalid: true },
  { name: 'R5/R6', re: /\bEOS R[56]$/, off: 0x0af1 },
  { name: 'R6 Mark II/R8/R50', re: /\bEOS (R6m2|R8|R50)$/, off: 0x0d29 },
  { name: 'R7/R10', re: /\bEOS R(7|10)$/, off: 0x0c93, when: (c, bytes) => c === 4608 && bytes[0] === 0xbb && bytes[1] === 0xcc, zeroInvalid: true },
  { name: 'R100', re: /\bEOS R100$/, off: 0x0acf, when: (c, bytes) => c === 4608 && bytes[0] === 0xbb && bytes[1] === 0xbb, zeroInvalid: true },
  { name: 'RP', re: /\bEOS RP$/, off: (fw) => (fw === '1.0.1' ? 0x095c : fw && fw >= '1.6.0' ? 0x0960 : null) },
  { name: 'G5 X Mark II', re: /\bG5 X Mark II$/, off: (fw, ft) => (ft === 'cr3' ? 0x0a95 : 0x0293) },
];
export const CANON_COUNT_MODELS = /\b(1Ds? Mark III|EOS (R3|R5|R6|R6m2|R8|R50|R7|R10|R100|RP)|G5 X Mark II)$/;

function canonFromIFD(b, ifdAt, le, base, model, fileType) {
  const { entries } = readIFD(b, ifdAt, le, base);
  const fwE = entries.get(0x0007);
  const fw = ((fwE ? asString(b, fwE) : '').match(/(\d+\.\d+\.\d+)/) || [])[1] || '';
  const ci = entries.get(0x000d);
  const table = CANON_TABLES.find((t) => t.re.test(model));
  if (!table) return { reason: 'model', firmware: fw };
  if (!ci) return { reason: 'missing', firmware: fw };
  const first = b.ok(ci.at, 2) ? [b.u8at(ci.at), b.u8at(ci.at + 1)] : [];
  if (table.when && !table.when(ci.count, first)) return { reason: 'missing', firmware: fw };
  const off = typeof table.off === 'function' ? table.off(fw, fileType) : table.off;
  if (off == null) return { reason: 'firmware', firmware: fw };
  if (off + 4 > ci.size || !b.ok(ci.at + off, 4)) return { reason: 'missing', firmware: fw };
  let v = b.u32(ci.at + off, le);
  if (table.zeroInvalid && (v === 0 || v === 65535 || v === 0xffffffff)) return { reason: 'composite', firmware: fw };
  v = (v + (table.add || 0)) >>> 0;
  return { count: v, kind: 'shutter', tag: `Canon CameraInfo (${table.name}) offset 0x${off.toString(16)}`, firmware: fw };
}

function canonFirmware(b, notes, cr3) {
  for (const m of notes) {
    const le = cr3 ? b.str(m.tiff, 2) === 'II' : guessLE(b, m.at, m.le ?? true);
    const { entries } = cr3 ? readIFD(b, m.tiff + b.u32(m.tiff + 4, le), le, m.tiff) : readIFD(b, m.at, le, m.base);
    const fw = ((asString(b, entries.get(0x0007)) || '').match(/(\d+\.\d+\.\d+)/) || [])[1];
    if (fw) return fw;
  }
  return '';
}

function canon(b, mk, model, fileType) {
  const le = guessLE(b, mk.at, mk.le ?? true);
  return canonFromIFD(b, mk.at, le, mk.base, model, fileType);
}

// ---------- main ----------

const EDITORS = /photoshop|lightroom|capture one|gimp|snapseed|luminar|darktable|rawtherapee|affinity|pixelmator|dxo|on1 |picasa|acdsee|paint\.net|windows photo|photos? \d|preview|instagram|facebook|whatsapp|wechat|google|apple|ios|android|imagemagick|exiftool|digikam|shotwell|faststone|irfanview|xnview|capture nx|nx studio|imaging edge|digital photo professional|silkypix|photo ?scape|canva|polarr|vsco/i;

const EXT_TYPES = { jpg: 'jpeg', jpeg: 'jpeg', jpe: 'jpeg' };

export function readShutterCount(input, name = '') {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
  const b = new Bin(u8);
  const ext = (name.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
  const r = { file: { ext, size: u8.byteLength, type: '' }, make: '', model: '', brand: '', software: '', date: '', makerNote: false, count: null, kind: '', tag: '', reason: '', notes: [], warnings: [], edited: false };

  let tiff = null, cr3 = null;
  try {
    if (b.ok(0, 16) && b.str(0, 16) === 'FUJIFILMCCD-RAW ') {
      r.file.type = 'raf';
      const jpg = b.u32(84, false);
      const at = findJpegExif(b, jpg);
      if (at != null) tiff = readTiff(b, at);
      else { r.make = 'FUJIFILM'; r.model = b.cstr(28, 32); }
    } else if (b.ok(0, 12) && b.str(4, 4) === 'ftyp') {
      const brand = b.str(8, 4);
      if (brand !== 'crx ') { r.file.type = 'heif'; r.reason = 'format'; r.notes.push('HEIF/HIF and MP4/MOV files are not supported yet. Use an original JPG or RAW photo from the same camera.'); return finish(r); }
      r.file.type = 'cr3';
      cr3 = readCR3(b);
    } else if (b.ok(0, 2) && b.u16(0, false) === 0xffd8) {
      r.file.type = 'jpeg';
      const at = findJpegExif(b, 0);
      if (at != null) tiff = readTiff(b, at);
    } else if (isTiffAt(b, 0)) {
      r.file.type = 'tiff';
      tiff = readTiff(b, 0);
    } else {
      r.reason = 'format';
      r.notes.push('This does not look like a camera photo. Choose an original JPG or RAW file (NEF, ARW, RAF, PEF, CR3, DNG).');
      return finish(r);
    }
  } catch (e) {
    if (!r.file.type) r.file.type = EXT_TYPES[ext] || ext;
    r.reason = 'corrupt';
    r.notes.push('The file could not be read to the end. It may be incomplete or damaged; try another original photo.');
    return finish(r);
  }

  if (cr3) { r.make = cr3.make; r.model = cr3.model; r.software = cr3.software; r.date = cr3.date; }
  else if (tiff) { r.make = tiff.make || r.make; r.model = tiff.model || r.model; r.software = tiff.software; r.date = tiff.date; }
  r.brand = brandOf(r.make, r.model);

  if (!tiff && !cr3) { r.reason = 'no-exif'; return finish(r); }
  const mk = tiff ? tiff.makerNote : (cr3.makerNotes.length ? cr3.makerNotes[0] : null);
  r.makerNote = Boolean(mk);
  if (r.software && EDITORS.test(r.software) && !/^(Ver|Version|Firmware|V\d|\d)/i.test(r.software)) r.edited = true;

  // Canon firmware (maker-note tag 0x0007, CanonFirmwareVersion) for every Canon model, not only the counted ones
  if (r.brand === 'canon' && mk) try { r.firmware = canonFirmware(b, tiff ? [mk] : cr3.makerNotes, Boolean(cr3)); } catch (_) { /* firmware stays unknown */ }

  if (['olympus', 'panasonic', 'leica'].includes(r.brand)) { r.reason = 'brand'; return finish(r); }
  if (!r.brand || r.brand === 'other') { r.reason = r.brand ? 'brand' : 'no-exif'; return finish(r); }
  if (r.brand === 'canon' && r.model && !CANON_COUNT_MODELS.test(r.model)) { r.reason = 'model'; return finish(r); }
  if (!mk) { r.reason = 'no-makernote'; return finish(r); }

  let got = null;
  try {
    if (r.brand === 'nikon') got = nikon(b, mk);
    else if (r.brand === 'fujifilm') got = fujifilm(b, mk, r.model);
    else if (r.brand === 'pentax') got = pentax(b, mk);
    else if (r.brand === 'sony') got = sony(b, mk, r.model);
    else if (r.brand === 'canon') {
      if (cr3) {
        got = { reason: 'model' };
        for (const m of cr3.makerNotes) {
          const le = b.str(m.tiff, 2) === 'II';
          const g = canonFromIFD(b, m.tiff + b.u32(m.tiff + 4, le), le, m.tiff, r.model, 'cr3');
          if (g.firmware) r.firmware = g.firmware;
          if (g.count != null) { got = g; break; }
          if (g.reason !== 'missing' || got.reason === 'model') got = g;
        }
        if (got.count == null && cr3.ctmdTruncated) got = { reason: 'truncated' };
      } else got = canon(b, mk, r.model, r.file.type === 'jpeg' ? 'jpeg' : 'raw');
    }
  } catch (_) {
    got = { reason: 'corrupt-makernote' };
  }
  Object.assign(r, { count: got.count ?? null, kind: got.kind || '', tag: got.tag || '', reason: got.count != null ? '' : got.reason, layout: got.layout || '' });
  if (got.firmware) r.firmware = got.firmware;
  if (got.raw != null && got.raw !== got.count) r.rawValue = got.raw;
  if (got.fuji) r.fujiCoding = got.fuji;
  return finish(r);
}

// ---------- honest notes per brand / result ----------

export const HOW_TO_ON_CAMERA = {
  canon: 'Most Canon DSLRs (5D, 6D, 7D, 80D, 90D, Rebel/Kiss and similar) do not write the count into photos. It can be read from the camera itself over USB with a program made for Canon bodies, or by a Canon service centre.',
  olympus: 'Olympus and OM System cameras do not write the count into photos. It is shown on a hidden service screen in the camera menu; the button sequence differs by model, so search for your exact model plus "hidden menu shutter count", or ask the seller for a photo of that screen.',
  panasonic: 'Panasonic Lumix cameras do not write the count into photos. Some models show it on a hidden service screen; the steps differ by model, so search for your exact model plus "shutter count", or ask a Panasonic service centre.',
  leica: 'Leica cameras do not write the count into photos in a form this tool can read. Some models show it in a hidden menu or service screen; check with Leica customer care or a Leica dealer for your model.',
  fujifilm: 'Older Fujifilm models (X-E2, X100T and earlier, FinePix) do not write a counter into photos. A Fujifilm service centre can read the count from the camera.',
  sony: 'Sony compact (RX, DSC) and phone models do not store a counter this tool can read. A Sony service centre can read it from the camera.',
  nikon: 'Coolpix compacts and the very first Nikon DSLRs (D1, D100) do not store the count. A Nikon service centre can read it from the camera.',
  pentax: 'Early Pentax DSLRs (*ist D, *ist DS) and Optio compacts do not store the count. A Ricoh/Pentax service centre can read it from the camera.',
};

// phone makers and models (a phone photo gets its own "no counter" message)
const PHONE = /\b(apple|iphone|samsung|galaxy|sm-[a-z]?\d|google|pixel|xiaomi|redmi|huawei|honor|oppo|oneplus|vivo|realme|motorola|nothing phone|xperia)/i;
const BRAND_NAME = { nikon: 'Nikon', sony: 'Sony', fujifilm: 'Fujifilm', canon: 'Canon', pentax: 'Pentax / Ricoh', olympus: 'Olympus / OM System', panasonic: 'Panasonic', leica: 'Leica', other: 'This camera' };
export const BRAND_SUPPORT = { nikon: 'supported', pentax: 'supported', sony: 'supported', fujifilm: 'beta', canon: 'beta', olympus: 'not-supported', panasonic: 'not-supported', leica: 'not-supported', other: 'not-supported' };

function finish(r) {
  const brandName = BRAND_NAME[r.brand] || 'This camera';
  r.brandName = r.brand ? brandName : '';
  r.support = r.brand ? BRAND_SUPPORT[r.brand] || 'not-supported' : '';
  if (r.count != null) {
    if (r.brand === 'sony' && r.layout === 'd') { r.support = 'beta'; r.notes.push('Sony: for this model the number counts mechanical shutter actuations only. Photos taken with the electronic shutter or silent shooting do not add to it.'); }
    else if (r.brand === 'sony') r.notes.push('Sony: the number counts exposures made by the camera. It may not increase in silent shooting on some models.');
    if (r.brand === 'sony' && /^ILCE-7R?$/.test(r.model)) r.notes.push('The first A7 and A7R restart this counter after 65,535, so a high-mileage body can show a low number.');
    if (r.brand === 'sony' && /^(ILCE-(7|7R|7S|7M2))$/.test(r.model)) r.notes.push('On this model only the main counter is read; a second counter moves with firmware versions and is skipped.');
    if (r.brand === 'nikon') r.notes.push('Nikon: the number includes mechanical and electronic shutter releases.');
    if (r.brand === 'nikon' && /\bZ\s?\d/.test(r.model) && !/(Z 9|Z70)\s*$/.test(r.model)) { r.support = 'beta'; r.notes.push('Nikon Z: this model has not been checked against a real file yet, but it uses the same counter as the Z 9 and the DSLRs.'); }
    if (r.brand === 'pentax') r.notes.push('Pentax: the counter can be reset when the camera is serviced, and it does not count Live View or video.');
    if (r.brand === 'fujifilm') {
      if (r.fujiCoding === 'full') r.notes.push('Fujifilm: this is the camera\'s internal image count. It can reset to 0 after a firmware update. On this model all 16 bits of the counter are read, so it goes up to 65,535 (ExifTool reads only 15 bits and would show 32,768 less above 32,767).');
      else if (r.fujiCoding === 'first') r.notes.push('Fujifilm: this is the camera\'s internal image count. It can reset to 0 after a firmware update. On this model the stored number starts again after 32,767; this photo is still in the first 32,768 pictures.');
      else if (r.fujiCoding === 'second') r.notes.push(`Fujifilm: this is the camera's internal image count. On this model the stored number starts again after 32,767, and this photo stores ${r.rawValue}, so 32,768 has been added. This follows how Fujifilm owners report the counter works and has not yet been checked with a real file from such a body. A body past 65,535 pictures, or one reset by a firmware update, would show a different number.`);
      else r.notes.push('Fujifilm: this is the camera\'s internal image count. It can reset to 0 after a firmware update, and it may restart after 32,767, so a body with very heavy use can show a lower number than its real total.');
      r.notes.push('It counts pictures taken, including electronic-shutter and pre-shot frames, so it can be higher than the number of mechanical shutter actions.');
    }
    if (r.brand === 'canon') {
      if (/\bEOS (R8|R50|R100)$/.test(r.model)) r.notes.push('Canon: this body has no fully mechanical shutter, so the number counts electronic and electronic-first-curtain exposures.');
      else if (/1Ds? Mark III$/.test(r.model)) r.notes.push('Canon 1D Mark III: this counter is known to be right only on some bodies, even with the same firmware. Compare it with a service-centre reading before relying on it.');
      else r.notes.push('Canon: the number includes electronic and mechanical shutter exposures.');
      r.notes.push('Canon support is in beta: the location of the counter was worked out by the community, not published by Canon.');
    }
    if (r.count > 1500000) r.warnings.push('This number is unusually high and may be a misread. Try another original photo, ideally a RAW file, from the same camera.');
    if (r.count === 0) r.warnings.push('The camera stored 0. This can happen right after a reset, or (on some models) for photos taken with the electronic shutter. Try another photo taken with the mechanical shutter.');
  } else {
    const how = HOW_TO_ON_CAMERA[r.brand];
    if (['model', 'brand'].includes(r.reason)) r.support = 'not-supported';
    switch (r.reason) {
      case 'no-exif': r.warnings.push('This file has no camera information at all, so it is not the original from the camera. Messaging apps, social sites, screenshots and exports remove it. Copy the original JPG or RAW straight from the memory card (card reader or USB cable).'); break;
      case 'no-makernote': r.warnings.push(`This is a copy of a ${brandName} photo without the maker notes, where the counter is stored. Phone and camera-app transfers, editing apps, exports and messaging apps can drop them. ${r.brand === 'sony'
        ? 'Copy the original JPG or ARW straight from the memory card, or in Sony\'s Creators\' App or Imaging Edge Mobile set the import size to "Original" (Creators\' App sends 2M copies by default).'
        : 'Copy the original JPG or RAW straight from the memory card (card reader or USB cable), or set your camera app\'s import size to "Original".'}`); break;
      case 'brand': r.notes.push(how || (PHONE.test(`${r.make} ${r.model}`) ? 'This photo was taken with a phone, and phones have no shutter counter to read. Choose a photo taken with the camera you want to check, copied straight from its memory card.' : 'This camera brand does not store a shutter counter in its photos that this tool can read.')); break;
      case 'electronic': r.warnings.push('This photo was taken with the electronic shutter, and this Sony model only writes the (mechanical) shutter count when the mechanical shutter is used. Take one photo with the mechanical shutter and check that file.'); r.support = 'beta'; break;
      case 'composite': r.warnings.push('This looks like a composite image (for example a panorama made in the camera), which does not carry the counter. Use a normal single photo.'); break;
      case 'fuji-firmware': r.notes.push('This photo stores 1 as the image count. Early firmware on the X-T2 and X-Pro2 writes this fixed value instead of a real count. Update the camera firmware, take a new photo and check that file.'); break;
      case 'firmware': r.notes.push(`For the EOS RP the counter is only known for firmware 1.0.1 and 1.6.0 or later${r.firmware ? ` (this file: ${r.firmware})` : ''}. Update the camera firmware and take a new photo.`); break;
      case 'truncated': r.warnings.push('The end of this CR3 file is missing, and Canon stores the counter there. Copy the whole file again from the card.'); break;
      case 'missing': r.warnings.push('The counter was not found where this model normally stores it. If the file was edited or converted, try the original from the memory card.'); break;
      case 'model':
        if (r.brand === 'canon') r.notes.push(`Canon writes the count into photos only for some EOS R models (R3, R5, R6, R6 Mark II, R7, R8, R10, R50, R100, RP) and the 1D Mark III. ${how}`);
        else if (r.brand === 'sony' && /^DSLR-A/.test(r.model)) r.notes.push('Older Sony A-mount DSLRs (DSLR-A models) keep the counter in a different place that this tool cannot read yet. Support may come later.');
        else r.notes.push(`The reader could not locate a supported counter for this ${brandName} model. ${how || ''}`.trim());
        break;
      case 'corrupt-makernote': r.warnings.push('The maker notes in this file are damaged or in a layout this tool does not know yet. Try another original photo, or email us the file details.'); break;
      default: break;
    }
  }
  if (r.edited && r.reason === 'no-makernote') r.warnings = [`The file lists "${r.software}" as its software, so it is an edited or exported copy and the maker notes with the counter are gone. Use the original file: the JPG or RAW straight from the memory card.`];
  else if (r.edited && r.count == null && !['no-exif', 'format', 'brand', 'model'].includes(r.reason)) r.warnings.unshift(`This file was saved by "${r.software}", which may have removed the counter. Use the original file from the memory card.`);
  else if (r.edited && r.count != null) r.notes.push(`This file was saved by "${r.software}". If the number looks wrong, check the original file from the memory card.`);
  return r;
}
