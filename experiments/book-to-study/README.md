# Book to study: feasibility experiment

**Result: promising, with checks and a human review.** Every extracted move was legal and every quote real. The errors were ones a legality check can't see: main-line order, and sentences that go beyond their quote.

## Source
Edward Lasker, *Chess Strategy* (1915), [Project Gutenberg #5614](https://www.gutenberg.org/ebooks/5614), Ruy Lopez section (about 1,760 words). The file's header allows free use in the US but never says "public domain"; the 1915 date is what makes it so there.

## Numbers (one passage, one attempt, 122 moves)
Claude Opus 5.6 extracted the moves before the validator existed. The raw attempt was never edited.

| Check | Result |
|---|---|
| Illegal moves, or SAN disagreeing with the printed notation | 0 of 122 |
| Notation with two legal readings | 1 (`P-B4`, resolved as c5) |
| Marked unclear and left out of the PGN | 4 |
| Quotes not in the source | 0 of 168 |
| Missed moves that could be placed on the board | 0 found |
| Added moves | 0 invented; 2 were inferred from words |
| Explanations naming a move absent from their quote | 2 of 46 (dropped from the PGN) |
| Explanations with a claim beyond their quote, found by hand | 7 more of 46 (supported elsewhere in the passage; **still in the PGN**) |
| Wrong main-line order, found by hand | 3 places, e.g. 4.Bxc6 before the "more usual" 4.Ba4 |

- **Not a blind test.** The same model extracted the moves and did the manual check, so the zeros are optimistic.
- Two plans without opponent replies were left out unflagged.
- The validator's first run gave 4 false errors by misreading `QKt`. I fixed the validator, not the data.
- `selftest.mjs` plants 9 errors and 8 are caught. An invented idea that names no move gets through.

**Old notation:** `P-Q4` means d4 or d5 depending on who moves, so it is harder to read than modern algebraic, but it gives a second check on each move.

## Files
`raw-attempt.packed.json` stores quotes as positions, so the book's text stays out of the repo. To rerun with the Gutenberg text as `book.txt`:

```
node quotes.mjs unpack raw-attempt.packed.json book.txt raw.json
node validate.mjs raw.json book.txt out.pgn report.json
node selftest.mjs raw.json book.txt
```

## Recommended design
**Start with a local command-line converter that writes a PGN.**

- **Why not in the browser:** the SDK allows it with `dangerouslyAllowBrowser`, but Anthropic's docs advise against it. Any script on the page could steal the key. If added later, use a short-lived key held in memory only.
- **API call:** `@anthropic-ai/sdk`, `claude-opus-5-6`, `messages.stream()` with `output_config.format`. Recursive schemas aren't supported, so use a flat move list with parent ids.
- **Stop reasons:** parse only on `end_turn`. On `schema_enforcement_failed` (billed), discard and resend once, then split the chunk. On `max_tokens`, split. On `refusal`, discard and list those pages as unconverted.
- **Chunks:** about 8 pages plus 1 overlapping. Send the open lines (id, moves, FEN) with each chunk to keep the tree connected.
- **Diagrams and figurines:** PDF pages reach Claude as image plus text. Check each diagram against the computed position. Figurine fonts often extract as wrong letters, so build a symbol map per book. Scans need OCR first.
- **Comments:** show the author's quoted words, not a paraphrase. Add a field for the author's preferred move.
- **Review:** show unclear and failed items beside the page; never fix them silently.
- **Privacy:** output stays on the learner's computer and is never published. Pages do go to Anthropic, which keeps data for 30 days with this model.

## Cost for 200 pages: roughly $11-21
Estimated, not measured, at $4 input and $20 output per million tokens.

- **Input, 0.8-1.1M tokens ($3-5):** 3,100-4,600 per PDF page, 25 overlapping chunks, 4,000 extra per chunk.
- **Output, 0.4-0.8M ($8-16):** 350 words a page at this passage's density (about 10,000 tokens per 1,760 words), doubled at the top end for thinking.

Retries add to this. The Batches API halves it.

## Needed from you
1. A PDF, EPUB or text copy, without copy protection, of a book you own. One chapter is enough.
2. An Anthropic API key with a spend limit, and approval for a small paid test.
3. Agreement to start with the command line.
