export type Channel = 'TRANSFER' | 'CASH' | 'POS' | 'OTHER';

export type NarrationParts = {
  /** The payer's name as the bank wrote it, or null when the narration doesn't say. */
  sender: string | null;
  /** What's left once the bank's boilerplate and the sender are removed. */
  rest: string;
  channel: Channel;
};

type Pattern = { re: RegExp; channel: Channel; hasSender: boolean };

// Narration shapes Nigerian banks use for incoming money. Order matters: the first match wins.
const PATTERNS: Pattern[] = [
  { re: /^NIP TRANSFER FROM (.+?) \/ ?(.*)$/, channel: 'TRANSFER', hasSender: true },
  { re: /^(?:MOB )?TRF FROM (.+?) (?:\/|-) ?(.*)$/, channel: 'TRANSFER', hasSender: true },
  { re: /^NIP\/([^/]+)\/(.*)$/, channel: 'TRANSFER', hasSender: true },
  { re: /^TRANSFER FROM (.+?) TO (.*)$/, channel: 'TRANSFER', hasSender: true },
  { re: /^CASH DEPOSIT BY (.+?) FOR (.*)$/, channel: 'CASH', hasSender: true },
  { re: /^CASH DEP(?:OSIT)?\b\s*(.*)$/, channel: 'CASH', hasSender: false },
];

/** Splits a statement narration into sender, the rest, and how the money arrived. Pure; no I/O. */
export function readNarration(narration: string): NarrationParts {
  const text = narration.trim().replace(/\s+/g, ' ').toUpperCase();
  for (const { re, channel, hasSender } of PATTERNS) {
    const match = re.exec(text);
    if (!match) continue;
    return hasSender
      ? { sender: match[1]!.trim(), rest: (match[2] ?? '').trim(), channel }
      : { sender: null, rest: (match[1] ?? '').trim(), channel };
  }
  return { sender: null, rest: text, channel: /\bPOS\b/.test(text) ? 'POS' : 'OTHER' };
}
