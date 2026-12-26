// Keeps book text out of the repo: swaps each quote for its [start, length] in the source, and back.
// Usage: node quotes.mjs pack|unpack <in.json> <source.txt> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';
const [, , mode, input, sourcePath, output] = process.argv;
const source = readFileSync(sourcePath, 'utf8').replace(/\s+/g, ' ').trim();
const text = readFileSync(input, 'utf8');
const result = mode === 'pack'
  ? text.replace(/"(moveQuote|whyQuote)":("(?:[^"\\]|\\.)*")/g, (_, key, value) => {
      const quote = JSON.parse(value);
      const at = source.indexOf(quote);
      if (at < 0) throw new Error(`Not in source, cannot pack: ${quote}`);
      return `"${key}":[${at},${quote.length}]`;
    })
  : text.replace(/"(moveQuote|whyQuote)":\[(\d+),(\d+)\]/g, (_, key, at, len) =>
      `"${key}":${JSON.stringify(source.slice(+at, +at + +len))}`);
writeFileSync(output, result);
