// Jarvis Chess: play the computer at levels 1 to 10, then a full game review with Coach Rex.
// The engine (chess-engine.js) is Jarvis's own. It runs in a background worker only while this app is open.
// Piece pictures: the "cburnett" set by Colin M.L. Burnett, GPLv2+ (see README, Chess).
import { Position, START, LEVELS, sqName, sqFrom, mFrom, mTo, mPromo, winChance, MATE, pieceName } from './chess-engine.js';

const PIECES = {"wK": "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 style=%22color-scheme:light only%22 viewBox=%220 0 45 45%22%3E%3Cg fill=%22none%22 fill-rule=%22evenodd%22 stroke=%22%23000%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22 stroke-width=%221.5%22%3E%3Cpath stroke-linejoin=%22miter%22 d=%22M22.5 11.63V6M20 8h5%22/%3E%3Cpath fill=%22%23fff%22 stroke-linecap=%22butt%22 stroke-linejoin=%22miter%22 d=%22M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5%22/%3E%3Cpath fill=%22%23fff%22 d=%22M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10z%22/%3E%3Cpath d=%22M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0%22/%3E%3C/g%3E%3C/svg%3E", "wQ": "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 style=%22color-scheme:light only%22 width=%2245%22 height=%2245%22 viewBox=%220 0 45 45%22%3E%3Cg fill=%22%23fff%22 fill-rule=%22evenodd%22 stroke=%22%23000%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22 stroke-width=%221.5%22%3E%3Cpath d=%22M8 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0m16.5-4.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0M41 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M16 8.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0M33 9a2 2 0 1 1-4 0 2 2 0 1 1 4 0%22/%3E%3Cpath stroke-linecap=%22butt%22 d=%22M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-14V25L7 14z%22/%3E%3Cpath stroke-linecap=%22butt%22 d=%22M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z%22/%3E%3Cpath fill=%22none%22 d=%22M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0%22/%3E%3C/g%3E%3C/svg%3E", "wR": "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 style=%22color-scheme:light only%22 width=%2245%22 height=%2245%22 viewBox=%220 0 45 45%22%3E%3Cg fill=%22%23fff%22 fill-rule=%22evenodd%22 stroke=%22%23000%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22 stroke-width=%221.5%22%3E%3Cpath stroke-linecap=%22butt%22 d=%22M9 39h27v-3H9zm3-3v-4h21v4zm-1-22V9h4v2h5V9h5v2h5V9h4v5%22/%3E%3Cpath d=%22m34 14-3 3H14l-3-3%22/%3E%3Cpath stroke-linecap=%22butt%22 stroke-linejoin=%22miter%22 d=%22M31 17v12.5H14V17%22/%3E%3Cpath d=%22m31 29.5 1.5 2.5h-20l1.5-2.5%22/%3E%3Cpath fill=%22none%22 stroke-linejoin=%22miter%22 d=%22M11 14h23%22/%3E%3C/g%3E%3C/svg%3E", "wB": "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 style=%22color-scheme:light only%22 width=%2245%22 height=%2245%22 viewBox=%220 0 45 45%22%3E%3Cg fill=%22none%22 fill-rule=%22evenodd%22 stroke=%22%23000%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22 stroke-width=%221.5%22%3E%3Cg fill=%22%23fff%22 stroke-linecap=%22butt%22%3E%3Cpath d=%22M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.35.49-2.32.47-3-.5 1.35-1.94 3-2 3-2z%22/%3E%3Cpath d=%22M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z%22/%3E%3Cpath d=%22M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z%22/%3E%3C/g%3E%3Cpath stroke-linejoin=%22miter%22 d=%22M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5%22/%3E%3C/g%3E%3C/svg%3E", "wN": "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 style=%22color-scheme:light only%22 width=%2245%22 height=%2245%22 viewBox=%220 0 45 45%22%3E%3Cg fill=%22none%22 fill-rule=%22evenodd%22 stroke=%22%23000%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22 stroke-width=%221.5%22%3E%3Cpath fill=%22%23fff%22 d=%22M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21%22/%3E%3Cpath fill=%22%23fff%22 d=%22M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3%22/%3E%3Cpath fill=%22%23000%22 d=%22M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0m5.433-9.75a.5 1.5 30 1 1-.866-.5.5 1.5 30 1 1 .866.5%22/%3E%3C/g%3E%3C/svg%3E", "wP": "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 style=%22color-scheme:light only%22 width=%2245%22 height=%2245%22 viewBox=%220 0 45 45%22%3E%3Cpath fill=%22%23fff%22 stroke=%22%23000%22 stroke-linecap=%22round%22 stroke-width=%221.5%22 d=%22M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z%22/%3E%3C/svg%3E", "bK": "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 style=%22color-scheme:light only%22 viewBox=%220 0 45 45%22%3E%3Cg fill=%22none%22 fill-rule=%22evenodd%22 stroke=%22%23000%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22 stroke-width=%221.5%22%3E%3Cpath stroke-linejoin=%22miter%22 d=%22M22.5 11.6V6%22/%3E%3Cpath fill=%22%23000%22 stroke-linecap=%22butt%22 stroke-linejoin=%22miter%22 d=%22M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5%22/%3E%3Cpath fill=%22%23000%22 d=%22M11.5 37a22.3 22.3 0 0 0 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10z%22/%3E%3Cpath stroke-linejoin=%22miter%22 d=%22M20 8h5%22/%3E%3Cpath stroke=%22%23ececec%22 d=%22M32 29.5s8.5-4 6-9.7C34.1 14 25 18 22.5 24.6v2.1-2.1C20 18 9.9 14 7 19.9c-2.5 5.6 4.8 9 4.8 9%22/%3E%3Cpath stroke=%22%23ececec%22 d=%22M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0%22/%3E%3C/g%3E%3C/svg%3E", "bQ": "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 style=%22color-scheme:light only%22 width=%2245%22 height=%2245%22 viewBox=%220 0 45 45%22%3E%3Cg fill-rule=%22evenodd%22 stroke=%22%23000%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22 stroke-width=%221.5%22%3E%3Cg stroke=%22none%22%3E%3Ccircle cx=%226%22 cy=%2212%22 r=%222.75%22/%3E%3Ccircle cx=%2214%22 cy=%229%22 r=%222.75%22/%3E%3Ccircle cx=%2222.5%22 cy=%228%22 r=%222.75%22/%3E%3Ccircle cx=%2231%22 cy=%229%22 r=%222.75%22/%3E%3Ccircle cx=%2239%22 cy=%2212%22 r=%222.75%22/%3E%3C/g%3E%3Cpath stroke-linecap=%22butt%22 d=%22M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5z%22/%3E%3Cpath stroke-linecap=%22butt%22 d=%22M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z%22/%3E%3Cpath fill=%22none%22 stroke-linecap=%22butt%22 d=%22M11 38.5a35 35 1 0 0 23 0%22/%3E%3Cpath fill=%22none%22 stroke=%22%23ececec%22 d=%22M11 29a35 35 1 0 1 23 0m-21.5 2.5h20m-21 3a35 35 1 0 0 22 0m-23 3a35 35 1 0 0 24 0%22/%3E%3C/g%3E%3C/svg%3E", "bR": "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 style=%22color-scheme:light only%22 width=%2245%22 height=%2245%22 viewBox=%220 0 45 45%22%3E%3Cg fill-rule=%22evenodd%22 stroke=%22%23000%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22 stroke-width=%221.5%22%3E%3Cpath stroke-linecap=%22butt%22 d=%22M9 39h27v-3H9zm3.5-7 1.5-2.5h17l1.5 2.5zm-.5 4v-4h21v4z%22/%3E%3Cpath stroke-linecap=%22butt%22 stroke-linejoin=%22miter%22 d=%22M14 29.5v-13h17v13z%22/%3E%3Cpath stroke-linecap=%22butt%22 d=%22M14 16.5 11 14h23l-3 2.5zM11 14V9h4v2h5V9h5v2h5V9h4v5z%22/%3E%3Cpath fill=%22none%22 stroke=%22%23ececec%22 stroke-linejoin=%22miter%22 stroke-width=%221%22 d=%22M12 35.5h21m-20-4h19m-18-2h17m-17-13h17M11 14h23%22/%3E%3C/g%3E%3C/svg%3E", "bB": "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 style=%22color-scheme:light only%22 width=%2245%22 height=%2245%22 viewBox=%220 0 45 45%22%3E%3Cg fill=%22none%22 fill-rule=%22evenodd%22 stroke=%22%23000%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22 stroke-width=%221.5%22%3E%3Cg fill=%22%23000%22 stroke-linecap=%22butt%22%3E%3Cpath d=%22M9 36c3.4-1 10.1.4 13.5-2 3.4 2.4 10.1 1 13.5 2 0 0 1.6.5 3 2-.7 1-1.6 1-3 .5-3.4-1-10.1.5-13.5-1-3.4 1.5-10.1 0-13.5 1-1.4.5-2.3.5-3-.5 1.4-2 3-2 3-2z%22/%3E%3Cpath d=%22M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z%22/%3E%3Cpath d=%22M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z%22/%3E%3C/g%3E%3Cpath stroke=%22%23ececec%22 stroke-linejoin=%22miter%22 d=%22M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5%22/%3E%3C/g%3E%3C/svg%3E", "bN": "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 style=%22color-scheme:light only%22 width=%2245%22 height=%2245%22 viewBox=%220 0 45 45%22%3E%3Cg fill=%22none%22 fill-rule=%22evenodd%22 stroke=%22%23000%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22 stroke-width=%221.5%22%3E%3Cpath fill=%22%23000%22 d=%22M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21%22/%3E%3Cpath fill=%22%23000%22 d=%22M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.04-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-1-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-2 2.5-3c1 0 1 3 1 3%22/%3E%3Cpath fill=%22%23ececec%22 stroke=%22%23ececec%22 d=%22M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0m5.43-9.75a.5 1.5 30 1 1-.86-.5.5 1.5 30 1 1 .86.5%22/%3E%3Cpath fill=%22%23ececec%22 stroke=%22none%22 d=%22m24.55 10.4-.45 1.45.5.15c3.15 1 5.65 2.49 7.9 6.75S35.75 29.06 35.25 39l-.05.5h2.25l.05-.5c.5-10.06-.88-16.85-3.25-21.34s-5.79-6.64-9.19-7.16z%22/%3E%3C/g%3E%3C/svg%3E", "bP": "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 style=%22color-scheme:light only%22 width=%2245%22 height=%2245%22 viewBox=%220 0 45 45%22%3E%3Cpath stroke=%22%23000%22 stroke-linecap=%22round%22 stroke-width=%221.5%22 d=%22M22.5 9a4 4 0 0 0-3.22 6.38 6.48 6.48 0 0 0-.87 10.65c-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47a6.46 6.46 0 0 0-.87-10.65A4.01 4.01 0 0 0 22.5 9z%22/%3E%3C/svg%3E"};
const LEVEL_NAMES = ['', 'Pebble', 'Rookie', 'Sprout', 'Scout', 'Knightly', 'Tactician', 'Strategist', 'Shark', 'Grandmaster-ish', 'Jarvis Max'];
const ICON = {
  brilliant: { sym: '!!', color: '#1fc8c8', name: 'Brilliant' }, great: { sym: '!', color: '#5b8def', name: 'Great' },
  best: { sym: '★', color: '#86c43f', name: 'Best' }, excellent: { sym: '✓', color: '#86c43f', name: 'Excellent' },
  good: { sym: '✓', color: '#9bb08a', name: 'Good' }, book: { sym: 'B', color: '#b08a63', name: 'Book' },
  inaccuracy: { sym: '?!', color: '#f2c14e', name: 'Inaccuracy' }, mistake: { sym: '?', color: '#ef8b3a', name: 'Mistake' },
  miss: { sym: '✕', color: '#ee6a6a', name: 'Miss' }, blunder: { sym: '??', color: '#e5383b', name: 'Blunder' },
  forced: { sym: '→', color: '#8e9aab', name: 'Forced' },
};
const SHOWN = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];

// ---------- Coach Rex: a loud, funny streamer-style coach of our own ----------
const pick = (arr, seed = Math.random()) => arr[Math.floor(seed * arr.length) % arr.length];
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
const LINES = {
  hello: ["Coach Rex in the building! Level {lvl}, {name}. Let's cook.", "Alright alright, Level {lvl}. {name} thinks it can take you. Prove it wrong.", "Welcome back! It's you versus {name}. Center pawns, develop your pieces, and please, PLEASE, don't hang your queen."],
  brilliant: ["WAIT. WAIT. You just sacrificed your {piece} and it WORKS?! Brilliant! I'm standing up right now.", "No way. NO WAY. {san} gives up the {piece} on purpose and it's the best move on the board. Brilliant!", "Somebody clip that. {san} is a brilliant sacrifice!"],
  great: ["Great move! {san} was basically the only move that works, and you found it.", "Ooh, {san}! Only good move on the board. Big brain.", "{san}! That's how you punish a mistake. Great move."],
  best: ["{san}. That's exactly what the engine wanted. Clean.", "Best move. No notes.", "{san}. Textbook. I couldn't have done it better. Okay, maybe I could. But I didn't.", "Top engine move. Who taught you this? Oh right, me."],
  excellent: ["Excellent. Almost exactly the top choice.", "{san}. Strong move, no complaints from me.", "Very nice. That keeps everything under control."],
  good: ["Solid. {best} was a tiny bit better, but this works.", "Good move. Not the top pick, still fine.", "That's okay! {best} was slightly cleaner."],
  book: ["{opening}! A classic. We love theory.", "Still in the book. {opening}, respect.", "Opening theory! This is the {opening}."],
  inaccuracy: ["Hmm. A little loose. {best} was better.", "That's an inaccuracy. Not a disaster, but {best} was cleaner.", "Eh, slightly sloppy. {bestWhy}"],
  mistake: ["Oof. That's a mistake. {why} {best} was the move.", "Mistake! {why} Next time look at {best}.", "Ooh, that one hurts a little. {why}"],
  miss: ["They LITERALLY gave you something and you walked right past it! {bestWhy}", "Missed it! {bestWhy} Always check what they left hanging.", "Big miss. {bestWhy} Checks, captures, threats, every single move!"],
  blunder: ["OH NO. NO NO NO. {why} That's a blunder. {best} was the move.", "Why would you do that?! {why} Blunder.", "Blunder alert! {why} It happens to everybody. Even me. Rarely.", "I had to look away. {why} {bestWhy}"],
  forced: ["Only legal move. Nothing to think about here."],
  botBlunder: ["The bot just blundered! {replyWhy}", "Wait, the computer messed up! {replyWhy}", "Did the bot just do that? {replyWhy}"],
  botMove: ["The bot played {san}.", "{san} from the bot. Fine move.", "The bot answers with {san}."],
  freePiece: ["FREE {piece}! Thank you very much!", "Yoink! That {piece} was just sitting there.", "Free real estate. Free {piece}."],
  win: ["CHECKMATE! You did it! Let's go! Now let's look at the review.", "GG! That's a win! Hit Game Review and let's see how clean it was.", "Victory! The bot never stood a chance. Probably. Let's check the review."],
  lose: ["Ah, tough one. That's okay, every loss is a lesson. Let's review it.", "The bot got you this time. Hit Game Review, we'll find what went wrong.", "Pain. But we learn from this. Game Review, now."],
  draw: ["A draw! Not bad. Let's see where you could've won it.", "Draw. Hands shaken, honor kept. Review time."],
  hint: ["Psst. Look at {san}.", "Coach's hint: {san}. You didn't hear it from me.", "Try {san}. Trust me on this one."],
  check: ["Check! Get that king to safety."],
};
const sideWord = mine => mine ? 'you' : 'the bot';
function whyText(x, mine) {
  const them = mine ? 'them' : 'you', their = mine ? 'your' : 'its';
  const r = x.reply;
  if (!r) return '';
  if (r.mate > 0) return `Now ${mine ? 'they have' : 'you have'} checkmate${r.mate > 1 ? ` in ${r.mate}` : ''}, starting with ${r.san}.`;
  if (r.captures && r.captures !== 'pawn') return `It lets ${them} take ${their} ${r.captures} with ${r.san}.`;
  if (r.captures === 'pawn') return `It drops a pawn to ${r.san}.`;
  return `${r.san} gives ${them} a strong position.`;
}
function bestWhyText(x) {
  const b = x.best; if (!b) return '';
  if (b.mate > 0) return `${b.san} was checkmate${b.mate > 1 ? ` in ${b.mate}` : ''}!`;
  if (b.captures) return `${b.san} wins ${b.captures === 'pawn' ? 'a pawn' : `a free ${b.captures}`}.`;
  return `${b.san} was the move.`;
}
export function coachLine(x, mine, opening, seed = Math.random()) {
  const v = { san: x.san, best: x.best ? x.best.san : '', piece: x.sacrificed || 'piece', opening: opening || 'this opening', why: whyText(x, mine), bestWhy: bestWhyText(x) };
  if (!mine) {
    if (['blunder', 'mistake', 'miss'].includes(x.label) && x.best) return fill(pick(LINES.botBlunder, seed), { replyWhy: x.reply ? `${x.reply.san} punishes it${x.reply.captures && x.reply.captures !== 'pawn' ? ` and wins its ${x.reply.captures}` : ''}${x.reply.mate > 0 ? ' with checkmate' : ''}.` : '' });
    if (x.label === 'book') return fill(pick(LINES.book, seed), v);
    return fill(pick(LINES.botMove, seed), v);
  }
  return fill(pick(LINES[x.label] || LINES.good, seed), v).replace(/\s+/g, ' ').trim();
}
export function coachSummary(r, myColor) {
  const me = r[myColor], moves = r.moves.filter(x => x.color === myColor), out = [];
  if (me.judged < 4) return `That game was over too fast to judge${r.opening ? `, but hey, you played the ${r.opening}` : ''}. Play a full game and I'll break down every move!`;
  if (r.opening) out.push(`You played the ${r.opening}.`);
  out.push(`${me.accuracy}% accuracy. That's like a ${me.rating} rated game!`);
  if (me.counts.brilliant) out.push(me.counts.brilliant > 1 ? `And ${me.counts.brilliant} BRILLIANT moves?! Are you okay?` : 'And you found a BRILLIANT move. I am so proud.');
  else if (me.counts.great) out.push(`You found ${me.counts.great} great move${me.counts.great > 1 ? 's' : ''}, too.`);
  const hung = moves.filter(x => ['blunder', 'mistake'].includes(x.label) && x.reply && x.reply.captures && x.reply.captures !== 'pawn').length;
  const mated = moves.filter(x => x.reply && x.reply.mate > 0 && x.label === 'blunder').length;
  const missed = moves.filter(x => x.label === 'miss').length;
  if (mated) out.push("Biggest lesson: watch your king. Before you move, ask what checks they have.");
  else if (hung >= 2) out.push(`Biggest lesson: you left pieces hanging ${hung} times. Before every move, look at what they can take.`);
  else if (missed) out.push('Biggest lesson: they gave you free stuff and you missed it. Every move, check for checks, captures and threats first.');
  else if (me.counts.blunder) out.push('One blunder decided a lot. Slow down on the big moments and double check.');
  else out.push('Super clean game. Honestly? Bump the level up.');
  return out.join(' ');
}

// ---------- Sounds: short wooden taps made on the fly ----------
let actx = null;
function tap(kind) {
  if (settings().sound === false) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime, g = actx.createGain(); g.connect(actx.destination);
    if (kind === 'end' || kind === 'check') {
      const notes = kind === 'end' ? [523, 659, 784] : [880, 1175];
      notes.forEach((f, i) => { const o = actx.createOscillator(), gg = actx.createGain(); o.type = 'sine'; o.frequency.value = f; o.connect(gg); gg.connect(actx.destination); const s = t + i * 0.09; gg.gain.setValueAtTime(0.0001, s); gg.gain.exponentialRampToValueAtTime(0.12, s + 0.01); gg.gain.exponentialRampToValueAtTime(0.0001, s + 0.35); o.start(s); o.stop(s + 0.4); });
      return;
    }
    const len = 0.06, buf = actx.createBuffer(1, Math.round(actx.sampleRate * len), actx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 4);
    const src = actx.createBufferSource(); src.buffer = buf;
    const f = actx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = kind === 'capture' ? 900 : 1500; f.Q.value = 1.2;
    src.connect(f); f.connect(g); g.gain.value = kind === 'capture' ? 0.9 : 0.55; src.start(t);
  } catch {}
}

// ---------- The app ----------
const $ = id => document.getElementById(id);
const h = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; };
const store = { get() { try { return JSON.parse(localStorage.getItem('jarvis_chess') || '{}'); } catch { return {}; } }, set(v) { try { localStorage.setItem('jarvis_chess', JSON.stringify(v)); } catch {} } };

let root, boardEl, piecesEl, squaresEl, arrowsEl, badgeEl;
let S = null; // the game
let worker = null, reqId = 0; const pending = new Map();
function engineAsk(msg, onProgress) {
  return new Promise((resolve, reject) => {
    if (!worker) {
      worker = new Worker(new URL('./chess-engine.js', import.meta.url), { type: 'module' });
      worker.onmessage = e => { const d = e.data, p = pending.get(d.id); if (!p) return; if (d.type === 'progress') { if (p.onProgress) p.onProgress(d.value); return; } pending.delete(d.id); if (d.type === 'error') p.reject(new Error(d.error)); else p.resolve(d); };
      worker.onerror = () => { pending.forEach(p => p.reject(new Error('engine failed'))); pending.clear(); worker = null; };
    }
    const id = ++reqId; pending.set(id, { resolve, reject, onProgress }); worker.postMessage({ ...msg, id });
  });
}
function stopEngine() { if (worker) { worker.terminate(); worker = null; } pending.forEach(p => p.reject(new Error('stopped'))); pending.clear(); }

const settings = () => ({ level: 5, color: 'white', coach: true, voice: true, theme: 'hud', tc: 'none', sound: true, ...(store.get().settings || {}) });
const THEMES = [['hud', 'Jarvis'], ['classic', 'Green'], ['wood', 'Wood'], ['ice', 'Ice'], ['neon', 'Neon']];
const TCS = [['none', 'No clock'], ['600+0', '10 min'], ['300+0', '5 min'], ['180+2', '3 | 2']];
function saveGame() { const st = store.get(); st.settings = S ? S.settings : settings(); st.game = S && !S.over ? { moves: S.moves, my: S.my, level: S.level, hints: S.hints } : null; st.last = S && S.over ? { moves: S.moves, my: S.my, level: S.level, result: S.result } : st.last; store.set(st); }

function speak(text) {
  if (!S || !S.settings.voice || !('speechSynthesis' in window)) return;
  try {
    const u = new SpeechSynthesisUtterance(text.replace(/\b([KQRBN])?([a-h])x?([a-h][1-8])\b/g, (m) => m).replace(/O-O-O/g, 'castles long').replace(/O-O/g, 'castles'));
    const vs = speechSynthesis.getVoices();
    const v = vs.find(v => /en[-_]US/i.test(v.lang) && /guy|david|mark|google us english/i.test(v.name)) || vs.find(v => /en/i.test(v.lang));
    if (v) u.voice = v;
    // Rex talks faster and brighter than Jarvis, and faster still while going over a finished game
    const reviewing = root && ['reviewing', 'summary', 'step'].includes(root.dataset.mode);
    u.rate = reviewing ? 1.5 : 1.12; u.pitch = 1.15;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch {}
}
function coachSay(text, { voice = true, actions = null, label = null } = {}) {
  const b = $('cxCoachText'); if (!b) return;
  b.textContent = text;
  const bubble = $('cxCoach'); bubble.classList.remove('pop'); void bubble.offsetWidth; bubble.classList.add('pop');
  const tag = $('cxCoachTag'); tag.innerHTML = '';
  if (label && ICON[label]) { const ic = icon(label); tag.append(ic, h('span', null, ICON[label].name)); tag.style.color = ICON[label].color; }
  const act = $('cxCoachActs'); act.innerHTML = ''; if (actions) actions.forEach(a => { const x = h('button', 'cxMini', a.text); x.type = 'button'; x.onclick = a.run; act.append(x); });
  if (voice) speak(text);
}
function icon(label, cls = 'cxIcon') { const i = ICON[label] || ICON.good; const x = h('span', cls, i.sym); x.style.background = i.color; x.title = i.name; return x; }

// ---------- Board drawing ----------
function orient() { return S ? (S.flip ? -S.my : S.my) : 1; } // 1: white at the bottom
function xy(sq) { const f = sq & 7, r = sq >> 4; return orient() > 0 ? [f, 7 - r] : [7 - f, r]; }
function sqAt(clientX, clientY) {
  const rc = boardEl.getBoundingClientRect(); const x = Math.floor((clientX - rc.left) / rc.width * 8), y = Math.floor((clientY - rc.top) / rc.height * 8);
  if (x < 0 || x > 7 || y < 0 || y > 7) return -1;
  return orient() > 0 ? (7 - y) * 16 + x : y * 16 + (7 - x);
}
function buildBoard() {
  squaresEl.innerHTML = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const s = h('div', 'cxSq ' + ((x + y) % 2 ? 'dk' : 'lt'));
    const f = orient() > 0 ? x : 7 - x, r = orient() > 0 ? 7 - y : y; s.dataset.sq = r * 16 + f;
    if (x === 0) s.append(h('span', 'cxRank', String(r + 1)));
    if (y === 7) s.append(h('span', 'cxFile', 'abcdefgh'[f]));
    squaresEl.append(s);
  }
}
let pieceEls = []; // {el, p, sq}
function drawPieces(pos, animate = true) {
  const want = [];
  for (let s = 0; s < 128; s++) { if (s & 0x88) { s += 7; continue; } if (pos.b[s]) want.push({ p: pos.b[s], sq: s }); }
  const old = pieceEls.slice(), next = [];
  // Keep pieces that didn't move, then slide the nearest same piece to each new square.
  const left = [];
  for (const w of want) { const i = old.findIndex(o => o.p === w.p && o.sq === w.sq); if (i >= 0) { next.push(old[i]); old.splice(i, 1); } else left.push(w); }
  for (const w of left) {
    let bi = -1, bd = 99;
    old.forEach((o, i) => { if (o.p !== w.p) return; const [ax, ay] = xy(o.sq), [bx, by] = xy(w.sq); const d = Math.abs(ax - bx) + Math.abs(ay - by); if (d < bd) { bd = d; bi = i; } });
    if (bi >= 0) { const o = old.splice(bi, 1)[0]; o.sq = w.sq; next.push(o); }
    else { const el = h('div', 'cxPc'); el.style.backgroundImage = `url("${PIECES[(w.p > 0 ? 'w' : 'b') + ' PNBRQK'[Math.abs(w.p)]]}")`; el.dataset.sq = w.sq; piecesEl.append(el); const o = { el, p: w.p, sq: w.sq, fresh: true }; next.push(o); }
  }
  for (const o of old) { o.el.classList.add('gone'); setTimeout(() => o.el.remove(), 220); }
  for (const o of next) {
    const [x, y] = xy(o.sq);
    o.el.style.transition = animate && !o.fresh ? '' : 'none';
    o.el.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
    o.el.dataset.sq = o.sq;
    if (o.fresh) { o.el.classList.add('appear'); delete o.fresh; }
  }
  pieceEls = next;
}
function clearMarks() { squaresEl.querySelectorAll('.cxSq').forEach(s => { s.classList.remove('last', 'sel', 'check', 'hint'); s.querySelectorAll('.dot').forEach(d => d.remove()); }); arrowsEl.innerHTML = ''; badgeEl.innerHTML = ''; }
const sqEl = sq => squaresEl.querySelector(`[data-sq="${sq}"]`);
function marks(pos, lastUci) {
  clearMarks();
  if (lastUci) { sqEl(sqFrom(lastUci.slice(0, 2))).classList.add('last'); sqEl(sqFrom(lastUci.slice(2, 4))).classList.add('last'); }
  if (pos.inCheck()) sqEl(pos.kings[pos.side > 0 ? 0 : 1]).classList.add('check');
}
function arrow(uciMove, color = 'rgba(80,190,90,.85)') {
  const [ax, ay] = xy(sqFrom(uciMove.slice(0, 2))), [bx, by] = xy(sqFrom(uciMove.slice(2, 4)));
  const x1 = ax * 100 + 50, y1 = ay * 100 + 50, x2 = bx * 100 + 50, y2 = by * 100 + 50, len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  const ex = x2 - ux * 34, ey = y2 - uy * 34, nx = -uy, ny = ux;
  const head = `${x2 - ux * 6},${y2 - uy * 6} ${ex + nx * 26},${ey + ny * 26} ${ex - nx * 26},${ey - ny * 26}`;
  arrowsEl.insertAdjacentHTML('beforeend', `<line x1="${x1}" y1="${y1}" x2="${ex}" y2="${ey}" stroke="${color}" stroke-width="18" stroke-linecap="round"/><polygon points="${head}" fill="${color}"/>`);
}
function badge(sq, label) { const [x, y] = xy(sq); const b = icon(label, 'cxBadge'); b.style.left = `calc(${(x + 1) * 12.5}% - 15px)`; b.style.top = `calc(${y * 12.5}% - 9px)`; badgeEl.append(b); }
function setEval(whiteCp, mate = 0) {
  const bar = $('cxEval'); if (!bar) return;
  const wp = winChance(whiteCp); const pctWhite = Math.max(4, Math.min(96, wp));
  bar.querySelector('.fill').style.height = (orient() > 0 ? pctWhite : 100 - pctWhite) + '%';
  bar.classList.toggle('flipped', orient() < 0);
  const n = Math.abs(whiteCp) > MATE - 500 || mate ? `M${Math.abs(mate) || Math.ceil((MATE - Math.abs(whiteCp)) / 2)}` : (Math.abs(whiteCp) / 100).toFixed(1);
  const t = bar.querySelector('.num'); t.textContent = n; t.className = 'num ' + (whiteCp >= 0 ? 'w' : 'b');
}

// ---------- Players and captured pieces ----------
function players() {
  const L = LEVELS[S.level];
  const bot = { name: `${LEVEL_NAMES[S.level]}`, sub: `Level ${S.level} bot · about ${L.elo}`, color: -S.my }, me = { name: 'You', sub: S.my > 0 ? 'White' : 'Black', color: S.my };
  const top = orient() === S.my ? bot : me, bottom = top === bot ? me : bot;
  for (const [el, pl] of [[$('cxTop'), top], [$('cxBottom'), bottom]]) {
    el.querySelector('.nm').textContent = pl.name; el.querySelector('.sb').textContent = pl.sub;
    el.querySelector('.av').className = 'av ' + (pl === bot ? 'bot' : 'me');
    el.dataset.color = pl.color;
  }
  captured(); showClocks();
}
function captured() {
  const count = { 1: [0, 8, 2, 2, 2, 1], '-1': [0, 8, 2, 2, 2, 1] };
  for (let s = 0; s < 128; s++) { if (s & 0x88) { s += 7; continue; } const p = S.pos.b[s]; if (p && Math.abs(p) < 6) count[p > 0 ? 1 : -1][Math.abs(p)]--; }
  const val = [0, 1, 3, 3, 5, 9]; const mat = c => [1, 2, 3, 4, 5].reduce((a, t) => a + count[-c][t] * val[t], 0);
  for (const el of [$('cxTop'), $('cxBottom')]) {
    const c = +el.dataset.color, box = el.querySelector('.cap'); box.innerHTML = '';
    let first = true;
    for (const t of [1, 2, 3, 4, 5]) for (let i = 0; i < Math.max(0, count[-c][t]); i++) { const im = h('i', i === 0 && !first ? 'gap' : null); first = false; im.style.backgroundImage = `url("${PIECES[(c > 0 ? 'b' : 'w') + ' PNBRQK'[t]]}")`; box.append(im); }
    const diff = mat(c) - mat(-c); if (diff > 0) box.append(h('b', null, '+' + diff));
  }
}

// ---------- Panels ----------
function panel(name) { root.querySelectorAll('.cxPanel').forEach(p => p.hidden = p.dataset.panel !== name); root.dataset.mode = name; }
function moveList(container, sans, labels = null, current = -1, onPick = null) {
  container.innerHTML = '';
  for (let i = 0; i < sans.length; i += 2) {
    const row = h('div', 'cxRow'); row.append(h('span', 'n', `${i / 2 + 1}.`));
    for (const j of [i, i + 1]) {
      if (j >= sans.length) { row.append(h('span')); continue; }
      const b = h('button', 'cxMv' + (j === current ? ' on' : '')); b.type = 'button';
      if (labels && labels[j] && !['best', 'excellent', 'good', 'book', 'forced'].includes(labels[j])) b.append(icon(labels[j], 'cxIcon sm'));
      b.append(document.createTextNode(sans[j]));
      if (onPick) b.onclick = () => onPick(j); else b.disabled = true;
      row.append(b);
    }
    container.append(row);
  }
  const on = container.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' }); else container.scrollTop = container.scrollHeight;
}

// ---------- Clocks ----------
const fmtClock = ms => { ms = Math.max(0, ms); const s = Math.ceil(ms / 1000); return ms < 10000 ? (ms / 1000).toFixed(1) : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function clockTick() {
  if (!S || !S.clock || S.over) return;
  const now = Date.now(), side = S.pos.side;
  if (S.clock.started && isOpen()) S.clock.t[side] -= now - S.clock.at;
  S.clock.at = now;
  if (S.clock.t[side] <= 0) { S.clock.t[side] = 0; showClocks(); gameOver({ over: 'timeout', winner: -side }); return; }
  showClocks();
}
function showClocks() {
  for (const el of [$('cxTop'), $('cxBottom')]) {
    const k = el && el.querySelector('.clk'); if (!k) continue;
    if (!S || !S.clock) { k.hidden = true; continue; }
    const c = +el.dataset.color, ms = S.clock.t[c];
    k.hidden = false; k.textContent = fmtClock(ms);
    k.classList.toggle('run', !S.over && S.pos.side === c && !!S.clock.started); k.classList.toggle('low', ms < 20000);
  }
}

// ---------- Home: stats, play, puzzles, review, board look ----------
function stats() { return { games: 0, w: 0, l: 0, d: 0, streak: 0, bestStreak: 0, bestAcc: 0, ...(store.get().stats || {}) }; }
function saveStats(x) { const st = store.get(); st.stats = x; store.set(st); }
function setTheme(t) { root.dataset.theme = t; root.querySelectorAll('[data-theme-pick]').forEach(b => b.classList.toggle('on', b.dataset.themePick === t)); }
function home() {
  stopEngine(); R = null; root.classList.remove('reviewing');
  const st = settings(), x = stats(), pz = pzLoad(), last = store.get().last;
  S = { pos: new Position(), my: 1, level: st.level, flip: false, settings: st, moves: [], ucis: [], over: false, preview: true };
  panel('home'); buildBoard(); drawPieces(S.pos, false); clearMarks(); players();
  setTheme(st.theme);
  $('cxStGames').textContent = x.games; $('cxStWins').textContent = x.w;
  $('cxStRate').textContent = x.games ? `${Math.round(x.w / x.games * 100)}%` : '–';
  $('cxStAcc').textContent = x.bestAcc ? x.bestAcc.toFixed(1) : '–';
  $('cxStLine').textContent = `${x.w} wins · ${x.l} losses · ${x.d} draws · best streak ${x.bestStreak} · ${pz.filter(p => p.solved).length} puzzles solved`;
  const u = pz.filter(p => !p.solved).length;
  $('cxGoPzSub').textContent = pz.length ? `${u} new from your own mistakes` : 'Made from your mistakes after a Game Review';
  $('cxGoRev').disabled = !(last && last.moves && last.moves.length);
  $('cxGoRevSub').textContent = last && last.result ? `Your last game vs ${LEVEL_NAMES[last.level]}: ${last.result.winner === last.my ? 'you won' : last.result.winner === -last.my ? 'you lost' : 'a draw'}` : 'Finish a game first';
  $('cxSoundOn').checked = st.sound !== false;
  coachSay(pick(["Welcome back. What are we doing today?", 'Play, puzzles or review? Your call.', 'Ready to train? Pick one.']), { voice: false });
}

// ---------- Playing ----------
function setupPanel() {
  const st = settings(); S = null;
  stopEngine();
  panel('setup');
  const pos = new Position(); S = { pos, my: 1, level: st.level, flip: false, settings: st, moves: [], ucis: [], over: false, preview: true };
  buildBoard(); drawPieces(pos, false); clearMarks(); players();
  $('cxLevel').value = st.level; levelText();
  root.querySelectorAll('[data-color]').forEach(b => b.classList.toggle('on', b.dataset.color === st.color));
  $('cxCoachOn').checked = st.coach; $('cxVoiceOn').checked = st.voice;
  root.querySelectorAll('[data-tc]').forEach(b => b.classList.toggle('on', b.dataset.tc === (st.tc || 'none')));
  setTheme(st.theme);
  { const n = pzLoad().length, u = pzLoad().filter(x => !x.solved).length; $('cxPzCount').textContent = n ? `Puzzles from your games (${u} new)` : 'Puzzles from your games'; }
  coachSay(pick(["Pick a level and let's GO.", 'Ready when you are. Choose your opponent.', "Who are we beating today?"]), { voice: false });
}
function levelText() { const l = +$('cxLevel').value; $('cxLevelNum').textContent = `Level ${l}`; $('cxLevelName').textContent = `${LEVEL_NAMES[l]} · about ${LEVELS[l].elo}`; if (S && S.preview) { S.level = l; players(); } }
function startGame(saved = null) {
  const st = { ...settings() };
  if (!saved) {
    st.level = +$('cxLevel').value; st.coach = $('cxCoachOn').checked; st.voice = $('cxVoiceOn').checked;
    const c = root.querySelector('[data-color].on'); st.color = c ? c.dataset.color : 'white';
    const tc = root.querySelector('[data-tc].on'); st.tc = tc ? tc.dataset.tc : 'none';
  }
  const my = saved ? saved.my : st.color === 'random' ? (Math.random() < 0.5 ? 1 : -1) : st.color === 'black' ? -1 : 1;
  S = { pos: new Position(), my, level: saved ? saved.level : st.level, flip: false, settings: st, moves: [], ucis: [], over: false, gen: (S && S.gen || 0) + 1, hints: saved ? saved.hints || 0 : 0, sel: -1 };
  if (saved) for (const t of saved.moves) { const m = S.pos.parse(t); if (!m) break; S.ucis.push(uciOf(m)); S.moves.push(S.pos.san(m)); S.pos.make(m); }
  if (!saved && st.tc && st.tc !== 'none') { const [base, inc] = st.tc.split('+').map(Number); S.clock = { t: { 1: base * 1000, '-1': base * 1000 }, inc: inc * 1000, at: Date.now(), started: false }; }
  resignArmed = 0; $('cxResign').lastChild.textContent = 'Resign';
  panel('play'); buildBoard(); drawPieces(S.pos, false); players();
  marks(S.pos, S.ucis[S.ucis.length - 1]); moveList($('cxMoves'), S.moves);
  saveGame();
  if (!saved) coachSay(fill(pick(LINES.hello), { lvl: S.level, name: LEVEL_NAMES[S.level] }), { voice: S.settings.coach });
  else coachSay('Welcome back! Your game is right where you left it.', { voice: false });
  turn();
}
const uciOf = m => sqName(mFrom(m)) + sqName(mTo(m)) + (mPromo(m) ? ' pnbrqk'[mPromo(m)] : '');
function status(t) { $('cxStatus').textContent = t; }
function turn() {
  if (S.over) return;
  const res = S.pos.result();
  if (res) return gameOver(res);
  if (S.pos.side === S.my) { status('Your move'); root.classList.add('myturn'); }
  else { status(`${LEVEL_NAMES[S.level]} is thinking…`); root.classList.remove('myturn'); botTurn(); }
}
async function botTurn() {
  const gen = S.gen, t0 = Date.now();
  let r; try { r = await engineAsk({ type: 'move', moves: S.ucis, level: S.level }); } catch { return; }
  const wait = 450 - (Date.now() - t0); if (wait > 0) await new Promise(res => setTimeout(res, wait));
  if (!S || S.gen !== gen || S.over) return;
  const m = S.pos.parse(r.move); if (!m) return;
  play(m);
}
function play(m) {
  const san = S.pos.san(m), u = uciOf(m), capture = /x/.test(san), mover = S.pos.side;
  if (S.clock) { clockTick(); S.clock.t[mover] += S.clock.inc; S.clock.started = true; }
  S.pos.make(m); S.moves.push(san); S.ucis.push(u); S.sel = -1;
  drawPieces(S.pos); marks(S.pos, u); captured(); moveList($('cxMoves'), S.moves);
  if (/^O-O/.test(san)) { tap('move'); setTimeout(() => tap('move'), 110); }
  else tap(/#$/.test(san) ? 'end' : /\+$/.test(san) ? 'check' : capture ? 'capture' : 'move');
  saveGame(); turn();
  return san;
}
async function myMove(m) {
  const before = S.ucis.slice(), wasMine = S.pos.side === S.my;
  const san = play(m);
  if (!wasMine || !S.settings.coach || S.over) return;
  const gen = S.gen;
  let j; try { j = (await engineAsk({ type: 'judge', moves: before.concat(uciOf(m)) })).judge; } catch { return; }
  if (!S || S.gen !== gen || !j) return;
  const x = { san, label: j.label, best: j.best ? { san: j.best, mate: j.bestMate, captures: null } : null, reply: j.reply ? { san: j.reply, captures: j.replyCaptures, mate: j.afterMate < 0 ? -j.afterMate : 0 } : null };
  const moveNo = S.moves.length;
  if (j.label === 'blunder' || j.label === 'mistake') {
    coachSay(coachLine(x, true, null), { label: j.label, actions: [{ text: 'Take it back', run: () => takeback(moveNo) }] });
  } else if (/x/.test(san) && j.label === 'best' && Math.random() < 0.6) {
    const cap = /x([a-h][1-8])/.exec(san); coachSay(fill(pick(LINES.freePiece), { piece: 'piece' }), { label: 'best' });
  } else if (j.label === 'best' && Math.random() < 0.25) coachSay(coachLine(x, true, null), { label: 'best' });
  else if (j.label === 'inaccuracy' && Math.random() < 0.5) coachSay(coachLine(x, true, null), { label: 'inaccuracy', voice: false });
}
function takeback(upto = null) {
  if (!S || S.over) return;
  S.gen++;
  let n = S.moves.length;
  if (upto != null) n = upto - 1; // undo up to and including that move of yours
  else { n -= 1; if (S.pos.side === S.my && n > 0) n -= 1; }
  if (n < 0) n = 0;
  const keep = S.ucis.slice(0, n);
  S.pos = new Position(); S.moves = []; S.ucis = [];
  for (const u of keep) { const m = S.pos.parse(u); S.moves.push(S.pos.san(m)); S.ucis.push(u); S.pos.make(m); }
  drawPieces(S.pos); marks(S.pos, S.ucis[S.ucis.length - 1]); captured(); moveList($('cxMoves'), S.moves); saveGame();
  coachSay(pick(['Okay, take two. Find a better one.', 'Rewind! Let\'s try that again.', 'Fine, I didn\'t see anything. Go again.']), { voice: false });
  turn();
}
async function hint() {
  if (!S || S.over || S.pos.side !== S.my) return;
  const gen = S.gen; status('Coach Rex is looking…');
  let r; try { r = await engineAsk({ type: 'hint', moves: S.ucis }); } catch { return; }
  if (!S || S.gen !== gen) return;
  S.hints++; marks(S.pos, S.ucis[S.ucis.length - 1]); arrow(r.move, 'rgba(90,150,255,.85)');
  coachSay(fill(pick(LINES.hint), { san: r.san }), { voice: S.settings.coach }); status('Your move');
}
function resign() {
  if (!S || S.over) return;
  if (Date.now() - resignArmed > 3000) { resignArmed = Date.now(); $('cxResign').lastChild.textContent = 'Sure? Tap again'; setTimeout(() => { if ($('cxResign')) $('cxResign').lastChild.textContent = 'Resign'; }, 3000); return; }
  gameOver({ over: 'resignation', winner: -S.my });
}
function gameOver(res) {
  S.over = true; S.gen++; S.result = res; root.classList.remove('myturn');
  const won = res.winner === S.my, lost = res.winner === -S.my;
  $('cxResultTitle').textContent = won ? 'You won!' : lost ? `${LEVEL_NAMES[S.level]} won` : 'Draw';
  $('cxResultSub').textContent = `by ${res.over}`;
  $('cxResultCard').className = 'cxResult ' + (won ? 'win' : lost ? 'loss' : 'draw');
  panel('over'); status(''); showClocks();
  { const x = stats(); x.games++; if (won) { x.w++; x.streak++; x.bestStreak = Math.max(x.bestStreak, x.streak); } else if (lost) { x.l++; x.streak = 0; } else { x.d++; } saveStats(x); }
  tap('end'); saveGame();
  coachSay(pick(won ? LINES.win : lost ? LINES.lose : LINES.draw), { voice: S.settings.coach });
}

// ---------- Review ----------
// ---------- Puzzles from your own games ----------
// After each Game Review, every blunder, mistake and miss of yours becomes a puzzle: the position before
// your move, and the move the engine liked best. Kept in this browser (up to 60).
const PZ_KEY = 'jarvis_chess_puzzles';
const pzLoad = () => { try { return JSON.parse(localStorage.getItem(PZ_KEY) || '[]'); } catch { return []; } };
const pzSave = list => { try { localStorage.setItem(PZ_KEY, JSON.stringify(list.slice(-60))); } catch {} };
export function puzzlesFrom(review, mine) {
  return review.moves.filter(x => x.color === mine && ['blunder', 'mistake', 'miss'].includes(x.label) && x.best && x.best.uci && x.best.uci !== x.uci)
    .map(x => ({ fen: x.fen, best: x.best.uci, bestSan: x.best.san, played: x.san, label: x.label, moveNo: x.moveNo, at: Date.now(), tries: 0, solved: 0 }));
}
function savePuzzles(r) {
  const list = pzLoad(), have = new Set(list.map(p => p.fen));
  for (const p of puzzlesFrom(r, r.mine)) if (!have.has(p.fen)) { list.push(p); have.add(p.fen); }
  pzSave(list);
}
export function nextPuzzle(list) { // unsolved first, then the ones you've solved least, oldest first
  if (!list.length) return -1;
  let best = 0;
  list.forEach((p, i) => { const a = list[best]; if ((p.solved > 0) - (a.solved > 0) < 0 || ((p.solved > 0) === (a.solved > 0) && (p.solved < a.solved || (p.solved === a.solved && p.at < a.at)))) best = i; });
  return best;
}
let PZ = null;
function puzzles() {
  const list = pzLoad();
  if (!list.length) { home(); coachSay("No puzzles yet! Play a game, hit Game Review, and every mistake you make turns into a puzzle here.", { voice: true }); return; }
  const i = nextPuzzle(list), p = list[i];
  stopEngine();
  const pos = new Position(p.fen);
  S = { pos, my: pos.side, level: settings().level, flip: false, settings: settings(), moves: [], ucis: [], over: false, gen: (S && S.gen || 0) + 1, sel: -1, puzzle: true };
  PZ = { i, p, wrong: 0, done: false };
  panel('puzzle'); buildBoard(); pieceEls.forEach(o => o.el.remove()); pieceEls = []; drawPieces(pos, false); marks(pos, null); puzzlePlayers();
  const solved = list.filter(x => x.solved).length;
  $('cxPzInfo').textContent = `${solved} of ${list.length} solved`;
  $('cxPzTask').textContent = `${pos.side > 0 ? 'White' : 'Black'} to move. In your game you played ${p.played}${p.label === 'blunder' ? ', a blunder' : p.label === 'miss' ? ' and missed something' : ', a mistake'}. Find the best move.`;
  $('cxPzNext').hidden = true; $('cxPzShow').hidden = false;
  coachSay(pick(['Remember this one? Let\'s fix it.', 'Your own game, your own puzzle. Find the move!', 'Okay, redemption time. What should you have played?']), { voice: S.settings.coach });
}
function puzzlePlayers() {
  for (const [el, nm, sb] of [[$('cxTop'), 'Puzzle', 'From your own game'], [$('cxBottom'), 'You', S.my > 0 ? 'White' : 'Black']]) {
    el.querySelector('.nm').textContent = nm; el.querySelector('.sb').textContent = sb; el.querySelector('.av').className = 'av ' + (nm === 'You' ? 'me' : 'bot'); el.dataset.color = nm === 'You' ? S.my : -S.my;
    el.querySelector('.cap').innerHTML = '';
  }
}
function puzzleMove(m) {
  if (!PZ || PZ.done) return;
  const u = uciOf(m), san = S.pos.san(m), list = pzLoad(), p = list[PZ.i] || PZ.p;
  if (u === PZ.p.best || /#$/.test(san)) {
    PZ.done = true; S.pos.make(m); drawPieces(S.pos); marks(S.pos, u); tap(/\+|#/.test(san) ? 'check' : 'move');
    p.tries++; p.solved++; pzSave(list);
    coachSay(PZ.wrong ? `${san}! There it is. Got it on try ${PZ.wrong + 1}.` : pick([`${san}! First try. That's the one!`, `YES. ${san}. You're learning, I'm so proud.`, `${san}, exactly. That mistake won't happen again.`]), { label: 'best', voice: S.settings.coach });
    $('cxPzNext').hidden = false; $('cxPzShow').hidden = true;
    $('cxPzInfo').textContent = `${list.filter(x => x.solved).length} of ${list.length} solved`;
  } else {
    PZ.wrong++; p.tries++; pzSave(list);
    drawPieces(S.pos, false); marks(S.pos, null);
    if (PZ.wrong >= 2) { sqEl(sqFrom(PZ.p.best.slice(0, 2))).classList.add('sel'); coachSay('Not that. Here\'s a hint: it starts with the piece I lit up.', { label: 'inaccuracy', voice: false }); }
    else coachSay(pick(['Nope, not that one. Try again.', 'Close, but no. Look again.', 'Hmm, nope. What did you miss?']), { label: 'mistake', voice: false });
  }
}
function showAnswer() {
  if (!PZ || PZ.done) return;
  PZ.done = true; arrow(PZ.p.best, 'rgba(80,190,90,.85)');
  coachSay(`The move was ${PZ.p.bestSan}. Remember it for next time.`, { voice: S.settings.coach });
  $('cxPzNext').hidden = false; $('cxPzShow').hidden = true;
}
export function openPuzzles() { open(); puzzles(); }

let R = null; // the review
let resignArmed = 0;
async function startReview() {
  if (!S || !S.moves.length) return;
  panel('reviewing'); $('cxProg').style.width = '0%';
  coachSay(pick(['Okay okay, let me look at this game…', 'Reviewing! Get the popcorn.', 'Give me a sec, I am analyzing every single move.']), { voice: S.settings.coach });
  const gen = S.gen;
  let r; try { r = (await engineAsk({ type: 'review', moves: S.ucis, nodes: 60000 }, f => { $('cxProg').style.width = Math.round(f * 100) + '%'; })).review; }
  catch { coachSay("I couldn't finish the review. Try Game Review again."); panel('over'); return; }
  if (!S || S.gen !== gen) return;
  R = { ...r, cur: -1, mine: S.my > 0 ? 'white' : 'black', seed: Math.random() };
  savePuzzles(R);
  showSummary();
}
function showSummary() {
  panel('summary'); root.classList.add('reviewing');
  const me = R[R.mine], bot = R[R.mine === 'white' ? 'black' : 'white'];
  { const x = stats(); if (me.accuracy > (x.bestAcc || 0)) { x.bestAcc = me.accuracy; saveStats(x); } }
  $('cxAccMe').textContent = me.accuracy.toFixed(1); $('cxAccBot').textContent = bot.accuracy.toFixed(1);
  $('cxRateMe').textContent = me.rating ?? '–'; $('cxRateBot').textContent = bot.rating ?? '–';
  $('cxBotName').textContent = LEVEL_NAMES[S.level];
  const tb = $('cxCounts'); tb.innerHTML = '';
  for (const l of SHOWN) {
    const row = h('div', 'cxCount'); row.append(h('b', 'me', String(me.counts[l])));
    const mid = h('span', 'nm'); mid.append(icon(l, 'cxIcon sm'), document.createTextNode(ICON[l].name)); mid.style.color = ICON[l].color; row.append(mid);
    row.append(h('b', 'bot', String(bot.counts[l]))); tb.append(row);
  }
  graph();
  const end = R.moves.length - 1; goTo(end, false);
  coachSay(coachSummary(R, R.mine), { voice: S.settings.coach });
}
function graph() {
  const g = $('cxGraph'); const n = R.evals.length, W = 300, H = 64;
  const pts = R.evals.map((v, i) => [n > 1 ? i / (n - 1) * W : 0, H - winChance(v) / 100 * H]);
  const area = `M0,${H} ` + pts.map(p => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ') + ` L${W},${H} Z`;
  let dots = '';
  R.moves.forEach((x, i) => { if (['blunder', 'mistake', 'miss', 'brilliant', 'great'].includes(x.label)) { const [px, py] = pts[i + 1]; dots += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.2" fill="${ICON[x.label].color}" stroke="#111" stroke-width="1"/>`; } });
  g.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><rect width="${W}" height="${H}" fill="#2a2f38"/><path d="${area}" fill="#f2f4f7"/><line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="rgba(128,128,128,.6)" stroke-width="1"/>${dots}<line id="cxGraphCur" x1="0" y1="0" x2="0" y2="${H}" stroke="#0a84ff" stroke-width="2"/></svg>`;
  g.onclick = e => { const rc = g.getBoundingClientRect(); const i = Math.round((e.clientX - rc.left) / rc.width * (n - 1)) - 1; goTo(Math.max(-1, Math.min(R.moves.length - 1, i)), true); if (root.dataset.mode === 'summary') panel('step'); };
}
function goTo(i, talk = true) {
  if (!R) return;
  const prev = R.cur; R.cur = i;
  const pos = new Position(i >= 0 ? (R.moves[i + 1] ? R.moves[i + 1].fen : null) || START : START);
  if (i >= 0 && !R.moves[i + 1]) { const p = new Position(R.moves[i].fen); p.make(p.parse(R.moves[i].uci)); S.pos = p; } else S.pos = pos;
  drawPieces(S.pos, Math.abs(i - prev) === 1); captured();
  const x = R.moves[i];
  marks(S.pos, x ? x.uci : null);
  setEval(i >= 0 ? R.evals[i + 1] : 0);
  const gl = $('cxGraphCur'); if (gl) { const n = R.evals.length; const X = (i + 1) / Math.max(1, n - 1) * 300; gl.setAttribute('x1', X); gl.setAttribute('x2', X); }
  moveList($('cxRevMoves'), R.moves.map(m => m.san), R.moves.map(m => m.label), i, j => goTo(j, true));
  if (!x) { if (talk) coachSay('The starting position. Here we go!', { voice: false }); $('cxStepNo').textContent = 'Start'; return; }
  badge(sqFrom(x.uci.slice(2, 4)), x.label);
  const mine = x.color === R.mine;
  const showBest = x.best && x.best.uci !== x.uci && !['best', 'brilliant', 'great', 'book', 'forced'].includes(x.label);
  if (showBest && $('cxShowBest').checked) arrow(x.best.uci);
  $('cxStepNo').textContent = `${x.moveNo}${x.color === 'white' ? '.' : '…'} ${x.san}`;
  if (talk) coachSay(coachLine(x, mine, R.opening, (R.seed * 997 + i * 31) % 1), { label: x.label, voice: S.settings.coach && mine && ['brilliant', 'great', 'blunder', 'mistake', 'miss'].includes(x.label) });
}
function step(d) { if (!R) return; if (root.dataset.mode === 'summary') panel('step'); goTo(Math.max(-1, Math.min(R.moves.length - 1, R.cur + d)), true); }
function nextKey(kind) { if (!R) return; const from = root.dataset.mode === 'summary' ? -1 : R.cur; const idx = R.moves.findIndex((x, i) => i > from && x.color === R.mine && ['blunder', 'mistake', 'miss', 'brilliant', 'great'].includes(x.label)); if (idx >= 0) { panel('step'); goTo(idx, true); } else coachSay("That's all the big moments. Nice work going through them!", { voice: false }); }

// ---------- Input: click or drag ----------
function legalFrom(sq) { return S.pos.legal().filter(m => mFrom(m) === sq); }
function select(sq) {
  marks(S.pos, S.ucis[S.ucis.length - 1]); S.sel = sq;
  if (sq < 0) return;
  sqEl(sq).classList.add('sel');
  for (const m of legalFrom(sq)) { const t = sqEl(mTo(m)); if (!t.querySelector('.dot')) t.append(h('span', 'dot' + (S.pos.b[mTo(m)] ? ' cap' : ''))); }
}
async function tryMove(from, to) {
  const ms = legalFrom(from).filter(m => mTo(m) === to);
  if (!ms.length) return false;
  let m = ms[0];
  if (ms.length > 1) { const pr = await promoChoice(to); m = ms.find(x => mPromo(x) === pr) || ms[0]; }
  select(-1); if (root.dataset.mode === 'puzzle') puzzleMove(m); else myMove(m); return true;
}
function promoChoice(to) {
  return new Promise(res => {
    const box = h('div', 'cxPromo'); const [x, y] = xy(to);
    box.style.left = `${x * 12.5}%`; box.style.top = y < 4 ? `${y * 12.5}%` : `${(y - 3) * 12.5}%`;
    for (const t of [5, 4, 3, 2]) { const b = h('button', 'cxPromoBtn'); b.type = 'button'; b.style.backgroundImage = `url("${PIECES[(S.my > 0 ? 'w' : 'b') + ' PNBRQK'[t]]}")`; b.onclick = () => { box.remove(); res(t); }; box.append(b); }
    boardEl.append(box);
  });
}
function bindInput() {
  let drag = null;
  boardEl.addEventListener('pointerdown', e => {
    if (!S || S.over || S.preview || (root.dataset.mode !== 'play' && root.dataset.mode !== 'puzzle') || S.pos.side !== S.my || e.target.closest('.cxPromo')) return;
    const sq = sqAt(e.clientX, e.clientY); if (sq < 0) return;
    const p = S.pos.b[sq];
    if (S.sel >= 0 && S.sel !== sq && (!p || (p > 0) !== (S.my > 0))) { tryMove(S.sel, sq); return; }
    if (!p || (p > 0) !== (S.my > 0)) { select(-1); return; }
    select(sq);
    const o = pieceEls.find(x => x.sq === sq); if (!o) return;
    const rc = boardEl.getBoundingClientRect();
    drag = { o, sq, rc, moved: false, x0: e.clientX, y0: e.clientY };
    try { boardEl.setPointerCapture(e.pointerId); } catch {}
  });
  boardEl.addEventListener('pointermove', e => {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 4) return;
    drag.moved = true; const { rc, o } = drag; const s = rc.width / 8;
    o.el.classList.add('drag'); o.el.style.transition = 'none';
    o.el.style.transform = `translate(${e.clientX - rc.left - s / 2}px, ${e.clientY - rc.top - s / 2}px) scale(1.1)`;
  });
  const end = e => {
    if (!drag) return;
    const d = drag; drag = null; d.o.el.classList.remove('drag');
    if (!d.moved) return;
    const to = sqAt(e.clientX, e.clientY);
    Promise.resolve(to >= 0 && to !== d.sq ? tryMove(d.sq, to) : false).then(ok => { if (!ok) { drawPieces(S.pos, true); select(d.sq); } });
  };
  boardEl.addEventListener('pointerup', end); boardEl.addEventListener('pointercancel', end);
}

// ---------- Open and close ----------
const CSS = ".cxApp{inset:0 0 92px 0;background:rgba(12,16,24,.9)}\n.cxApp .asTop{padding:14px 24px 4px}\n.cxWrap{flex:1;min-height:0;display:flex;gap:22px;align-items:center;justify-content:center;padding:6px 24px 18px;--bs:min(calc(100vh - 92px - 190px),calc(100vw - 520px),760px)}\n.cxLeft{display:flex;flex-direction:column;gap:8px}\n.cxPlayer{display:flex;align-items:center;gap:10px;height:42px;padding-left:22px}\n.cxPlayer .nm{font-weight:600;font-size:15px}.cxPlayer .sb{font-size:12.5px;color:rgba(255,255,255,.55)}\n.cxPlayer .cap{margin-left:auto;display:flex;align-items:center;min-height:20px}\n.cxPlayer .cap{gap:0;padding:2px 8px;border-radius:10px;background:rgba(255,255,255,.07)}.cxPlayer .cap:empty{display:none}\n.cxPlayer .cap i{width:20px;height:20px;margin-right:-8px;background-size:contain;background-repeat:no-repeat;filter:drop-shadow(0 0 1px rgba(255,255,255,.55))}.cxPlayer .cap i.gap{margin-left:10px}\n.cxPlayer .cap b{margin-left:12px;font-size:13px;color:rgba(255,255,255,.7)}\n.av{width:34px;height:34px;border-radius:10px;flex:none;background:linear-gradient(135deg,#5e5ce6,#0a84ff);display:inline-block;position:relative;box-shadow:inset 0 0 0 1px rgba(255,255,255,.15)}\n.av.me{background:linear-gradient(135deg,#30d158,#0a84ff)}\n.av.me::after{content:\"\";position:absolute;inset:7px;border-radius:50%;background:radial-gradient(circle at 50% 35%,#fff 0 28%,transparent 29%),radial-gradient(ellipse at 50% 105%,#fff 0 45%,transparent 46%);opacity:.9}\n.av.bot{background:linear-gradient(135deg,#64d2ff,#5e5ce6)}\n.av.bot::after{content:\"\";position:absolute;inset:8px 7px;border-radius:6px;background:radial-gradient(circle at 32% 45%,#1c1c1e 0 12%,transparent 13%),radial-gradient(circle at 68% 45%,#1c1c1e 0 12%,transparent 13%),#fff}\n.cxBoardRow{display:flex;gap:10px}\n.cxEval{width:18px;border-radius:6px;overflow:hidden;background:#3a3f48;position:relative;display:none;box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}\n.cxApp.reviewing .cxEval{display:block}\n.cxEval .fill{position:absolute;left:0;right:0;bottom:0;background:#f2f4f7;transition:height .45s cubic-bezier(.2,.8,.2,1)}\n.cxEval.flipped .fill{bottom:auto;top:0}\n.cxEval .num{position:absolute;left:0;right:0;text-align:center;font-size:9.5px;font-weight:700}\n.cxEval .num.w{bottom:4px;color:#2a2f38}.cxEval .num.b{top:4px;color:#f2f4f7}\n.cxEval.flipped .num.w{bottom:auto;top:4px}.cxEval.flipped .num.b{top:auto;bottom:4px}\n.cxBoard{width:var(--bs);height:var(--bs);position:relative;border-radius:12px;overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,.45),0 0 0 1px rgba(255,255,255,.08);touch-action:none;user-select:none}\n.cxSquares{position:absolute;inset:0;display:grid;grid-template-columns:repeat(8,1fr);grid-template-rows:repeat(8,1fr)}\n.cxSq{position:relative}\n.cxSq.lt{background:#e9edf2}.cxSq.dk{background:#8ca2bb}\n.cxSq.last.lt{background:#f4e6a1}.cxSq.last.dk{background:#c3bb78}\n.cxSq.sel.lt{background:#b9d4f2}.cxSq.sel.dk{background:#7aa3d1}\n.cxSq.check{background:radial-gradient(circle,rgba(255,59,48,.95) 0 22%,rgba(255,59,48,.55) 45%,rgba(255,59,48,0) 72%),#8ca2bb}\n.cxSq .cxRank,.cxSq .cxFile{position:absolute;font:700 11px Inter,system-ui,sans-serif;pointer-events:none}\n.cxSq .cxRank{left:4px;top:3px}.cxSq .cxFile{right:4px;bottom:2px}\n.cxSq.lt .cxRank,.cxSq.lt .cxFile{color:#8ca2bb}.cxSq.dk .cxRank,.cxSq.dk .cxFile{color:#e9edf2}\n.cxSq .dot{position:absolute;left:50%;top:50%;width:28%;height:28%;margin:-14% 0 0 -14%;border-radius:50%;background:rgba(20,30,50,.22);pointer-events:none}\n.cxSq .dot.cap{width:88%;height:88%;margin:-44% 0 0 -44%;background:none;box-shadow:inset 0 0 0 6px rgba(20,30,50,.22)}\n.cxPieces{position:absolute;inset:0;pointer-events:none}\n.cxPc{position:absolute;left:0;top:0;width:12.5%;height:12.5%;background-size:88%;background-position:center;background-repeat:no-repeat;transition:transform .2s cubic-bezier(.25,.8,.25,1),opacity .2s;will-change:transform;filter:drop-shadow(0 2px 2px rgba(0,0,0,.25))}\n.cxPc.drag{z-index:5;filter:drop-shadow(0 8px 10px rgba(0,0,0,.4))}\n.cxPc.gone{opacity:0}\n.cxPc.appear{animation:cxIn .22s ease-out}\n@keyframes cxIn{from{opacity:0;scale:.6}to{opacity:1;scale:1}}\n.cxArrows{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:.9}\n.cxBadges{position:absolute;inset:0;pointer-events:none}\n.cxBadge,.cxIcon{display:inline-grid;place-items:center;border-radius:50%;color:#fff;font:800 13px Inter,system-ui,sans-serif;letter-spacing:-.04em;box-shadow:0 2px 6px rgba(0,0,0,.35),inset 0 0 0 1.5px rgba(255,255,255,.45)}\n.cxBadge{position:absolute;width:30px;height:30px;animation:cxPop .32s cubic-bezier(.3,1.6,.5,1);z-index:6}\n@keyframes cxPop{from{transform:scale(0)}to{transform:scale(1)}}\n.cxIcon{width:20px;height:20px;font-size:10.5px;flex:none}.cxIcon.sm{width:16px;height:16px;font-size:9px;margin-right:4px}\n.cxPromo{position:absolute;width:12.5%;height:50%;z-index:9;display:flex;flex-direction:column;background:rgba(255,255,255,.95);border-radius:8px;box-shadow:0 10px 30px rgba(0,0,0,.4);overflow:hidden}\n.cxPromoBtn{flex:1;border:none;background-color:transparent;background-size:80%;background-position:center;background-repeat:no-repeat;cursor:pointer}\n.cxPromoBtn:hover{background-color:#dce8f5}\n.cxSide{width:340px;height:calc(var(--bs) + 100px);display:flex;flex-direction:column;gap:12px;min-height:0}\n.cxCoach{display:flex;gap:12px;align-items:flex-start;padding:14px;border-radius:20px;background:rgba(255,255,255,.1);box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}\n.cxCoach.pop{animation:cxBub .35s ease-out}\n@keyframes cxBub{from{transform:translateY(4px);opacity:.6}to{transform:none;opacity:1}}\n.cxRex{position:relative;flex:none;width:58px;height:58px}\n.cxRex svg{width:58px;height:58px;display:block;filter:drop-shadow(0 4px 10px rgba(255,80,60,.35))}\n.cxRex .live{position:absolute;left:50%;bottom:-7px;transform:translateX(-50%);background:#ff3b30;color:#fff;font:800 9px Inter,system-ui,sans-serif;letter-spacing:.08em;padding:2px 6px;border-radius:5px}\n.cxSay{flex:1;min-width:0}\n.cxSay .who{font-weight:700;font-size:14px;display:flex;align-items:center;gap:8px}\n.cxSay .tag{display:flex;align-items:center;gap:5px;font-size:12.5px}\n#cxCoachText{font-size:14.5px;line-height:1.45;margin-top:4px;color:rgba(255,255,255,.92)}\n.cxSay .acts{display:flex;gap:6px;margin-top:8px}.cxSay .acts:empty{display:none}\n.cxMini{border:none;border-radius:12px;padding:5px 12px;background:rgba(255,255,255,.16);color:#fff;font:600 12.5px Inter,system-ui,sans-serif;cursor:pointer}\n.cxMini:hover{background:rgba(255,255,255,.26)}\n.cxPanel{display:flex;flex-direction:column;gap:12px;min-height:0;flex:1;overflow-y:auto;scrollbar-width:thin}\n.cxPanel>.cxBig{flex:none;position:sticky;bottom:0}.cxPanel>.cxLink{flex:none}.cxPanel[hidden]{display:none}\n.cxCard{border-radius:18px;padding:12px 14px;background:rgba(255,255,255,.08);box-shadow:inset 0 0 0 1px rgba(255,255,255,.06)}\n.cxHead{font-size:11.5px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:rgba(255,255,255,.55);margin-bottom:10px}\n.cxLevelRow{display:flex;align-items:center;gap:12px;margin-bottom:12px}.cxLevelRow .av{width:44px;height:44px;border-radius:13px}\n.cxLevelRow .big{font-size:22px;font-weight:700;letter-spacing:-.02em}.cxLevelRow .sb{font-size:13px;color:rgba(255,255,255,.6)}\n#cxLevel{width:100%;accent-color:#0a84ff;height:22px}\n.cxTicks{display:flex;justify-content:space-between;font-size:11.5px;color:rgba(255,255,255,.5)}\n.cxSeg{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;background:rgba(0,0,0,.2);border-radius:14px;padding:4px}\n.cxSeg button{border:none;border-radius:11px;padding:8px 4px;background:none;color:rgba(255,255,255,.75);font:600 13px Inter,system-ui,sans-serif;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:4px}\n.cxSeg button.on{background:rgba(255,255,255,.18);color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.25)}\n.cxSeg i{width:30px;height:30px;background-size:contain;background-repeat:no-repeat}\n.cxSeg i.rnd{background:linear-gradient(90deg,#fff 50%,#1c1c1e 50%);border-radius:50%;width:22px;height:22px;margin:4px;box-shadow:0 0 0 1.5px rgba(255,255,255,.5)}\n.cxTog{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:14px;padding:6px 0;cursor:pointer}\n.cxTog input{display:none}\n.cxTog i{width:42px;height:25px;border-radius:13px;background:rgba(255,255,255,.2);position:relative;transition:background .2s;flex:none}\n.cxTog i::after{content:\"\";position:absolute;left:2px;top:2px;width:21px;height:21px;border-radius:50%;background:#fff;transition:transform .2s;box-shadow:0 1px 3px rgba(0,0,0,.3)}\n.cxTog input:checked+i{background:#30d158}.cxTog input:checked+i::after{transform:translateX(17px)}\n.cxTog.small{font-size:12.5px;padding:0}.cxTog.small i{width:34px;height:20px}.cxTog.small i::after{width:16px;height:16px}.cxTog.small input:checked+i::after{transform:translateX(14px)}\n.cxBig{border:none;border-radius:16px;padding:15px;background:linear-gradient(180deg,#34c759,#248a3d);color:#fff;font:700 17px Inter,system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(48,209,88,.3),inset 0 1px 0 rgba(255,255,255,.25);display:flex;align-items:center;justify-content:center;gap:8px;transition:transform .12s}\n.cxBig:hover{transform:translateY(-1px)}.cxBig:active{transform:scale(.98)}\n.cxBig svg{width:20px;height:20px;fill:#fff}\n.cxPzBtn{flex-direction:row!important;justify-content:center;gap:8px!important;padding:12px!important;font-size:14px!important}\n.cxLink{background:none;border:none;color:rgba(255,255,255,.6);font:13px Inter,system-ui,sans-serif;cursor:pointer;align-self:center}\n.cxStatus{font-size:13px;color:rgba(255,255,255,.65);padding:0 4px;min-height:18px}\n.cxMovesCard{flex:1;min-height:0;display:flex;padding:8px}\n.cxMoves{flex:1;overflow-y:auto;font-size:14px}\n.cxRow{display:grid;grid-template-columns:34px 1fr 1fr;align-items:center;border-radius:8px}\n.cxRow:nth-child(odd){background:rgba(255,255,255,.04)}\n.cxRow .n{color:rgba(255,255,255,.45);font-size:12.5px;padding-left:6px}\n.cxMv{border:none;background:none;color:#fff;font:500 14px Inter,system-ui,sans-serif;text-align:left;padding:5px 6px;border-radius:7px;display:flex;align-items:center;cursor:pointer}\n.cxMv:disabled{cursor:default}.cxMv:not(:disabled):hover{background:rgba(255,255,255,.1)}.cxMv.on{background:rgba(10,132,255,.45)}\n.cxBtns{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.cxBtns.two{grid-template-columns:1fr 1fr}\n.cxTool{border:none;border-radius:14px;padding:10px 4px;background:rgba(255,255,255,.12);color:#fff;font:600 12.5px Inter,system-ui,sans-serif;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:5px}\n.cxTool svg{width:20px;height:20px;fill:#fff}.cxTool:hover{background:rgba(255,255,255,.2)}\n.cxTool.danger:hover{background:rgba(255,69,58,.35)}\n.cxResult{border-radius:20px;padding:22px 16px;text-align:center;background:rgba(255,255,255,.1)}\n.cxResult.win{background:linear-gradient(160deg,rgba(48,209,88,.45),rgba(48,209,88,.12))}\n.cxResult.loss{background:linear-gradient(160deg,rgba(255,69,58,.4),rgba(255,69,58,.1))}\n.cxResult .t{font-size:28px;font-weight:800;letter-spacing:-.02em}.cxResult .s{color:rgba(255,255,255,.7);margin-top:2px}\n.cxProgBar{height:10px;border-radius:5px;background:rgba(255,255,255,.12);overflow:hidden}\n#cxProg{height:100%;width:0;border-radius:5px;background:linear-gradient(90deg,#64d2ff,#30d158);transition:width .3s}\n.cxAcc{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;text-align:center}\n.cxAcc .col{display:flex;flex-direction:column;align-items:center;gap:3px}.cxAcc .lbl{font-size:12.5px;color:rgba(255,255,255,.65)}\n.cxAcc .num{font-size:24px;font-weight:800;letter-spacing:-.02em;padding:3px 12px;border-radius:10px;background:#f2f4f7;color:#1c1c1e;min-width:70px}\n.cxAcc .col:last-child .num{background:#2a2f38;color:#fff;box-shadow:inset 0 0 0 1px rgba(255,255,255,.15)}\n.cxAcc .mid{font-size:11.5px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:rgba(255,255,255,.55)}\n.cxGraphCard{padding:8px}.cxGraph{height:64px;border-radius:8px;overflow:hidden;cursor:pointer}.cxGraph svg{width:100%;height:100%;display:block}\n.cxCounts{display:flex;flex-direction:column}\n.cxCount{display:grid;grid-template-columns:40px 1fr 40px;align-items:center;padding:2px 0;font-size:13.5px}\n.cxCount .nm{display:flex;align-items:center;justify-content:center;gap:2px;font-weight:600}\n.cxCount b{text-align:center;font-weight:700}.cxCount b.me{color:#fff}.cxCount b.bot{color:rgba(255,255,255,.75)}\n.cxCount.rating{margin-top:6px;padding-top:8px;border-top:1px solid rgba(255,255,255,.1)}.cxCount.rating .nm{color:rgba(255,255,255,.7)}\n.cxStepTop{display:flex;align-items:center;justify-content:space-between;font-weight:700;font-size:15px;padding:0 4px}\n.cxNav{display:grid;grid-template-columns:42px 42px 1fr 42px 42px;gap:6px}\n.cxNav button{border:none;border-radius:12px;height:40px;background:rgba(255,255,255,.12);color:#fff;font:600 13px Inter,system-ui,sans-serif;cursor:pointer}\n.cxNav button:hover{background:rgba(255,255,255,.22)}.cxNav .wide{background:rgba(10,132,255,.55)}\n.cxApp.myturn #cxBottom .nm::after{content:\"\";display:inline-block;width:7px;height:7px;border-radius:50%;background:#30d158;margin-left:8px;vertical-align:middle;box-shadow:0 0 8px #30d158}\n@media (max-width:900px){.cxWrap{flex-direction:column;--bs:min(calc(100vw - 48px),560px);overflow-y:auto;justify-content:flex-start}.cxSide{width:var(--bs);height:auto}}\nbody.lite .cxPc{transition:none}\n";

const HOME_IC = {
  play: '<svg viewBox="0 0 48 48"><path d="M16 40.5h17c0-5-1.6-8.2-4.4-10.6 3.5-1.7 5.4-5.4 5.4-10.9 0-7.4-5.4-12-12-12-2.8 0-4.6.7-4.6.7l2.2 3.3-5.6 9.2 3.8 3.7 4.8-.6c-3.6 3-6.6 7.6-6.6 17.2z" fill="currentColor"/><rect x="12" y="40" width="24" height="4" rx="1.5" fill="currentColor"/></svg>',
  pz: '<svg viewBox="0 0 48 48"><path d="M19.5 9a4.5 4.5 0 0 1 9 0v3H37v8.5h-2.6a4.5 4.5 0 0 0 0 9H37V38h-8.5v-2.6a4.5 4.5 0 0 0-9 0V38H11v-8.5h2.6a4.5 4.5 0 0 0 0-9H11V12h8.5z" fill="currentColor"/></svg>',
  rev: '<svg viewBox="0 0 48 48"><circle cx="21" cy="21" r="12" fill="none" stroke="currentColor" stroke-width="4"/><path d="M30 30l10 10" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><path d="M15 24l4-5 3 3 5-6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
function html() {
  return `
<div class="asTop"><div class="asTitle">Chess</div><button class="asDone" type="button" id="cxDone">Done</button></div>
<div class="cxWrap">
  <div class="cxLeft">
    <div class="cxPlayer" id="cxTop"><span class="av"></span><div><div class="nm"></div><div class="sb"></div></div><div class="cap"></div><span class="clk" hidden></span></div>
    <div class="cxBoardRow">
      <div id="cxEval" class="cxEval"><div class="fill"></div><span class="num w">0.0</span></div>
      <div class="cxBoard" id="cxBoard"><div class="cxSquares"></div><div class="cxPieces"></div><svg class="cxArrows" viewBox="0 0 800 800"></svg><div class="cxBadges"></div></div>
    </div>
    <div class="cxPlayer" id="cxBottom"><span class="av"></span><div><div class="nm"></div><div class="sb"></div></div><div class="cap"></div><span class="clk" hidden></span></div>
  </div>
  <div class="cxSide">
    <div class="cxCoach" id="cxCoach">
      <div class="cxRex"><svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="rexg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff9f0a"/><stop offset="1" stop-color="#ff375f"/></linearGradient></defs><circle cx="32" cy="32" r="31" fill="url(#rexg)"/><image href="${PIECES.wN}" x="12" y="12" width="40" height="40"/><path d="M14 34a18 18 0 0 1 36 0" fill="none" stroke="#1c1c1e" stroke-width="4" stroke-linecap="round"/><rect x="9" y="31" width="9" height="13" rx="4" fill="#1c1c1e"/><rect x="46" y="31" width="9" height="13" rx="4" fill="#1c1c1e"/><path d="M50 44q0 8-10 9" fill="none" stroke="#1c1c1e" stroke-width="2.5"/><circle cx="39" cy="53" r="2.6" fill="#1c1c1e"/></svg><span class="live">LIVE</span></div>
      <div class="cxSay"><div class="who">Coach Rex <span id="cxCoachTag" class="tag"></span></div><div id="cxCoachText"></div><div id="cxCoachActs" class="acts"></div></div>
    </div>
    <div class="cxPanel" data-panel="home" hidden>
      <div class="cxCard cxStats"><div class="cxHead">Your stats</div>
        <div class="cxStatGrid"><div><b id="cxStGames">0</b><span>Games</span></div><div><b id="cxStWins">0</b><span>Wins</span></div><div><b id="cxStRate">–</b><span>Win rate</span></div><div><b id="cxStAcc">–</b><span>Best accuracy</span></div></div>
        <div class="cxStLine" id="cxStLine"></div></div>
      <button type="button" class="cxHome play" id="cxGoPlay"><span class="ic">${HOME_IC.play}</span><span><b>Play vs bot</b><small>Ten levels, from Pebble to Jarvis Max</small></span></button>
      <button type="button" class="cxHome pz" id="cxGoPz"><span class="ic">${HOME_IC.pz}</span><span><b>Puzzles</b><small id="cxGoPzSub"></small></span></button>
      <button type="button" class="cxHome rev" id="cxGoRev"><span class="ic">${HOME_IC.rev}</span><span><b>Review last game</b><small id="cxGoRevSub"></small></span></button>
      <div class="cxCard"><div class="cxHead">Board</div><div class="cxThemes">${THEMES.map(([k, n]) => `<button type="button" data-theme-pick="${k}" class="th-${k}"><i></i>${n}</button>`).join('')}</div>
        <label class="cxTog"><span>Move sounds</span><input type="checkbox" id="cxSoundOn"><i></i></label></div>
    </div>
    <div class="cxPanel" data-panel="setup" hidden>
      <div class="cxCard">
        <div class="cxHead">Opponent</div>
        <div class="cxLevelRow"><span class="av bot"></span><div><div id="cxLevelNum" class="big"></div><div id="cxLevelName" class="sb"></div></div></div>
        <input id="cxLevel" type="range" min="1" max="10" step="1" aria-label="Level">
        <div class="cxTicks"><span>Easy</span><span>Hard</span></div>
      </div>
      <div class="cxCard">
        <div class="cxHead">Play as</div>
        <div class="cxSeg"><button type="button" data-color="white"><i style="background-image:url('${PIECES.wK}')"></i>White</button><button type="button" data-color="random"><i class="rnd"></i>Random</button><button type="button" data-color="black"><i style="background-image:url('${PIECES.bK}')"></i>Black</button></div>
      </div>
      <div class="cxCard">
        <div class="cxHead">Time</div>
        <div class="cxSeg four">${TCS.map(([k, n]) => `<button type="button" data-tc="${k}">${n}</button>`).join('')}</div>
      </div>
      <div class="cxCard">
        <label class="cxTog"><span>Coach Rex comments while you play</span><input type="checkbox" id="cxCoachOn"><i></i></label>
        <label class="cxTog"><span>Rex talks out loud</span><input type="checkbox" id="cxVoiceOn"><i></i></label>
      </div>
      <button type="button" class="cxBig" id="cxPlay">Play</button>
      <button type="button" class="cxTool cxPzBtn" id="cxPuzzles"><svg viewBox="0 0 24 24"><path d="M10 3a2 2 0 0 1 4 0v1h3a1 1 0 0 1 1 1v3h1a2 2 0 0 1 0 4h-1v3a1 1 0 0 1-1 1h-3v-1a2 2 0 0 0-4 0v1H7a1 1 0 0 1-1-1v-3h1a2 2 0 0 0 0-4H6V5a1 1 0 0 1 1-1h3z"/></svg><span id="cxPzCount">Puzzles from your games</span></button>
      <button type="button" class="cxLink" id="cxHomeBack">Back to chess home</button>
    </div>
    <div class="cxPanel" data-panel="puzzle" hidden>
      <div class="cxCard"><div class="cxHead">Puzzle from your game <span id="cxPzInfo" style="float:right;text-transform:none;letter-spacing:0"></span></div><div id="cxPzTask" style="font-size:14.5px;line-height:1.45"></div></div>
      <div class="cxBtns two"><button type="button" class="cxTool" id="cxPzShow">Show answer</button><button type="button" class="cxTool" id="cxPzBack">Back</button></div>
      <button type="button" class="cxBig" id="cxPzNext" hidden>Next puzzle</button>
    </div>
    <div class="cxPanel" data-panel="play" hidden>
      <div class="cxStatus" id="cxStatus"></div>
      <div class="cxCard cxMovesCard"><div class="cxMoves" id="cxMoves"></div></div>
      <div class="cxBtns">
        <button type="button" id="cxHint" class="cxTool"><svg viewBox="0 0 24 24"><path d="M12 2a7 7 0 0 0-4 12.7V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.3A7 7 0 0 0 12 2zm-2 18h4a1 1 0 0 1 0 2h-4a1 1 0 0 1 0-2z"/></svg>Hint</button>
        <button type="button" id="cxUndo" class="cxTool"><svg viewBox="0 0 24 24"><path d="M9.5 5.5a1 1 0 0 1 0 1.4L7.4 9H14a6 6 0 0 1 0 12h-3a1 1 0 0 1 0-2h3a4 4 0 0 0 0-8H7.4l2.1 2.1a1 1 0 1 1-1.4 1.4l-3.8-3.8a1 1 0 0 1 0-1.4l3.8-3.8a1 1 0 0 1 1.4 0z"/></svg>Undo</button>
        <button type="button" id="cxFlip" class="cxTool"><svg viewBox="0 0 24 24"><path d="M7 3a1 1 0 0 1 1 1v13.6l2.3-2.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.4L6 17.6V4a1 1 0 0 1 1-1zm10 0a1 1 0 0 1 .7.3l4 4a1 1 0 0 1-1.4 1.4L18 6.4V20a1 1 0 1 1-2 0V6.4l-2.3 2.3a1 1 0 1 1-1.4-1.4l4-4A1 1 0 0 1 17 3z"/></svg>Flip</button>
        <button type="button" id="cxResign" class="cxTool danger"><svg viewBox="0 0 24 24"><path d="M5 2a1 1 0 0 1 1 1v1h12.4a1 1 0 0 1 .8 1.6L16.8 9l2.4 3.4a1 1 0 0 1-.8 1.6H6v7a1 1 0 1 1-2 0V3a1 1 0 0 1 1-1z"/></svg>Resign</button>
      </div>
    </div>
    <div class="cxPanel" data-panel="over" hidden>
      <div class="cxResult" id="cxResultCard"><div id="cxResultTitle" class="t"></div><div id="cxResultSub" class="s"></div></div>
      <button type="button" class="cxBig" id="cxReview"><svg viewBox="0 0 24 24"><path d="M10.5 3a7.5 7.5 0 0 1 6 12l4.2 4.3a1 1 0 0 1-1.4 1.4l-4.3-4.2A7.5 7.5 0 1 1 10.5 3zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z"/></svg>Game Review</button>
      <div class="cxBtns two"><button type="button" class="cxTool" id="cxRematch">Rematch</button><button type="button" class="cxTool" id="cxNew">New game</button></div>
    </div>
    <div class="cxPanel" data-panel="reviewing" hidden>
      <div class="cxCard"><div class="cxHead">Reviewing every move</div><div class="cxProgBar"><div id="cxProg"></div></div></div>
    </div>
    <div class="cxPanel" data-panel="summary" hidden>
      <div class="cxCard cxAcc">
        <div class="col"><span class="av me"></span><div class="lbl">You</div><div class="num" id="cxAccMe"></div></div>
        <div class="mid">Accuracy</div>
        <div class="col"><span class="av bot"></span><div class="lbl" id="cxBotName"></div><div class="num" id="cxAccBot"></div></div>
      </div>
      <div class="cxCard cxGraphCard"><div class="cxGraph" id="cxGraph"></div></div>
      <div class="cxCard"><div class="cxCounts" id="cxCounts"></div>
        <div class="cxCount rating"><b class="me" id="cxRateMe"></b><span class="nm">Game rating</span><b class="bot" id="cxRateBot"></b></div></div>
      <button type="button" class="cxBig" id="cxStart">Start review</button>
      <button type="button" class="cxLink" id="cxNew2">New game</button>
    </div>
    <div class="cxPanel" data-panel="step" hidden>
      <div class="cxStepTop"><span id="cxStepNo"></span><label class="cxTog small"><span>Best move</span><input type="checkbox" id="cxShowBest" checked><i></i></label></div>
      <div class="cxCard cxMovesCard"><div class="cxMoves" id="cxRevMoves"></div></div>
      <div class="cxNav">
        <button type="button" id="cxFirst" aria-label="First move">⏮</button><button type="button" id="cxPrev" aria-label="Previous move">◀</button>
        <button type="button" id="cxKey" class="wide">Next big moment</button>
        <button type="button" id="cxNext" aria-label="Next move">▶</button><button type="button" id="cxLast" aria-label="Last move">⏭</button>
      </div>
      <div class="cxBtns two"><button type="button" class="cxTool" id="cxSummary">Summary</button><button type="button" class="cxTool" id="cxNew3">New game</button></div>
    </div>
  </div>
</div>`;
}
function bind() {
  $('cxDone').onclick = close;
  $('cxLevel').oninput = levelText;
  root.querySelectorAll('[data-color]').forEach(b => b.onclick = () => { root.querySelectorAll('[data-color]').forEach(x => x.classList.toggle('on', x === b)); });
  $('cxPlay').onclick = () => startGame();
  $('cxGoPlay').onclick = setupPanel; $('cxGoPz').onclick = puzzles; $('cxGoRev').onclick = reviewLast; $('cxHomeBack').onclick = home;
  root.querySelectorAll('[data-tc]').forEach(b => b.onclick = () => { root.querySelectorAll('[data-tc]').forEach(x => x.classList.toggle('on', x === b)); });
  root.querySelectorAll('[data-theme-pick]').forEach(b => b.onclick = () => { const st = store.get(); st.settings = { ...settings(), theme: b.dataset.themePick }; store.set(st); if (S) S.settings.theme = b.dataset.themePick; setTheme(b.dataset.themePick); });
  $('cxSoundOn').onchange = () => { const st = store.get(); st.settings = { ...settings(), sound: $('cxSoundOn').checked }; store.set(st); if (S) S.settings.sound = $('cxSoundOn').checked; };
  setInterval(clockTick, 200);
  $('cxPuzzles').onclick = puzzles; $('cxPzNext').onclick = puzzles; $('cxPzShow').onclick = showAnswer; $('cxPzBack').onclick = () => { PZ = null; home(); };
  $('cxHint').onclick = hint; $('cxUndo').onclick = () => takeback(); $('cxResign').onclick = resign;
  $('cxFlip').onclick = () => { S.flip = !S.flip; buildBoard(); pieceEls.forEach(o => o.el.remove()); pieceEls = []; drawPieces(S.pos, false); marks(S.pos, S.ucis[S.ucis.length - 1]); players(); };
  $('cxReview').onclick = startReview;
  $('cxRematch').onclick = () => { const st = store.get(); startGame({ moves: [], my: S.my, level: S.level }); };
  $('cxNew').onclick = $('cxNew2').onclick = $('cxNew3').onclick = () => { R = null; root.classList.remove('reviewing'); home(); };
  $('cxStart').onclick = () => { panel('step'); goTo(-1, true); };
  $('cxSummary').onclick = () => { panel('summary'); coachSay(coachSummary(R, R.mine), { voice: false }); };
  $('cxFirst').onclick = () => step(-999); $('cxPrev').onclick = () => step(-1); $('cxNext').onclick = () => step(1); $('cxLast').onclick = () => step(999); $('cxKey').onclick = nextKey;
  $('cxShowBest').onchange = () => goTo(R.cur, false);
  bindInput();
  addEventListener('keydown', e => {
    if (!isOpen() || /^(INPUT|TEXTAREA)$/.test((e.target && e.target.tagName) || '')) return;
    if (R && ['step', 'summary'].includes(root.dataset.mode)) { if (e.key === 'ArrowRight') { e.preventDefault(); step(1); } if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); } }
  });
}
export function isOpen() { return !!root && !root.hidden; }
export function open() {
  root = $('chess'); if (!root) return;
  if (!root.dataset.built) {
    if (!document.getElementById('cxStyle')) { const st = document.createElement('style'); st.id = 'cxStyle'; st.textContent = CSS; document.head.append(st); }
    root.innerHTML = html(); root.dataset.built = '1'; root.classList.add('cxApp');
    boardEl = $('cxBoard'); squaresEl = boardEl.querySelector('.cxSquares'); piecesEl = boardEl.querySelector('.cxPieces'); arrowsEl = boardEl.querySelector('.cxArrows'); badgeEl = boardEl.querySelector('.cxBadges');
    bind();
  }
  if (window.jarvisScreens) window.jarvisScreens('chess'); root.hidden = false;
  setTheme(settings().theme); if (S && S.clock) S.clock.at = Date.now();
  if (S && (S.over || !S.preview) && root.dataset.mode && root.dataset.mode !== 'setup' && root.dataset.mode !== 'home') {
    if (root.dataset.mode === 'puzzle') { buildBoard(); pieceEls.forEach(o => o.el.remove()); pieceEls = []; drawPieces(S.pos, false); return; } buildBoard(); pieceEls.forEach(o => o.el.remove()); pieceEls = []; drawPieces(S.pos, false); if (root.dataset.mode === 'play') turn(); return; }
  const saved = store.get().game;
  if (saved && saved.moves && saved.moves.length) startGame(saved); else home();
}
export function close() {
  if (root) root.hidden = true;
  stopEngine(); // no thinking in the background
  try { speechSynthesis.cancel(); } catch {}
  if (S && !S.over) S.gen++;
}
// "Review my last game": open the app and review the last finished one.
export function reviewLast() {
  open();
  if (S && S.over) return startReview();
  const last = store.get().last;
  if (!last || !last.moves || !last.moves.length) { coachSay("We haven't finished a game yet! Play one first and I'll review it."); return; }
  S = { pos: new Position(), my: last.my, level: last.level, flip: false, settings: settings(), moves: [], ucis: [], over: true, gen: 1, result: last.result };
  for (const t of last.moves) { const m = S.pos.parse(t); if (!m) break; S.moves.push(S.pos.san(m)); S.ucis.push(t); S.pos.make(m); }
  buildBoard(); pieceEls.forEach(o => o.el.remove()); pieceEls = []; drawPieces(S.pos, false); players();
  startReview();
}
if (typeof window !== "undefined") window.jarvisChess = { open, close, isOpen, reviewLast, puzzles: openPuzzles };
