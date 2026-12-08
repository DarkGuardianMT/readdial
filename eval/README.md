# Evaluation

A small, fixed set of real Dutch paragraphs to measure how well a prompt and a
model simplify text. Every prompt change and every model is run on the same
paragraphs, so results can be compared.

## Data

| File | Use |
| --- | --- |
| `data/dev.jsonl` | Development set. Look at these results while improving the prompt. |
| `data/test.jsonl` | Held-out test set. **Never used while writing or tuning prompts.** Run it only to report a final result for a prompt version. |
| `data/SOURCES.md` | Where every paragraph comes from and under which license. |

Each line of a `.jsonl` file is one paragraph:

```json
{
  "id": "nl-001",
  "text": "Heeft u al een rijbewijs lichte motor (A1)? Dan mag u vanaf 19 jaar …",
  "source_url": "https://www.rijksoverheid.nl/…",
  "source": "Rijksoverheid.nl",
  "license": "CC0-1.0",
  "retrieved": "2026-12-08",
  "tags": ["number", "condition", "negation"]
}
```

Tags mark what makes a paragraph risky to simplify:

| Tag | Meaning |
| --- | --- |
| `number` | Numbers or amounts of money |
| `date` | Dates, years or times |
| `negation` | niet, geen, nooit, niemand, niets |
| `condition` | als, tenzij, indien, mits, or a "Heeft u …? Dan …" construction |
| `separable-verb` | A separable verb, e.g. *hangt … af*, *trekt … uit* |
| `quote` | A quoted statement |

## Licenses

The code in this repository is MIT. **The paragraphs in `data/` are not**: each
keeps the license of its source (CC0 1.0 for Rijksoverheid.nl, CC BY-SA 4.0 for
Wikipedia). See `data/SOURCES.md` for attribution. Wikipedia paragraphs link to
a fixed revision (`oldid`), so the source text does not change under us.
Use of Rijksoverheid.nl text does not mean the Dutch government endorses
ReadDial.

## Scoring

See [CHECKLIST.md](CHECKLIST.md): four questions, 0–2 points each. A 0 on
"dates and numbers kept" or "negation or condition changed" counts as a
meaning error.

## Running

Added in the next step (`npm run eval`). Reports are written outside the
repository, to `../reports/`.
