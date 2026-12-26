import type { Color } from '../domain/types';

/** ?, ?? and ?! */
const BAD_NAGS = new Set([2, 4, 6]);

const ERROR_WORD = String.raw`(?:mistake|blunder|inaccuracy|error)`;
const ADJECTIVES = String.raw`(?:(?:very|quite|really|rather|big|huge|serious|bad|terrible|common|typical|natural|obvious|slight|small|positional|tactical|strategic|known|major|minor|losing|clear)\s+)*`;
const IS = String.raw`(?:is|was|would be|['’]s)\s+(?:just\s+|simply\s+|actually\s+|already\s+|clearly\s+|really\s+)?`;
const THIS = String.raw`(?:this|it|that)(?:\s+(?:move|one|line|option|capture|retreat))?`;

/** Descriptions, which could be about another move or the opponent's, so their surroundings are checked. */
const DESCRIPTIONS: RegExp[] = [
  // "is a big inaccuracy"
  new RegExp(String.raw`(?:\b|(?=['’]))${IS}(?:an?\s+)?${ADJECTIVES}${ERROR_WORD}\b`, 'i'),
  // The whole sentence: "Mistake!", "Obvious blunder."
  new RegExp(String.raw`^(?:an?\s+)?${ADJECTIVES}${ERROR_WORD}\b(?=\s*(?:$|[,;:.!?(]|here\b|because\b|due to\b))`, 'i'),
  /^(?:a\s+)?(?:very\s+)?bad move\b/i,
  new RegExp(String.raw`(?:\b|(?=['’]))${IS}(?:a\s+)?(?:(?:very|bit|rather|quite|a)\s+)*(?:bad (?:move|idea|choice)|dubious|refuted|not a good (?:move|idea|choice)|not recommended)\b`, 'i'),
  /^not (?:a good (?:move|idea|choice)|recommended)\b/i,
];

/** Plain advice or a stated refutation of the move itself. */
const ADVICE: RegExp[] = [
  /\b(?:do not|don['’]t|would not|wouldn['’]t|can(?:no|['’])t|never) recommend\s+(?:it|this|that|playing (?:it|this)|[a-hKQRBNO])/i,
  new RegExp(String.raw`\b(?:do not|don['’]t|never) play (?:this|it)\b|\bshould be avoided\b|^avoid (?:this|it)\b`, 'i'),
  new RegExp(
    String.raw`^(?:but\s+|however,?\s+)?${THIS}\s+(?:just\s+|simply\s+|immediately\s+)?(?:is losing|loses(?=\s*(?:$|[,;:.!?]|to\b|on the spot|immediately|by force|material|(?:a|the) (?:piece|queen|rook|knight|bishop|exchange|game))))`,
    'i',
  ),
];

const SAN = /(?:\b[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|\b[a-h]x[a-h][1-8]|\b[a-h][1-8]|\bO-O(?:-O)?|\b0-0(?:-0)?)(?![a-z0-9])/g;
const bare = (san: string) => san.replace(/0/g, 'O').replace(/[+#x!?]|=[QRBN]/g, '');

/**
 * True when the author marks the move ?, ?? or ?!, or plainly advises against it.
 * Errs towards false: wrongly hiding a good line is worse than showing a doubtful one.
 */
export function isDiscouraged(node: { san: string; nags: number[]; comment?: string }, mover: Color): boolean {
  if (node.nags.some((nag) => BAD_NAGS.has(nag))) return true;
  if (!node.comment) return false;
  const own = bare(node.san);
  const opponent = mover === 'white' ? 'black' : 'white';

  // Keep "8. Rac8" and "8...Rac8" whole when splitting into sentences.
  const sentences = node.comment.replace(/\b\d+\s*\.+\s*/g, '').split(/(?<=[.!?;])\s+|\n+/);
  return sentences.some((raw) => {
    const sentence = raw.trim();
    return [...DESCRIPTIONS, ...ADVICE].some((verdict) => {
      const match = verdict.exec(sentence);
      if (!match) return false;
      const before = sentence.slice(0, match.index);
      const after = sentence.slice(match.index + match[0].length);

      // About another move: "Rac8 would be a mistake", "I don't recommend Rac8".
      const named = [...(before + match[0] + (/^\S*/.exec(after)?.[0] ?? '')).matchAll(SAN)].map((m) => bare(m[0]));
      if (named.length > 0 && !named.includes(own)) return false;
      if (/\b(?:if|unless|otherwise)\b/i.test(before)) return false;
      if (ADVICE.includes(verdict)) return true;

      // About something else: "taking back with the pawn is not recommended".
      if (before.trim() && named.length === 0 && !/\b(?:this|it|that|which|move)\b/i.test(before)) return false;
      // About the opponent: "White's last move was a mistake", "a mistake by White".
      if (new RegExp(String.raw`\b(?:${opponent}|opponents?|they|he|she)\b`, 'i').test(before)) return false;
      if (new RegExp(String.raw`^\s*(?:by|from|for|on)\s+(?:${opponent}|(?:your|the) opponent)`, 'i').test(after)) return false;
      // "a mistake to castle here", "a common mistake is ..." describe some other move.
      if (/^\s*(?:to|is|not to|if|would be)\b/i.test(after)) return false;
      // Negated or reported.
      return !/\b(?:not|never|isn['’]t|wasn['’]t|hardly|looks?|seems?|might|may|think|thought|considered|instead)\b/i.test(before);
    });
  });
}
