// Plants known errors in the raw attempt and checks that the validator reports each one.
// Usage: node selftest.mjs raw.json <source.txt>
import { readFileSync } from 'node:fs';
import { validate } from './validate.mjs';
const raw = readFileSync(process.argv[2], 'utf8');
const source = readFileSync(process.argv[3], 'utf8');
const base = validate(JSON.parse(raw), source).problems.map((p) => p.id + p.check);
const cases = [
  ['illegal move', 'b11', { san: 'Bd7' }, 'legal'],
  ['legal but wrong move', 'm3', { san: 'Nc3' }, 'notation'],
  ['wrong recapture', 'f7', { san: 'dxc6' }, 'notation'],
  ['invented quote', 'b9', { whyQuote: 'White prepares a strong attack.' }, 'quote'],
  ['one word changed in quote', 'b5', { whyQuote: 'White covers his pawn, and thereby threatens to win a piece by BxKt.' }, 'quote'],
  ['explanation adds a move', 'b14', { explanation: 'To support the king\'s pawn and prepare ...Bg4.' }, 'explanation'],
  ['explanation without quote', 'b13', { explanation: 'Gains space.' }, 'explanation'],
  ['parent missing', 'm4', { parent: 'zz' }, 'structure'],
  ['invented idea, no move named', 'b14', { explanation: 'Prepares a kingside attack.' }, 'explanation'],
];
let missed = 0;
for (const [name, id, patch, check] of cases) {
  const doc = JSON.parse(raw);
  Object.assign(doc.moves.find((m) => m.id === id), patch);
  const hit = validate(doc, source).problems.some((p) => p.id === id && p.check === check && !base.includes(p.id + p.check));
  if (!hit) missed++;
  console.log(`${hit ? 'caught' : 'MISSED'}  ${name}`);
}
console.log(`${cases.length - missed}/${cases.length} caught`);
