# Evaluation

How the default models were chosen. The scripts and data are in
[eval/](../eval/README.md).

## Method

- **Text:** the dev split, 23 Dutch paragraphs from Rijksoverheid.nl (CC0)
  and the Dutch Wikipedia (CC BY-SA 4.0), chosen for their dates, numbers,
  negations, conditions and separable verbs ([sources](../eval/data/SOURCES.md)).
  The models were chosen on this split, so the results below are not a
  held-out test.
- **Simplifying:** each paragraph to B1, scored 0–2 on four questions
  ([checklist](../eval/CHECKLIST.md)). A 0 for dates and numbers or for
  negations and conditions is a **meaning error**.
- **Phrase help:** 18 phrases in 15 sentences, 0–2 points per meaning (36 at
  most).
- **Scored by** Claude, an AI model, not by native speakers. Mostly one run per
  model, so small differences are noise.
- **Local models** ran in Chrome on an RTX 4050 Laptop GPU (6 GB).

## Results

| Model | Meaning errors (of 23, our scoring) | Phrase meanings (of 36) | Time per paragraph | Cost per paragraph |
| --- | --- | --- | --- | --- |
| **Gemma 4 31B** (cloud, default) | 0 (2 by a stricter reading, see below) | 35 | ~1.3 s | ~$0.0001 |
| Claude Haiku 5.5 (cloud) | 0 | – | ~1.9 s | ~$0.0002 |
| **Qwen3.5 4B** (local, default, 2.4 GB) | 3 and 2 (two runs) | 17 and 14 | 5.5 s | free |
| Gemma 4 E2B (local, 2.8 GB) | 4 | 17 | 6.2 s | free |
| Qwen3.5 2B (local, 1.1 GB) | 3 | 4 | 3.2 s | free |

Our checklist only counts lost numbers, negations and conditions as meaning
errors. An outside review (Codex, also an AI model) re-read some of the cloud
outputs and counted two more changes as errors: "ter verantwoording roepen"
(hold to account) became "straffen" (punish) in nl-011, and "u kunt … krijgen"
(you can get) became "u krijgt" (you get) in nl-027. By that stricter reading
Gemma 4 31B has 2 meaning errors, not 0. The checklist will get questions for
these kinds of changes (who does what, can or must, certain or possible).

**A stricter count (since 2026-12-16):** the table above misses many changes of
meaning. Later outputs were read with one question: would someone who read only
the simplified text now answer a question about it wrongly? If so, it is a
**heavy error**. The README uses this count.

| Heavy errors in 23 Dutch paragraphs | B1 | A2 |
| --- | --- | --- |
| Gemma 4 31B (OpenRouter, default) | 0 | 1 |
| GPT-6 Luna (ChatGPT plan) | 0 | 0, and 1 on the edge |
| Qwen3.5 4B (local, default) | 8, 6, 4 and 5 (four runs) | 4, and 1 on the edge |

One run each unless it says otherwise. The local B1 runs are from before the
reader asked again after a wrong number or a very short answer, which may
prevent a few of these. Qwen3.5 2B was not read this way.

**ChatGPT plan (2026-12-26):** GPT-6 Luna got its own instructions (simplifying
prompt v7) and is asked only about the clicked word. Through a real ChatGPT
account it marked all 18 clicked Dutch phrases whole and scored 35 of 36 for their
meanings, in about 1.8 s; a paragraph took about 2.5 s. Gemma, asked with a
click, marked 18 and scored 36. The new rules were written after seeing errors on
these same paragraphs. On English pages, measured through OpenRouter, Luna
made 1 heavy error at A2.

**English phrases with a ChatGPT plan (2027-01-02), through OpenRouter:** Luna
marked only 13 to 15 of the 18 English phrases whole (Gemma 16). When a word was
in its sentence twice, the question did not say which one was clicked, and it
often took a piece of a phrase ("help" for "help towards"). Both are changed
(clicked-word prompt v3), and it now marks 16 of 18 in each of three runs. A second list of 37
clicks, written before any answer to it was seen, went from 28 and 30 to 32, 33 and
34; 12 of those are words that should stay alone. It uses the same English paragraphs, so it
is a check on the rules, not on new texts. Dutch stayed at 18 of 18.

**A word that is in its sentence twice, OpenRouter (2027-01-02):** the question to
Gemma did not say which one was clicked either. Of 25 such clicks in Dutch and
English dev paragraphs, 6 got no help at all, in both of two runs. The question
now shows the clicked place: 24, 25 and 24 of 25 get help, and the whole expected
phrase went from 16 and 16 to 21, 21 and 20.

**The same with Ollama (2027-01-02, qwen3.5:4b, answers in English):** shown the
place, the small model got more phrases whole but sometimes took the words next
to the click ("at work" for the second "at" in "at work or at school"). So when
its answer is not about the clicked word, it is asked once more without the
place. On these 25 clicks and 28 new ones it marked the whole phrase 38 and 39
times instead of 32 and 33, in two runs each; 3 to 5 of the 53 clicks needed the second
question, about a second more. The model in Chrome is still asked without the
place, because that was not measured.

**Clicked words, local (2026-12-12):** the reader now asks Qwen3.5 4B only about
the clicked word, in English, and Chrome translates the answer. Over four runs
this scored 27 to 30 of 36 for Turkish meanings and marked 16 of 18 phrases whole
in the last one, where the whole-paragraph question in the table above scored 14
to 17.

**Chrome's built-in translator** (on the device): translating the whole
sentence gave 31 of 36 phrase meanings, in about 0.1 s. Translating the phrase
on its own gave only 10, because the translator does not see the sentence
("opzetten" became "to wear"). That is why the extension shows the sentence
translation next to a local model.

**A2 (cloud, 2026-12-18):** the A2 text of prompt v4 asked for sentences of at
most about 10 words, one idea each. Read strictly (would a reader now answer a
question wrongly?), Gemma 4 31B made heavy errors in 3 of 23 Dutch and 3 of 22
English paragraphs. In one, "vermoed" (suspected) was dropped. In another, "or"
between two licences became "and". In a third, a condition became an order.
Prompt v5 says that simplifying is not shortening. It asks the model to replace
hard words where they stand, to split only sentences with two or more ideas,
and to keep the parts that limit the meaning. With v5, Gemma made 1 heavy error
in each language, and sentences grew from about 8 to 9–12 words. Claude Haiku
5.5 made none with v5, run through the Claude CLI rather than OpenRouter. Each
was one run. The English set is described in [eval/README.md](../eval/README.md#english-set).

**A2 (local, 2026-12-18):** local models use simplifying prompt v6 since
2026-12-19. It is their earlier prompt v2 with the A2 text of v5; B1 and B2 are
unchanged. At A2, Qwen3.5 4B made heavy errors in 11 of 23 Dutch paragraphs
with v2, and some answers were broken fragments. With v6 it made 4, and in
English 5 instead of 10; every answer was full sentences, and no paragraph
that v2 got right went wrong. The cost: v6 leaves more hard words in place, a
few Dutch answers are close to copies, and it sometimes adds an explanation
that is not in the text ("this means that …"). English B1 with Qwen3.5 4B: 4
heavy errors in 23 paragraphs (Gemma 4 31B: 0), of the same kinds as in Dutch.
One run each, on one computer (RTX 4050).

**Names in phrase help (cloud, 2026-12-19):** a reader who clicked "Google
Workspace" got it translated word by word, with no explanation. Prompt v2 also
says to skip names, so a clicked name was often not explained at all. Phrase
prompt v3 keeps a name as written, adds a few words on what it is ("Belastingdienst
(Vergi Dairesi)"), and lists a name only when it was clicked. On 7 clicked names
(`eval/data/phrases-names-dev.jsonl`: people, government bodies, products),
Gemma 4 31B explained 3 with v2 and 7 with v3, all 7 correct. On the 15 phrase
sentences, with and without a click, v3 still found all 18 expected phrases and
listed no extra names; the meanings differed only by wording. One run each.
Local models keep v2: v3 was not measured with them. On the English phrase sentences v3
found the same phrases as v2 without a click (14 of 18) and one fewer with a
click (16 against 17): "in which case", clicked on "in", which appears three
times in that sentence. Asked four times each, v2 found it 3 times and v3 once;
that may be noise or a small cost of the new rule.

English help on English pages adds a rule to the phrase prompt: no translation,
plain English words. On the English phrase sentences (Gemma 4 31B, B1, one run)
no answer explained a phrase with itself; meanings scored 25 of 36 without a
click and 29 of 36 with one. The points lost are mostly phrases built from easy
words that were not marked ("in which case", "go out to work"), as with
Turkish help; "as long as" and "provided" became a plain "if".

**Tried and left out:** Mistral Small 3.2 and Gemini 3.1 Flash Lite (cloud,
meaning errors); Qwen3 4B (local, simplified little and changed digits);
Ministral 3 3B (local, garbled output with WebLLM 0.2.89).

## Limits of this evaluation

- **Small:** 23 paragraphs and 15 sentences, mostly one run per model.
- **Scored by AI:** Claude chose and scored the outputs; an outside AI review
  disagreed with some scores. No native speaker has scored them yet.
- **Written on the same texts:** the instructions for the models were improved
  after reading their errors on these paragraphs, so new texts will do worse.
- **Not a clean test:** the 8 paragraphs of the test split are kept out of
  prompt work, but 6 of them come from the same articles as dev paragraphs
  (nl-004, nl-009, nl-012, nl-016, nl-023, nl-026). They share topic and
  words with the dev split, so a test result is weaker evidence than it looks.
  On the test split Gemma 4 31B also turned a possibility into a fact twice
  (nl-009, nl-026). A new test set split by article is planned.
- **Mostly B1 and Turkish:** A2 was measured once per model (above).
  B2 has no scores; English help was scored once, on English pages only.
- **Not the full product:** each paragraph and sentence was sent on its own,
  without the clicked position or the rest of the page.

## Meaning errors that were caught

The automatic checks in `eval/checks.ts` miss most of these; this is why every
paragraph has an **Original** button.

**A condition became a fact** (nl-008, Rijksoverheid.nl, CC0):

> Energieleveranciers **die al over de benodigde meetgegevens en administratie
> beschikken**, kunnen vanaf 1 januari 2027 de dubbele energiebelasting
> voorkomen. *(Suppliers that already have the data can prevent double tax.)*

| Model | Output (first sentence) | |
| --- | --- | --- |
| Claude Haiku 5.5 | Energieleveranciers die al de meetgegevens en de administratie hebben, kunnen … | kept |
| Gemini 3.1 Flash Lite | Energieleveranciers hebben al de juiste gegevens en administratie. | **error**: now every supplier has the data |

**Half of a rule went missing** (nl-022, from the Dutch Wikipedia article
[OV-chipkaart](https://nl.wikipedia.org/w/index.php?oldid=72323706), CC BY-SA
4.0; the outputs are adaptations under the same license):

> Wordt minder dan 35 minuten na het uitchecken **op hetzelfde station** weer
> ingecheckt, dan geldt dat als een overstap … *(Checking in again within 35
> minutes at the same station counts as a transfer.)*

| Model | Output | |
| --- | --- | --- |
| Gemma 4 31B | Checkt u binnen 35 minuten na het uitchecken weer in op hetzelfde station? Dan is dat een overstap. | kept |
| Mistral Small 3.2 | Check je binnen 35 minuten weer in? Dan is dat een overstap. | **error**: any station now counts |
| Qwen3.5 4B (local) | Wordt minder dan 35 minuten later ingecheckt, dan is het een overstap. | **error**, in both runs |

**The opposite meaning** (nl-006, Rijksoverheid.nl, CC0):

> Vanaf 1 januari 2027 kunnen energieleveranciers dubbele energiebelasting bij
> huishoudens met een thuisbatterij **voorkomen**. *(… can prevent double tax.)*

| Model | Output (first sentence) | |
| --- | --- | --- |
| Gemma 4 31B | Vanaf 1 januari 2027 kunnen energieleveranciers dubbele energiebelasting voorkomen voor huishoudens met een thuisbatterij. | kept |
| Gemma 4 E2B (local) | Vanaf 1 januari 2027 kan energieverlener dubbele energiebelasting maken. | **error**: "prevent" became "make" |
