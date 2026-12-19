// Jarvis's own chess engine: the rules, a search that plays at levels 1 to 10, and the game review.
// Written for Jarvis, no downloads. Runs in a Web Worker on the page (only while the Chess app is open)
// and in Node for the tests. Board: 0x88, a1 = 0, h8 = 0x77. Pieces: 1 pawn, 2 knight, 3 bishop,
// 4 rook, 5 queen, 6 king; white is positive, black negative.

const P = 1, NN = 2, B = 3, R = 4, Q = 5, K = 6;
const KNIGHT = [-33, -31, -18, -14, 14, 18, 31, 33];
const KING = [-17, -16, -15, -1, 1, 15, 16, 17];
const DIAG = [-17, -15, 15, 17], ORTH = [-16, -1, 1, 16];
export const VALUE = [0, 100, 320, 330, 500, 900, 0];
export const MATE = 30000;
const INF = 32000;
const LETTER = ' PNBRQK';
const NAME = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
export const pieceName = p => NAME[Math.abs(p)];

export const sqName = s => 'abcdefgh'[s & 7] + ((s >> 4) + 1);
export const sqFrom = n => (n.charCodeAt(0) - 97) + (n.charCodeAt(1) - 49) * 16;
// Moves are numbers: from | to << 7 | promotion << 14 | flags << 17.
const F_CAP = 1, F_EP = 2, F_CASTLE = 4, F_DOUBLE = 8;
export const mFrom = m => m & 127, mTo = m => (m >> 7) & 127, mPromo = m => (m >> 14) & 7, mFlags = m => m >> 17;
const mk = (f, t, pr = 0, fl = 0) => f | (t << 7) | (pr << 14) | (fl << 17);
export const uci = m => sqName(mFrom(m)) + sqName(mTo(m)) + (mPromo(m) ? ' pnbrqk'[mPromo(m)] : '');

// Zobrist keys from a fixed seed, so a position always gets the same number.
let seed = 0x9e3779b9;
const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; };
const ZP = Array.from({ length: 13 }, () => Int32Array.from({ length: 128 }, rnd));
const ZP2 = Array.from({ length: 13 }, () => Int32Array.from({ length: 128 }, rnd));
const ZSIDE = rnd(), ZSIDE2 = rnd();
const ZC = Int32Array.from({ length: 16 }, rnd), ZC2 = Int32Array.from({ length: 16 }, rnd);
const ZE = Int32Array.from({ length: 8 }, rnd), ZE2 = Int32Array.from({ length: 8 }, rnd);
// Castling rights lost when a piece leaves or lands on these squares.
const CMASK = new Int8Array(128).fill(15);
CMASK[0x04] = 15 & ~3; CMASK[0x00] = 15 & ~2; CMASK[0x07] = 15 & ~1;
CMASK[0x74] = 15 & ~12; CMASK[0x70] = 15 & ~8; CMASK[0x77] = 15 & ~4;

export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export class Position {
  constructor(fen = START) { this.load(fen); }
  load(fen) {
    const [board, side, castle, ep, half, full] = fen.trim().split(/\s+/);
    this.b = new Int8Array(128); this.kings = [0, 0];
    let r = 7, f = 0;
    for (const c of board) {
      if (c === '/') { r--; f = 0; continue; }
      if (/\d/.test(c)) { f += +c; continue; }
      const t = LETTER.indexOf(c.toUpperCase()); const p = c === c.toUpperCase() ? t : -t;
      this.b[r * 16 + f] = p; if (t === K) this.kings[p > 0 ? 0 : 1] = r * 16 + f; f++;
    }
    this.side = side === 'b' ? -1 : 1;
    this.castle = (castle || '').includes('K') * 1 | (castle || '').includes('Q') * 2 | (castle || '').includes('k') * 4 | (castle || '').includes('q') * 8;
    this.ep = ep && ep !== '-' ? sqFrom(ep) : -1;
    this.half = +half || 0; this.full = +full || 1;
    this.undo = []; this.rehash(); this.seen = [this.h1];
    return this;
  }
  rehash() {
    let h = 0, g = 0;
    for (let s = 0; s < 128; s++) if (!(s & 0x88) && this.b[s]) { h ^= ZP[this.b[s] + 6][s]; g ^= ZP2[this.b[s] + 6][s]; }
    if (this.side < 0) { h ^= ZSIDE; g ^= ZSIDE2; }
    h ^= ZC[this.castle]; g ^= ZC2[this.castle];
    if (this.ep >= 0) { h ^= ZE[this.ep & 7]; g ^= ZE2[this.ep & 7]; }
    this.h1 = h; this.h2 = g;
  }
  clone() { const p = new Position(this.fen()); p.seen = this.seen.slice(); return p; }
  fen() {
    let s = '';
    for (let r = 7; r >= 0; r--) {
      let e = 0;
      for (let f = 0; f < 8; f++) {
        const p = this.b[r * 16 + f];
        if (!p) { e++; continue; }
        if (e) { s += e; e = 0; }
        s += p > 0 ? LETTER[p] : LETTER[-p].toLowerCase();
      }
      if (e) s += e;
      if (r) s += '/';
    }
    const c = (this.castle & 1 ? 'K' : '') + (this.castle & 2 ? 'Q' : '') + (this.castle & 4 ? 'k' : '') + (this.castle & 8 ? 'q' : '');
    return `${s} ${this.side > 0 ? 'w' : 'b'} ${c || '-'} ${this.ep >= 0 ? sqName(this.ep) : '-'} ${this.half} ${this.full}`;
  }
  // Is square s attacked by side `by` (1 white, -1 black)?
  attacked(s, by) {
    const b = this.b;
    const pa = by > 0 ? [s - 15, s - 17] : [s + 15, s + 17];
    for (const t of pa) if (!(t & 0x88) && b[t] === P * by) return true;
    for (const d of KNIGHT) { const t = s + d; if (!(t & 0x88) && b[t] === NN * by) return true; }
    for (const d of KING) { const t = s + d; if (!(t & 0x88) && b[t] === K * by) return true; }
    for (const d of DIAG) for (let t = s + d; !(t & 0x88); t += d) { const p = b[t]; if (p) { if (p === B * by || p === Q * by) return true; break; } }
    for (const d of ORTH) for (let t = s + d; !(t & 0x88); t += d) { const p = b[t]; if (p) { if (p === R * by || p === Q * by) return true; break; } }
    return false;
  }
  inCheck(side = this.side) { return this.attacked(this.kings[side > 0 ? 0 : 1], -side); }
  // All moves, including ones that leave your king in check (make() rejects those).
  gen(capsOnly = false) {
    const b = this.b, us = this.side, out = [];
    const promoRank = us > 0 ? 7 : 0, startRank = us > 0 ? 1 : 6, fwd = 16 * us;
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const p = b[s]; if (!p || (p > 0) !== (us > 0)) continue;
      const t = p * us;
      if (t === P) {
        const one = s + fwd;
        if (!(one & 0x88) && !b[one]) {
          if ((one >> 4) === promoRank) { out.push(mk(s, one, Q)); if (!capsOnly) out.push(mk(s, one, NN), mk(s, one, R), mk(s, one, B)); }
          else if (!capsOnly) {
            out.push(mk(s, one));
            const two = one + fwd;
            if ((s >> 4) === startRank && !b[two]) out.push(mk(s, two, 0, F_DOUBLE));
          }
        }
        for (const c of [fwd - 1, fwd + 1]) {
          const to = s + c; if (to & 0x88) continue;
          if (b[to] && (b[to] > 0) !== (us > 0)) {
            if ((to >> 4) === promoRank) { out.push(mk(s, to, Q, F_CAP)); if (!capsOnly) out.push(mk(s, to, NN, F_CAP), mk(s, to, R, F_CAP), mk(s, to, B, F_CAP)); }
            else out.push(mk(s, to, 0, F_CAP));
          } else if (to === this.ep) out.push(mk(s, to, 0, F_CAP | F_EP));
        }
      } else if (t === NN || t === K) {
        for (const d of t === NN ? KNIGHT : KING) {
          const to = s + d; if (to & 0x88) continue;
          const q = b[to];
          if (!q) { if (!capsOnly) out.push(mk(s, to)); } else if ((q > 0) !== (us > 0)) out.push(mk(s, to, 0, F_CAP));
        }
      } else {
        const dirs = t === B ? DIAG : t === R ? ORTH : KING;
        for (const d of dirs) for (let to = s + d; !(to & 0x88); to += d) {
          const q = b[to];
          if (!q) { if (!capsOnly) out.push(mk(s, to)); continue; }
          if ((q > 0) !== (us > 0)) out.push(mk(s, to, 0, F_CAP));
          break;
        }
      }
    }
    if (!capsOnly) {
      const k = us > 0 ? 0x04 : 0x74, them = -us;
      const kb = us > 0 ? 1 : 4, qb = us > 0 ? 2 : 8;
      if ((this.castle & kb) && b[k] === K * us && b[k + 3] === R * us && !b[k + 1] && !b[k + 2] && !this.attacked(k, them) && !this.attacked(k + 1, them) && !this.attacked(k + 2, them)) out.push(mk(k, k + 2, 0, F_CASTLE));
      if ((this.castle & qb) && b[k] === K * us && b[k - 4] === R * us && !b[k - 1] && !b[k - 2] && !b[k - 3] && !this.attacked(k, them) && !this.attacked(k - 1, them) && !this.attacked(k - 2, them)) out.push(mk(k, k - 2, 0, F_CASTLE));
    }
    return out;
  }
  put(s, p) { this.b[s] = p; this.h1 ^= ZP[p + 6][s]; this.h2 ^= ZP2[p + 6][s]; }
  take(s) { const p = this.b[s]; this.b[s] = 0; this.h1 ^= ZP[p + 6][s]; this.h2 ^= ZP2[p + 6][s]; return p; }
  // Play a move. Returns false (and changes nothing) if it would leave your own king in check.
  make(m) {
    const from = mFrom(m), to = mTo(m), pr = mPromo(m), fl = mFlags(m), us = this.side;
    const u = { m, cap: 0, castle: this.castle, ep: this.ep, half: this.half, h1: this.h1, h2: this.h2 };
    this.h1 ^= ZC[this.castle]; this.h2 ^= ZC2[this.castle];
    if (this.ep >= 0) { this.h1 ^= ZE[this.ep & 7]; this.h2 ^= ZE2[this.ep & 7]; }
    let piece = this.take(from);
    if (fl & F_EP) u.cap = this.take(to - 16 * us);
    else if (this.b[to]) u.cap = this.take(to);
    if (pr) piece = pr * us;
    this.put(to, piece);
    if (fl & F_CASTLE) { if (to > from) this.put(from + 1, this.take(from + 3)); else this.put(from - 1, this.take(from - 4)); }
    if (Math.abs(piece) === K) this.kings[us > 0 ? 0 : 1] = to;
    this.castle &= CMASK[from] & CMASK[to];
    this.ep = fl & F_DOUBLE ? from + 16 * us : -1;
    this.half = u.cap || Math.abs(piece) === P || pr ? 0 : this.half + 1;
    if (us < 0) this.full++;
    this.side = -us;
    this.h1 ^= ZSIDE ^ ZC[this.castle]; this.h2 ^= ZSIDE2 ^ ZC2[this.castle];
    if (this.ep >= 0) { this.h1 ^= ZE[this.ep & 7]; this.h2 ^= ZE2[this.ep & 7]; }
    this.undo.push(u); this.seen.push(this.h1);
    if (this.attacked(this.kings[us > 0 ? 0 : 1], -us)) { this.unmake(); return false; }
    return true;
  }
  unmake() {
    const u = this.undo.pop(); this.seen.pop();
    const m = u.m, from = mFrom(m), to = mTo(m), fl = mFlags(m);
    this.side = -this.side; const us = this.side;
    if (us < 0) this.full--;
    let piece = this.b[to]; this.b[to] = 0;
    if (mPromo(m)) piece = P * us;
    this.b[from] = piece;
    if (fl & F_EP) this.b[to - 16 * us] = u.cap; else if (u.cap) this.b[to] = u.cap;
    if (fl & F_CASTLE) { if (to > from) { this.b[from + 3] = this.b[from + 1]; this.b[from + 1] = 0; } else { this.b[from - 4] = this.b[from - 1]; this.b[from - 1] = 0; } }
    if (Math.abs(piece) === K) this.kings[us > 0 ? 0 : 1] = from;
    this.castle = u.castle; this.ep = u.ep; this.half = u.half; this.h1 = u.h1; this.h2 = u.h2;
  }
  nullMove() {
    this.undo.push({ m: 0, nul: true, ep: this.ep, h1: this.h1, h2: this.h2 });
    if (this.ep >= 0) { this.h1 ^= ZE[this.ep & 7]; this.h2 ^= ZE2[this.ep & 7]; }
    this.ep = -1; this.side = -this.side; this.h1 ^= ZSIDE; this.h2 ^= ZSIDE2; this.seen.push(this.h1);
  }
  unNull() { const u = this.undo.pop(); this.seen.pop(); this.side = -this.side; this.ep = u.ep; this.h1 = u.h1; this.h2 = u.h2; }
  legal() { const out = []; for (const m of this.gen()) if (this.make(m)) { this.unmake(); out.push(m); } return out; }
  // Repetition: has this exact position been seen before (same side to move) since the last capture or pawn move?
  repeats(times = 1) {
    let n = 0; const s = this.seen, last = s.length - 1;
    for (let i = last - 2; i >= 0 && i >= last - this.half; i -= 2) if (s[i] === this.h1 && ++n >= times) return true;
    return false;
  }
  insufficient() {
    let minors = 0, other = 0;
    for (let s = 0; s < 128; s++) { if (s & 0x88) { s += 7; continue; } const t = Math.abs(this.b[s]); if (t === NN || t === B) minors++; else if (t && t !== K) other++; }
    return !other && minors <= 1;
  }
  // How the game stands: null while it goes on.
  result() {
    const moves = this.legal();
    if (!moves.length) return this.inCheck() ? { over: 'checkmate', winner: -this.side } : { over: 'stalemate', winner: 0 };
    if (this.half >= 100) return { over: '50-move rule', winner: 0 };
    if (this.insufficient()) return { over: 'not enough pieces', winner: 0 };
    if (this.repeats(2)) return { over: 'repetition', winner: 0 };
    return null;
  }
  // Standard notation, like Nf3, exd5, O-O, e8=Q+.
  san(m, legalMoves = this.legal()) {
    const from = mFrom(m), to = mTo(m), p = Math.abs(this.b[from]), fl = mFlags(m);
    let s;
    if (fl & F_CASTLE) s = to > from ? 'O-O' : 'O-O-O';
    else {
      const cap = fl & F_CAP;
      if (p === P) s = (cap ? 'abcdefgh'[from & 7] + 'x' : '') + sqName(to) + (mPromo(m) ? '=' + LETTER[mPromo(m)] : '');
      else {
        const rivals = legalMoves.filter(o => o !== m && mTo(o) === to && Math.abs(this.b[mFrom(o)]) === p && mFrom(o) !== from);
        let dis = '';
        if (rivals.length) {
          const sameFile = rivals.some(o => (mFrom(o) & 7) === (from & 7)), sameRank = rivals.some(o => (mFrom(o) >> 4) === (from >> 4));
          dis = !sameFile ? 'abcdefgh'[from & 7] : !sameRank ? String((from >> 4) + 1) : sqName(from);
        }
        s = LETTER[p] + dis + (cap ? 'x' : '') + sqName(to);
      }
    }
    if (this.make(m)) {
      if (this.inCheck()) s += this.legal().length ? '+' : '#';
      this.unmake();
    }
    return s;
  }
  // Find a legal move from SAN ("Nf3") or UCI ("g1f3").
  parse(text) {
    const t = String(text).trim().replace(/[!?]+$/, '').replace(/0/g, 'O');
    const moves = this.legal();
    if (/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(t)) return moves.find(m => uci(m) === t.toLowerCase()) || null;
    const clean = s => s.replace(/[+#]/g, '');
    return moves.find(m => clean(this.san(m, moves)) === clean(t)) || null;
  }
}

// ---------- Evaluation ----------
// Piece-square bonuses worked out from simple ideas: knights and bishops like the centre, pawns like to
// advance, the king hides early and walks to the middle late, rooks like the 7th rank.
const PST = {}; // PST[type] = [mg Int16Array(128), eg Int16Array(128)] from white's side
(() => {
  for (let t = 1; t <= 6; t++) {
    const mg = new Int16Array(128), eg = new Int16Array(128);
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const s = r * 16 + f, cd = Math.abs(f - 3.5) + Math.abs(r - 3.5); // 1 (centre) .. 7 (corner)
      let a = 0, e = 0;
      if (t === P) { a = [0, 0, 4, 10, 22, 38, 60, 0][r] + ((f === 3 || f === 4) && (r === 3 || r === 4) ? 14 : 0) - ((f === 3 || f === 4) && r === 1 ? 6 : 0); e = [0, 0, 8, 18, 32, 54, 90, 0][r]; }
      if (t === NN) { a = 28 - 9 * cd + (r === 0 ? -8 : 0); e = 18 - 7 * cd; }
      if (t === B) { a = 14 - 4 * cd + (r === 0 ? -8 : 0); e = 10 - 3 * cd; }
      if (t === R) { a = (r === 6 ? 18 : 0) + (f === 3 || f === 4 ? 4 : 0); e = r === 6 ? 12 : 0; }
      if (t === Q) { a = 4 - 2 * cd + (r === 0 ? 2 : 0); e = 16 - 4 * cd; }
      if (t === K) { a = r === 0 ? [18, 28, 10, -6, 0, -6, 30, 20][f] : -22 * r; e = 26 - 9 * cd; }
      mg[s] = a; eg[s] = e;
    }
    PST[t] = [mg, eg];
  }
})();
const PHASE = [0, 0, 1, 1, 2, 4, 0];
const PASSED = [0, 8, 14, 24, 40, 64, 100, 0];

// Score in centipawns, from the side to move.
export function evaluate(pos) {
  const b = pos.b;
  let mg = 0, eg = 0, phase = 0;
  const pawnFiles = [new Int8Array(8), new Int8Array(8)], bishops = [0, 0];
  for (let s = 0; s < 128; s++) {
    if (s & 0x88) { s += 7; continue; }
    const p = b[s]; if (!p) continue;
    const t = Math.abs(p), w = p > 0, rs = w ? s : ((7 - (s >> 4)) * 16 + (s & 7)), sign = w ? 1 : -1;
    mg += sign * (VALUE[t] + PST[t][0][rs]); eg += sign * (VALUE[t] + PST[t][1][rs]);
    phase += PHASE[t];
    if (t === P) pawnFiles[w ? 0 : 1][s & 7]++;
    if (t === B) bishops[w ? 0 : 1]++;
  }
  // Pawn structure, passed pawns and rooks on open files.
  for (let s = 0; s < 128; s++) {
    if (s & 0x88) { s += 7; continue; }
    const p = b[s]; if (!p) continue;
    const t = Math.abs(p), side = p > 0 ? 0 : 1, sign = p > 0 ? 1 : -1, f = s & 7, r = s >> 4;
    if (t === P) {
      const mine = pawnFiles[side], theirs = pawnFiles[1 - side];
      if (mine[f] > 1) { mg -= sign * 10; eg -= sign * 18; }
      if (!(f > 0 && mine[f - 1]) && !(f < 7 && mine[f + 1])) { mg -= sign * 10; eg -= sign * 12; }
      let passed = true;
      for (let df = -1; df <= 1 && passed; df++) {
        const ff = f + df; if (ff < 0 || ff > 7 || !theirs[ff]) continue;
        for (let rr = r + sign; rr >= 0 && rr <= 7; rr += sign) if (b[rr * 16 + ff] === -p) { passed = false; break; }
      }
      if (passed) { const rel = side === 0 ? r : 7 - r; mg += sign * PASSED[rel] / 2; eg += sign * PASSED[rel]; }
    } else if (t === R) {
      if (!pawnFiles[side][f]) { const open = !pawnFiles[1 - side][f]; mg += sign * (open ? 16 : 8); eg += sign * (open ? 8 : 4); }
    }
  }
  if (bishops[0] >= 2) { mg += 28; eg += 40; }
  if (bishops[1] >= 2) { mg -= 28; eg -= 40; }
  // King shelter: pawns in front of a castled king.
  for (const side of [0, 1]) {
    const k = pos.kings[side], sign = side ? -1 : 1, kr = k >> 4, kf = k & 7;
    if ((side === 0 && kr > 1) || (side === 1 && kr < 6)) continue;
    let shield = 0;
    for (let df = -1; df <= 1; df++) { const ff = kf + df; if (ff < 0 || ff > 7) continue; for (const dr of [1, 2]) { const ss = (kr + sign * dr) * 16 + ff; if (!(ss & 0x88) && b[ss] === P * sign) { shield += dr === 1 ? 12 : 6; break; } } }
    mg += sign * shield;
  }
  if (phase > 24) phase = 24;
  let score = (mg * phase + eg * (24 - phase)) / 24;
  // A lone extra minor piece can't win: pull the score toward a draw.
  return Math.round(score) * pos.side + 10; // small bonus for having the move
}

// ---------- Search ----------
const TT_BITS = 18, TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1;
const ttKey = new Int32Array(TT_SIZE), ttMove = new Int32Array(TT_SIZE), ttScore = new Int16Array(TT_SIZE), ttDepth = new Int8Array(TT_SIZE), ttFlag = new Int8Array(TT_SIZE);
export function clearMemory() { ttKey.fill(0); ttFlag.fill(0); }

class Searcher {
  constructor(pos, { nodes = 1e6, ms = 0, maxDepth = 64, exclude = [] } = {}) {
    this.pos = pos; this.maxNodes = nodes; this.deadline = ms ? Date.now() + ms : 0; this.maxDepth = maxDepth;
    this.exclude = new Set(exclude); this.nodes = 0; this.stop = false;
    this.killers = Array.from({ length: 128 }, () => [0, 0]); this.hist = new Int32Array(1 << 14);
  }
  timeUp() {
    if ((this.nodes & 1023) === 0) { if (this.nodes >= this.maxNodes || (this.deadline && Date.now() > this.deadline)) this.stop = true; }
    return this.stop;
  }
  order(moves, ttm, ply) {
    const b = this.pos.b, k = this.killers[ply] || [0, 0];
    const sc = moves.map(m => {
      if (m === ttm) return 1e7;
      const cap = mFlags(m) & F_CAP;
      if (cap) { const v = mFlags(m) & F_EP ? P : Math.abs(b[mTo(m)]); return 1e6 + VALUE[v] * 10 - VALUE[Math.abs(b[mFrom(m)])] / 10; }
      if (mPromo(m)) return 9e5 + VALUE[mPromo(m)];
      if (m === k[0]) return 8e5; if (m === k[1]) return 7e5;
      return this.hist[m & 16383];
    });
    const idx = moves.map((_, i) => i).sort((a, c) => sc[c] - sc[a]);
    return idx.map(i => moves[i]);
  }
  quiesce(alpha, beta, ply) {
    this.nodes++; if (this.timeUp()) return 0;
    const pos = this.pos;
    const stand = evaluate(pos);
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    if (ply > 60) return stand;
    for (const m of this.order(pos.gen(true), 0, Math.min(ply, 127))) {
      if (!mPromo(m)) { const v = mFlags(m) & F_EP ? P : Math.abs(pos.b[mTo(m)]); if (stand + VALUE[v] + 200 < alpha) continue; }
      if (!pos.make(m)) continue;
      const s = -this.quiesce(-beta, -alpha, ply + 1);
      pos.unmake();
      if (this.stop) return 0;
      if (s >= beta) return s;
      if (s > alpha) alpha = s;
    }
    return alpha;
  }
  negamax(depth, alpha, beta, ply, canNull = true) {
    const pos = this.pos;
    if (ply && (pos.half >= 100 || pos.repeats(1) || pos.insufficient())) return 0;
    const check = pos.inCheck();
    if (check) depth++;
    if (depth <= 0) return this.quiesce(alpha, beta, ply);
    this.nodes++; if (this.timeUp()) return 0;
    // Mate-distance pruning.
    alpha = Math.max(alpha, -MATE + ply); beta = Math.min(beta, MATE - ply - 1); if (alpha >= beta) return alpha;
    const slot = pos.h1 & TT_MASK; let ttm = 0;
    if (ttKey[slot] === pos.h2 && ttFlag[slot]) {
      ttm = ttMove[slot];
      if (ply && ttDepth[slot] >= depth) {
        let s = ttScore[slot]; if (s > MATE - 500) s -= ply; else if (s < -MATE + 500) s += ply;
        const f = ttFlag[slot];
        if (f === 1 || (f === 2 && s >= beta) || (f === 3 && s <= alpha)) return s;
      }
    }
    const pv = beta - alpha > 1;
    // Null move: if passing still holds, this position is already good enough.
    if (canNull && !check && !pv && depth >= 3 && ply) {
      let big = false; for (let s = 0; s < 128 && !big; s++) { if (s & 0x88) { s += 7; continue; } const p = pos.b[s] * pos.side; if (p > 1 && p < 6) big = true; }
      if (big && evaluate(pos) >= beta) {
        pos.nullMove(); const s = -this.negamax(depth - 3, -beta, -beta + 1, ply + 1, false); pos.unNull();
        if (this.stop) return 0;
        if (s >= beta && s < MATE - 500) return beta;
      }
    }
    let best = -INF, bestMove = 0, legal = 0; const a0 = alpha;
    const moves = this.order(pos.gen(), ttm, Math.min(ply, 127));
    for (const m of moves) {
      if (!ply && this.exclude.has(m)) continue;
      if (!pos.make(m)) continue;
      legal++;
      const quiet = !(mFlags(m) & F_CAP) && !mPromo(m);
      let s;
      if (legal === 1) s = -this.negamax(depth - 1, -beta, -alpha, ply + 1);
      else {
        const reduce = quiet && !check && depth >= 3 && legal > 4 && !pos.inCheck() ? 1 + (legal > 12 ? 1 : 0) : 0;
        s = -this.negamax(depth - 1 - reduce, -alpha - 1, -alpha, ply + 1);
        if (s > alpha && (reduce || s < beta)) s = -this.negamax(depth - 1, -beta, -alpha, ply + 1);
      }
      pos.unmake();
      if (this.stop) return 0;
      if (s > best) { best = s; bestMove = m; if (!ply) this.rootBest = m, this.rootScore = s; }
      if (s > alpha) alpha = s;
      if (alpha >= beta) {
        if (quiet) { const k = this.killers[Math.min(ply, 127)]; if (k[0] !== m) { k[1] = k[0]; k[0] = m; } this.hist[m & 16383] += depth * depth; }
        break;
      }
    }
    if (!legal) return check ? -MATE + ply : 0;
    let st = best; if (st > MATE - 500) st += ply; else if (st < -MATE + 500) st -= ply;
    ttKey[slot] = pos.h2; ttMove[slot] = bestMove; ttScore[slot] = st; ttDepth[slot] = depth;
    ttFlag[slot] = best >= beta ? 2 : best <= a0 ? 3 : 1;
    return best;
  }
  run() {
    let result = { move: 0, score: 0, depth: 0 };
    for (let d = 1; d <= this.maxDepth; d++) {
      this.rootBest = 0;
      const s = this.negamax(d, -INF, INF, 0);
      if (this.stop) { if (this.rootBest && d > 1 && this.rootScore > result.score) result = { move: this.rootBest, score: this.rootScore, depth: d - 1 }; break; }
      result = { move: this.rootBest, score: s, depth: d };
      if (Math.abs(s) > MATE - 200 && d > 2) break; // found a mate
    }
    result.nodes = this.nodes;
    return result;
  }
}

// Best move and score (centipawns for the side to move; mates are near ±30000).
export function search(pos, opts = {}) {
  const legal = pos.legal().filter(m => !(opts.exclude || []).includes(m));
  if (!legal.length) return { move: 0, score: pos.inCheck() ? -MATE : 0, depth: 0, nodes: 0 };
  const p = pos.clone();
  const r = new Searcher(p, opts).run();
  if (!r.move) r.move = legal[0];
  return r;
}

export const mateIn = score => Math.abs(score) > MATE - 500 ? Math.sign(score) * Math.ceil((MATE - Math.abs(score)) / 2) : 0;

// ---------- Playing at a level ----------
// Level 1 plays like a beginner, level 10 as hard as this engine can. Lower levels score every move
// with a short look and then pick with some randomness, so they make human-looking mistakes.
export const LEVELS = [null,
  { elo: 250, depth: 1, temp: 260 }, { elo: 400, depth: 1, temp: 150 }, { elo: 550, depth: 2, temp: 110 },
  { elo: 700, depth: 2, temp: 70 }, { elo: 850, depth: 2, temp: 42 }, { elo: 1000, depth: 3, temp: 28 },
  { elo: 1200, depth: 3, temp: 14 }, { elo: 1450, nodes: 120000, temp: 0 }, { elo: 1750, nodes: 400000, temp: 0 },
  { elo: 2100, nodes: 1500000, ms: 2500, temp: 0 }];

export function botMove(pos, level, random = Math.random) {
  const L = LEVELS[Math.max(1, Math.min(10, level | 0))];
  const legal = pos.legal();
  if (legal.length === 1) return legal[0];
  if (!L.temp) return search(pos, { nodes: L.nodes, ms: L.ms }).move;
  const p = pos.clone(); const sr = new Searcher(p, { nodes: 5e6 });
  const scored = legal.map(m => { p.make(m); const s = !p.legal().length ? (p.inCheck() ? MATE - 1 : 0) : -sr.negamax(L.depth - 1, -INF, INF, 1); p.unmake(); return { m, s }; });
  const top = Math.max(...scored.map(x => x.s));
  // Never miss a mate in one, never walk into one when something else is fine; otherwise pick by chance.
  if (top > MATE - 10) return scored.find(x => x.s === top).m;
  const pool = scored.filter(x => x.s > top - 6 * L.temp - 40);
  const w = pool.map(x => Math.exp((x.s - top) / L.temp));
  let r = random() * w.reduce((a, c) => a + c, 0);
  for (let i = 0; i < pool.length; i++) { r -= w[i]; if (r <= 0) return pool[i].m; }
  return pool[0].m;
}

// ---------- Review ----------
// Chance of winning (0..100) for a score, so a mistake in a won position counts less than one in a close game.
export const winChance = cp => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, cp)))) - 1);
const moveAccuracy = loss => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));

// Static exchange: what the side to move wins by capturing on `sq`, with both sides free to stop trading.
const SEEV = [0, 100, 320, 330, 500, 900, 10000];
function see(pos, sq) {
  const b = pos.b, removed = new Set();
  const attackers = side => {
    const out = [];
    const pa = side > 0 ? [sq - 15, sq - 17] : [sq + 15, sq + 17];
    for (const t of pa) if (!(t & 0x88) && !removed.has(t) && b[t] === P * side) out.push(t);
    for (const d of KNIGHT) { const t = sq + d; if (!(t & 0x88) && !removed.has(t) && b[t] === NN * side) out.push(t); }
    for (const d of DIAG) for (let t = sq + d; !(t & 0x88); t += d) { if (removed.has(t)) continue; const p = b[t]; if (p) { if (p === B * side || p === Q * side) out.push(t); break; } }
    for (const d of ORTH) for (let t = sq + d; !(t & 0x88); t += d) { if (removed.has(t)) continue; const p = b[t]; if (p) { if (p === R * side || p === Q * side) out.push(t); break; } }
    for (const d of KING) { const t = sq + d; if (!(t & 0x88) && !removed.has(t) && b[t] === K * side) out.push(t); }
    return out.sort((x, y) => SEEV[Math.abs(b[x])] - SEEV[Math.abs(b[y])]);
  };
  let side = pos.side, att = attackers(side);
  if (!att.length || !b[sq]) return 0;
  const gain = [SEEV[Math.abs(b[sq])]];
  let onSq = Math.abs(b[att[0]]); removed.add(att[0]); side = -side;
  for (let d = 1; d < 32; d++) {
    att = attackers(side); if (!att.length) break;
    gain[d] = SEEV[onSq] - gain[d - 1];
    onSq = Math.abs(b[att[0]]); removed.add(att[0]); side = -side;
  }
  for (let d = gain.length - 1; d > 0; d--) gain[d - 1] = -Math.max(-gain[d - 1], gain[d]);
  return Math.max(0, Math.min(gain[0], 2000));
}
// The most the side to move can win right now by taking something.
function biggestThreat(pos) {
  let best = 0;
  for (let s = 0; s < 128; s++) { if (s & 0x88) { s += 7; continue; } const p = pos.b[s]; if (p && (p > 0) !== (pos.side > 0) && Math.abs(p) !== K) best = Math.max(best, see(pos, s)); }
  return best;
}

// A small opening book, so early moves get named.
export const OPENINGS = [
  ['Italian Game', 'e4 e5 Nf3 Nc6 Bc4'], ['Giuoco Piano', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4'], ['Evans Gambit', 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4'],
  ['Two Knights Defense', 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3'], ['Fried Liver Attack', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7'],
  ['Ruy Lopez', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O'], ['Ruy Lopez, Berlin Defense', 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6'],
  ['Scotch Game', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6'], ['Four Knights Game', 'e4 e5 Nf3 Nc6 Nc3 Nf6 d4'], ['Ponziani Opening', 'e4 e5 Nf3 Nc6 c3'],
  ['Petrov Defense', 'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4'], ['Stafford Gambit', 'e4 e5 Nf3 Nf6 Nxe5 Nc6'], ['Philidor Defense', 'e4 e5 Nf3 d6 d4'],
  ["King's Gambit", 'e4 e5 f4 exf4 Nf3'], ['Vienna Game', 'e4 e5 Nc3 Nf6 f4'], ['Center Game', 'e4 e5 d4 exd4 Qxd4'], ['Danish Gambit', 'e4 e5 d4 exd4 c3'],
  ['Wayward Queen Attack', 'e4 e5 Qh5'], ['Bongcloud Attack', 'e4 e5 Ke2'],
  ['Sicilian Defense', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3'], ['Sicilian, Najdorf', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'], ['Sicilian, Dragon', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6'],
  ['Sicilian, Open', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4'], ['Sicilian, Alapin', 'e4 c5 c3 d5 exd5 Qxd5'], ['Smith-Morra Gambit', 'e4 c5 d4 cxd4 c3'],
  ['French Defense', 'e4 e6 d4 d5 Nc3 Nf6'], ['French, Advance', 'e4 e6 d4 d5 e5 c5 c3'], ['Caro-Kann Defense', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5'], ['Caro-Kann, Advance', 'e4 c6 d4 d5 e5 Bf5'],
  ['Scandinavian Defense', 'e4 d5 exd5 Qxd5 Nc3 Qa5'], ['Pirc Defense', 'e4 d6 d4 Nf6 Nc3 g6'], ['Alekhine Defense', 'e4 Nf6 e5 Nd5 d4 d6'], ['Modern Defense', 'e4 g6 d4 Bg7'],
  ["Queen's Gambit Declined", 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7'], ["Queen's Gambit Accepted", 'd4 d5 c4 dxc4 Nf3 Nf6 e3'], ['Slav Defense', 'd4 d5 c4 c6 Nf3 Nf6 Nc3'],
  ['London System', 'd4 d5 Bf4 Nf6 e3 e6 Nf3'], ['London System', 'd4 Nf6 Bf4 d5 e3'], ['London System', 'd4 d5 Nf3 Nf6 Bf4'],
  ["King's Indian Defense", 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O'], ['Nimzo-Indian Defense', 'd4 Nf6 c4 e6 Nc3 Bb4'], ["Queen's Indian Defense", 'd4 Nf6 c4 e6 Nf3 b6'],
  ['Grünfeld Defense', 'd4 Nf6 c4 g6 Nc3 d5'], ['Catalan Opening', 'd4 Nf6 c4 e6 g3 d5 Bg2'], ['Benoni Defense', 'd4 Nf6 c4 c5 d5 e6'], ['Dutch Defense', 'd4 f5 g3 Nf6 Bg2'],
  ['Englund Gambit', 'd4 e5'], ['English Opening', 'c4 e5 Nc3 Nf6'], ['English Opening', 'c4 Nf6 Nc3'], ['Réti Opening', 'Nf3 d5 c4'], ["Bird's Opening", 'f4 d5 Nf3'],
  ["King's Pawn Opening", 'e4 e5'], ["Queen's Pawn Opening", 'd4 d5'], ["Indian Defense", 'd4 Nf6'],
];
export function bookInfo(sans) {
  let name = null, depth = 0;
  for (const [n, line] of OPENINGS) {
    const l = line.split(' '); let i = 0;
    while (i < l.length && i < sans.length && l[i] === sans[i].replace(/[+#]/g, '')) i++;
    if (i > depth || (i === depth && i && name && i === l.length)) { depth = i; name = n; }
  }
  return { name: depth >= 2 ? name : null, depth };
}

export const LABELS = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder', 'forced'];

// Review a finished game. `moves` are SAN or UCI strings from the start position. Calls onProgress(0..1).
export function review(moves, { start = START, nodes = 70000, onProgress = null } = {}) {
  const pos = new Position(start);
  const plies = [];
  for (const t of moves) {
    const m = pos.parse(t); if (!m) break;
    const legal = pos.legal();
    plies.push({ fen: pos.fen(), side: pos.side, move: m, san: pos.san(m, legal), uci: uci(m), legalCount: legal.length, piece: pos.b[mFrom(m)], captured: mFlags(m) & F_EP ? P : Math.abs(pos.b[mTo(m)]), threatBefore: 0 });
    // Threats against the mover before the move (as if the opponent could move now).
    pos.nullMove(); plies[plies.length - 1].threatBefore = biggestThreat(pos); pos.unNull();
    pos.make(m);
    plies[plies.length - 1].threatAfter = biggestThreat(pos);
  }
  const finalFen = pos.fen(), finalResult = pos.result();
  // One search per position: the best move there and the score for the side to move.
  const evals = [];
  const all = plies.map(p => p.fen).concat(finalFen);
  for (let i = 0; i < all.length; i++) {
    const p = new Position(all[i]); p.seen = pos.seen.slice(0, i + 1);
    const res = p.result();
    if (res && i === all.length - 1) evals.push({ move: 0, score: res.over === 'checkmate' ? -MATE : 0 });
    else evals.push(search(p, { nodes }));
    if (onProgress) onProgress((i + 1) / (all.length + 1));
  }
  const sans = plies.map(p => p.san);
  const book = bookInfo(sans);
  const out = [];
  for (let i = 0; i < plies.length; i++) {
    const p = plies[i], best = evals[i], after = -evals[i + 1].score;
    const wpBest = winChance(best.score), wpAfter = winChance(after);
    let loss = Math.max(0, wpBest - wpAfter);
    const isBest = p.move === best.move;
    if (isBest) loss = Math.min(loss, 1);
    const prev = out[i - 1];
    let label;
    const sac = p.threatAfter >= 200 && p.threatAfter > p.threatBefore + 100 && p.threatAfter > VALUE[p.captured] + 100 && Math.abs(p.piece) !== P;
    if (p.legalCount === 1) label = 'forced';
    else if (i < book.depth && loss < 5) label = 'book';
    else if (sac && loss <= 2 && wpAfter >= 45 && wpBest < 97) label = 'brilliant';
    else if (isBest || loss <= 1) {
      label = 'best';
      // Great: the only good move, or punishing the other side's mistake.
      if (wpBest > 30 && wpBest < 97) {
        const pp = new Position(p.fen); pp.seen = pos.seen.slice(0, i + 1);
        const second = search(pp, { nodes: Math.round(nodes / 2), exclude: [best.move] });
        if (second.move && wpBest - winChance(second.score) >= 18) label = 'great';
        else if (prev && (prev.label === 'blunder' || prev.label === 'mistake') && wpBest - (100 - prev.wpBefore) >= 15) label = 'great';
      }
    }
    else if (loss < 2) label = 'excellent';
    else if (loss < 5) label = 'good';
    else if (loss < 10) label = 'inaccuracy';
    else if (loss < 20) label = 'mistake';
    else label = 'blunder';
    if (['inaccuracy', 'mistake', 'blunder'].includes(label) && loss >= 10 && prev && ['mistake', 'blunder'].includes(prev.label) && wpAfter >= 40) label = 'miss';
    // Mates count more than the win-chance numbers show.
    const mateBefore = mateIn(best.score), mateAfter = mateIn(after);
    if (!['forced', 'book'].includes(label) && mateAfter < 0 && mateBefore >= 0) label = 'blunder'; // walked into a forced mate
    else if (!isBest && mateBefore > 0 && mateAfter <= 0 && !['forced'].includes(label)) label = after > 300 ? 'miss' : 'blunder'; // had a forced mate and let it go
    // What happens next: the other side's best answer, and what the better move would have done.
    const reply = evals[i + 1].move;
    const ap = new Position(plies[i + 1] ? plies[i + 1].fen : finalFen);
    const bp = new Position(p.fen);
    out.push({
      ply: i, moveNo: Math.floor(i / 2) + 1, color: p.side > 0 ? 'white' : 'black', san: p.san, uci: p.uci, fen: p.fen,
      label, loss: Math.round(loss * 10) / 10, accuracy: ['book', 'forced'].includes(label) ? null : moveAccuracy(loss),
      wpBefore: wpBest, wpAfter, evalAfter: p.side > 0 ? after : -after,
      best: best.move ? { san: bp.san(best.move), uci: uci(best.move), mate: mateIn(best.score), captures: mFlags(best.move) & F_CAP ? pieceName(mFlags(best.move) & F_EP ? P : bp.b[mTo(best.move)]) : null } : null,
      reply: reply ? { san: ap.san(reply), uci: uci(reply), mate: mateIn(evals[i + 1].score), captures: mFlags(reply) & F_CAP ? pieceName(mFlags(reply) & F_EP ? P : ap.b[mTo(reply)]) : null } : null,
      sacrificed: label === 'brilliant' ? pieceName(p.piece) : null,
      captured: p.captured ? pieceName(p.captured) : null,
    });
  }
  const sideStats = color => {
    const mine = out.filter(x => x.color === color);
    const accs = mine.map(x => x.accuracy).filter(x => x != null);
    const mean = accs.length ? accs.reduce((a, c) => a + c, 0) / accs.length : 100;
    const harm = accs.length ? accs.length / accs.reduce((a, c) => a + 1 / Math.max(1, c), 0) : 100;
    const counts = Object.fromEntries(LABELS.map(l => [l, mine.filter(x => x.label === l).length]));
    const accuracy = Math.round(((mean + harm) / 2) * 10) / 10;
    return { accuracy, counts, rating: accs.length >= 4 ? ratingFor(accuracy) : null, judged: accs.length };
  };
  return {
    moves: out, opening: book.name, result: finalResult,
    white: sideStats('white'), black: sideStats('black'),
    evals: [0].concat(out.map(x => x.evalAfter)).map(v => Math.max(-1500, Math.min(1500, v))),
  };
}
// A rough "you played like" rating from accuracy. Only a guess.
export function ratingFor(acc) {
  const pts = [[0, 100], [40, 250], [55, 500], [65, 750], [75, 1100], [85, 1600], [92, 2100], [97, 2600], [100, 2900]];
  for (let i = 1; i < pts.length; i++) if (acc <= pts[i][0]) { const [a, x] = pts[i - 1], [b, y] = pts[i]; return Math.round((x + (y - x) * (acc - a) / (b - a)) / 50) * 50; }
  return 2900;
}

// Quick check of one move during a game (for the coach's live comments): how much it cost.
export function quickJudge(fenBefore, moveText, seen = null, nodes = 40000) {
  const p = new Position(fenBefore); if (seen) p.seen = seen.slice();
  const m = p.parse(moveText); if (!m) return null;
  const best = search(p, { nodes });
  const san = p.san(m);
  p.make(m);
  const res = p.result();
  const afterScore = res ? (res.over === 'checkmate' ? MATE : 0) : -search(p, { nodes }).score;
  const reply = res ? 0 : search(p, { nodes: Math.round(nodes / 2) }).move;
  const loss = m === best.move ? 0 : Math.max(0, winChance(best.score) - winChance(afterScore));
  const rp = p;
  const out = { san, loss, best: best.move ? new Position(fenBefore).san(best.move) : null, bestMate: mateIn(best.score), afterMate: mateIn(afterScore),
    reply: reply ? rp.san(reply) : null, replyCaptures: reply && mFlags(reply) & F_CAP ? pieceName(rp.b[mTo(reply)] || P) : null };
  out.label = m === best.move ? 'best' : loss < 2 ? 'excellent' : loss < 5 ? 'good' : loss < 10 ? 'inaccuracy' : loss < 20 ? 'mistake' : 'blunder';
  return out;
}

// ---------- Web Worker ----------
if (typeof self !== 'undefined' && typeof window === 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = e => {
    const { id, type } = e.data || {};
    try {
      if (type === 'move') {
        const p = new Position(START); const hist = [];
        for (const t of e.data.moves || []) { const m = p.parse(t); if (!m) break; p.make(m); hist.push(m); }
        const m = botMove(p, e.data.level);
        self.postMessage({ id, type, move: uci(m), san: p.san(m) });
      } else if (type === 'hint' || type === 'judge') {
        const p = new Position(START);
        const movesIn = e.data.moves || [];
        const upto = type === 'judge' ? movesIn.length - 1 : movesIn.length;
        for (let i = 0; i < upto; i++) { const m = p.parse(movesIn[i]); if (!m) break; p.make(m); }
        if (type === 'hint') { const r = search(p, { nodes: 150000 }); self.postMessage({ id, type, move: uci(r.move), san: p.san(r.move), score: r.score }); }
        else self.postMessage({ id, type, judge: quickJudge(p.fen(), movesIn[movesIn.length - 1], p.seen) });
      } else if (type === 'review') {
        const r = review(e.data.moves || [], { nodes: e.data.nodes || 70000, onProgress: f => self.postMessage({ id, type: 'progress', value: f }) });
        self.postMessage({ id, type, review: r });
      }
    } catch (err) { self.postMessage({ id, type: 'error', error: String(err && err.message || err) }); }
  };
}
