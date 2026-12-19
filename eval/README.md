# Evaluation

A small, fixed set of real Dutch paragraphs to measure how well a prompt and a
model simplify text, and an English set built the same way (see
[English set](#english-set)). Every prompt change and every model is run on the same
paragraphs, so results can be compared.

## Data

| File | Use |
| --- | --- |
| `data/dev.jsonl` | Development set. Look at these results while improving the prompt. |
| `data/test.jsonl` | Held-out test set. **Never used while writing or tuning prompts.** Run it only to report a final result for a prompt version. Six of its eight paragraphs come from the same articles as dev paragraphs (see [SOURCES.md](data/SOURCES.md)); a new set split by article is planned. |
| `data/phrases-names-dev.jsonl` | 7 sentences with names (people, government bodies, products), to click: a name is kept and explained, not translated. |
| `data/en-dev.jsonl`, `data/en-test.jsonl`, `data/en-phrases-dev.jsonl` | The English set: same roles, ids `en-001…`. |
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
| `condition` | als, tenzij, indien, mits, or a "Heeft u …? Dan …" construction; in English if, unless, as long as, provided, except if |
| `separable-verb` | A separable verb, e.g. *hangt … af*, *trekt … uit* |
| `phrasal-verb` | English only: a phrasal verb or fixed expression, e.g. *crack down on*, *build up*, *be yet to* |
| `uncertainty` | English only so far: might, may, could, allegedly, expected to |
| `quote` | A quoted statement |

## Licenses

The code in this repository is MIT. **The paragraphs in `data/` are not**: each
keeps the license of its source (CC0 1.0 for Rijksoverheid.nl, CC BY-SA 4.0 for
Wikipedia; for the English set, Open Government Licence v3.0 for GOV.UK and
CC BY 4.0 for Wikinews). See `data/SOURCES.md` for attribution. Wikipedia and
Wikinews paragraphs link to a fixed revision (`oldid`), so the source text
does not change under us. Use of Rijksoverheid.nl or GOV.UK text does not mean
the Dutch or UK government endorses ReadDial.

## Scoring

See [CHECKLIST.md](CHECKLIST.md): four questions, 0–2 points each. A 0 on
"dates and numbers kept" or "negation or condition changed" counts as a
meaning error.

## Running

1. Copy `.env.example` to `.env` in the repository root and fill in
   `OPENROUTER_API_KEY` and `READDIAL_MODEL`. Git ignores `.env`; the key
   never leaves your machine except in requests to OpenRouter.
2. Run the dev split:

   ```sh
   npm run eval -- --split dev
   ```

The script simplifies each paragraph with the same prompt, provider and
spending guard code as the extension (`src/lib/simplify/`), runs the
automatic checks from `checks.ts`, and writes two files outside the
repository, to `../reports/`:

- `YYYY-MM-DD-prompt-v1-dev-B1.md`: the report, with an automatic summary, a
  table to fill in by hand and every original next to its simplified version.
- The same name with `.json`: the raw results, for comparing runs later.

Useful options (`npm run eval -- --help` lists them all):

| Option | Meaning |
| --- | --- |
| `--level A2` | Target level (default B1) |
| `--model <id>` | Model to use instead of `READDIAL_MODEL` |
| `--prompt v1` | Prompt version |
| `--ids nl-001,nl-005` / `--limit 3` | Run only some paragraphs |
| `--budget 0.50` | Stop once this run has cost this much (default $0.50) |
| `--dry-run` | No model and no key: echo the paragraphs back to test the pipeline |
| `--split test --final` | The held-out test split; refused without `--final` |
| `--language en` | The English set (see [English set](#english-set)) |

Free models on OpenRouter have rate limits. The script runs one paragraph at
a time and waits and retries when it is told to slow down.

## Phrase help

`data/phrases-dev.jsonl` holds 15 sentences for the phrase help prompt
(`src/lib/phrases/`). Each one is quoted word for word from a dev paragraph
(`source_id`) and lists the phrases a B1 reader needs explained, with a short
Turkish meaning: separable verbs (split, joined or with "te") and fixed
expressions. 18 expected phrases in all.

```sh
npm run eval:phrases
npm run eval:phrases -- --model vendor/model-name --help-language en
npm run eval:phrases -- --click                # click the first word of each expected phrase
npm run eval:phrases -- --set names --click    # the names set
```

The report goes to `../reports/YYYY-MM-DD-phrases-v1-B1-tr-<model>.md`. The
automatic check is whether the model sent a usable phrase list and marked
every expected phrase with all its words ("hangt" and "af"). Whether each
meaning is right is scored by hand: 2 right, 1 roughly right or vague, 0 wrong,
missing or in the wrong language. `--dry-run` answers with the expected
phrases, to test the pipeline without a model; `--budget` defaults to $0.10.

## Local models

Local models need a browser with WebGPU, so a page in the extension runs them
(`eval/page/`). Only this build contains it:

```sh
npm run build:eval
```

1. Reload the extension on `chrome://extensions` and copy its ID.
2. Close the side panel and open `chrome-extension://<ID>/eval.html` in a tab.
3. Pick the models and click **Run**. Models that are not on the device yet are
   downloaded first.
   Every model answers the dev paragraphs and the phrase sentences once.
4. Click **Save results**, then write the reports from the saved file:

   ```sh
   npm run eval -- --from-json path/to/readdial-local-eval.json
   ```

Each model gets the same two reports as a cloud model, with `local-` in the
name, plus the graphics card, load times and speed. The page only knows the
dev data.

The page can also try Chrome's built-in Translator (Chrome 138 or newer) as the
source of the meanings. It translates the expected phrases and the phrases each
model found in this run, and gets its own report (`…-chrome-translator.md`).
The extension uses it for whole sentences, next to a local model.

**Keep rule sentences as they are** is an experiment for the default local
model: code keeps the sentences that carry a rule ("als u …", "hoeft niet",
"maximaal"; `keep-rules.ts`) and the model simplifies only the rest. The page
runs it next to plain simplifying, three times at B1 and once at A2; the saved
file becomes `…-keep-rules-v2-dev.md` with the same `--from-json` command.
The reader does not use it.

To measure another model, add it to `CANDIDATE_MODELS` in
`src/lib/local/models.ts`. Candidates are only in the eval build; delete their
downloads with **Remove** on the page when you are done. Run `npm run build`
afterwards to get the normal extension back.

## English set

English is planned as a second reading language. Its set mirrors the Dutch
one and lives next to it:

- `data/en-dev.jsonl` (23 paragraphs) and `data/en-test.jsonl` (8): GOV.UK
  guides and press releases, English Wikinews and English Wikipedia, chosen
  for conditions, negations, uncertainty and numbers, where meaning errors
  happen. Unlike the Dutch set, no test paragraph shares a page with a dev
  paragraph.
- `data/en-phrases-dev.jsonl`: 15 sentences quoted from English dev
  paragraphs with 18 expected phrases, mostly phrasal verbs and fixed
  expressions (*crack down on*, *fall short of*, *take … to court*,
  *in which case*), each with a short Turkish meaning.

`loadSplit(split, 'en')` and `loadPhraseItems('en')` in `data.ts` read them,
and `tests/eval-data.test.ts` checks them. The Node runners take
`--language en`:

```sh
npm run eval -- --language en --split dev --level B1
npm run eval:phrases -- --language en
```

Their reports start with `en-` (`YYYY-MM-DD-en-prompt-v4-dev-B1-<model>.md`,
`YYYY-MM-DD-en-phrases-v2-B1-tr-<model>.md`), so they do not mix with the
Dutch ones. The automatic checks use English word lists (negations,
conditions, uncertainty, number words, a comma as thousands separator); the
"meaning words lost" lists are not measured for false alarms in English. The
eval page (local models) still uses only the Dutch files.

The English prompts are the same versions as the Dutch ones, with English
words and examples for rule 4 and a phrasal-verb rule for phrase help
(`src/lib/simplify/prompts.ts`, `src/lib/phrases/prompts.ts`). English is not
a reading language in the extension yet.
