# Evaluation

How the default models were chosen. The scripts and data are in
[eval/](../eval/README.md).

## Method

- **Text:** 23 Dutch paragraphs from Rijksoverheid.nl (CC0) and the Dutch
  Wikipedia (CC BY-SA 4.0), chosen for their dates, numbers, negations,
  conditions and separable verbs ([sources](../eval/data/SOURCES.md)).
- **Simplifying:** each paragraph to B1, scored 0–2 on four questions
  ([checklist](../eval/CHECKLIST.md)). A 0 for dates and numbers or for
  negations and conditions is a **meaning error**.
- **Phrase help:** 18 phrases in 15 sentences, 0–2 points per meaning (36 at
  most).
- **Scored by** Claude, an AI model, not by native speakers. Mostly one run per
  model, so small differences are noise.
- **Local models** ran in Chrome on an RTX 4050 Laptop GPU (6 GB).

## Results

| Model | Meaning errors (of 23) | Phrase meanings (of 36) | Time per paragraph | Cost per paragraph |
| --- | --- | --- | --- | --- |
| **Gemma 4 31B** (cloud, default) | 0 | 35 | ~1.3 s | ~$0.0001 |
| Claude Haiku 5.5 (cloud) | 0 | – | ~1.9 s | ~$0.0002 |
| **Qwen3.5 4B** (local, default, 2.4 GB) | 3 and 2 (two runs) | 17 and 14 | 5.5 s | free |
| Gemma 4 E2B (local, 2.8 GB) | 4 | 17 | 6.2 s | free |
| Qwen3.5 2B (local, 1.1 GB) | 3 | 4 | 3.2 s | free |

**Chrome's built-in translator** (on the device): translating the whole
sentence gave 31 of 36 phrase meanings, in about 0.1 s. Translating the phrase
on its own gave only 10, because the translator does not see the sentence
("opzetten" became "to wear"). That is why the extension shows the sentence
translation next to a local model.

**Tried and left out:** Mistral Small 3.2 and Gemini 3.1 Flash Lite (cloud,
meaning errors); Qwen3 4B (local, simplified little and changed digits);
Ministral 3 3B (local, garbled output with WebLLM 0.2.89).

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
