import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Position, search, botMove, review, mateIn, LEVELS, bookInfo, ratingFor } from '../../chess-engine.js';
import { coachLine, coachSummary } from '../../chess-app.js';

function perft(p, d) { if (!d) return 1; let n = 0; for (const m of p.gen()) { if (!p.make(m)) continue; n += perft(p, d - 1); p.unmake(); } return n; }

test('chess rules: standard move counts, including castling, en passant and promotion', () => {
  assert.equal(perft(new Position(), 3), 8902);
  assert.equal(perft(new Position('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'), 2), 2039);
  assert.equal(perft(new Position('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1'), 3), 2812);
  assert.equal(perft(new Position('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8'), 2), 1486);
  const p = new Position();
  for (const s of ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'O-O']) { const m = p.parse(s); assert.ok(m, s); p.make(m); }
  assert.equal(p.fen(), 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQ1RK1 b kq - 5 4');
});

test('chess engine finds mates and free pieces, and every level plays a legal move', () => {
  const r = search(new Position('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4'), { nodes: 50000 });
  assert.equal(mateIn(r.score), 1);
  const q = new Position('rnb1kbnr/pppp1ppp/8/4p1q1/4P3/3P4/PPP2PPP/RNBQKBNR w KQkq - 1 3');
  assert.equal(q.san(search(q, { nodes: 50000 }).move), 'Bxg5');
  const p = new Position();
  for (let lv = 1; lv <= 9; lv++) { const m = botMove(p, lv, () => 0.5); assert.ok(p.legal().includes(m), `level ${lv}`); }
  assert.equal(LEVELS.length, 11);
  const mated = new Position('7k/8/8/8/8/8/8/K5Q1 b - - 0 1'); // black to move, not mated
  assert.equal(mated.result(), null);
  assert.deepEqual(new Position('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1').result(), { over: 'checkmate', winner: 1 });
  assert.deepEqual(new Position('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').result(), { over: 'stalemate', winner: 0 });
});

test('game review: labels, accuracy, opening name and coach lines', () => {
  const r = review('e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2 Nf3#'.split(' '), { nodes: 30000 });
  assert.equal(r.moves.length, 14);
  assert.equal(r.moves[0].label, 'book');
  assert.equal(r.moves[12].san, 'Be2'); assert.equal(r.moves[12].label, 'blunder', 'walking into mate is a blunder');
  assert.equal(r.moves[12].reply.san, 'Nf3#');
  assert.deepEqual(r.result, { over: 'checkmate', winner: -1 });
  assert.ok(r.white.accuracy >= 0 && r.white.accuracy <= 100 && r.black.accuracy > r.white.accuracy);
  assert.equal(r.evals.length, 15);
  assert.equal(bookInfo(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']).name, 'Italian Game');
  assert.ok(ratingFor(90) > ratingFor(60));
  const line = coachLine(r.moves[12], true, r.opening, 0);
  assert.match(line, /Nf3#|checkmate/);
  const sum = coachSummary(r, 'white');
  assert.match(sum, /accuracy/); assert.match(sum, /king/i);
});

test('your mistakes become puzzles, and the next puzzle is one you have not solved', async () => {
  const { puzzlesFrom, nextPuzzle } = await import('../../chess-app.js');
  const r = review('e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2 Nf3#'.split(' '), { nodes: 30000 });
  const ps = puzzlesFrom(r, 'white');
  const be2 = ps.find(p => p.played === 'Be2');
  assert.ok(be2, 'the blunder Be2 is a puzzle');
  assert.equal(be2.label, 'blunder'); assert.notEqual(be2.best, r.moves[12].uci); assert.equal(be2.fen, r.moves[12].fen);
  assert.ok(ps.every(p => p.best && p.fen), 'each has a position and an answer');
  assert.ok(!puzzlesFrom(r, 'black').some(p => p.played === 'Be2'), "the other side's moves aren't yours");
  assert.equal(nextPuzzle([{ solved: 2, at: 1 }, { solved: 0, at: 5 }, { solved: 0, at: 3 }]), 2);
  assert.equal(nextPuzzle([]), -1);
});
