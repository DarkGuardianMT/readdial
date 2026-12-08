# Quality checklist for simplified paragraphs

Every simplified paragraph is scored on four questions. Each question gets
**0, 1 or 2 points**, so a paragraph scores 0–8. Questions 3 and 4 protect the
meaning; a 0 on either of them is a **meaning error**, whatever the total.

The eval script fills in what it can check automatically (marked *auto*).
A human reviewer, who reads Dutch, fills in the rest and confirms the automatic
hints.

## 1. Is the text easier? (human, with *auto* hints)

Does the output read at roughly the requested level (A2, B1 or B2)?

| Points | Meaning |
| --- | --- |
| 2 | Clearly easier: shorter sentences, common words, hard words replaced or explained. |
| 1 | Somewhat easier, but hard sentences or words remain. |
| 0 | Not easier, or harder than the original. |

*Auto hints:* average sentence length and average word length, before and after.

## 2. Is the Dutch natural? (human)

Would a native speaker accept it as normal Dutch?

| Points | Meaning |
| --- | --- |
| 2 | Natural and correct. |
| 1 | Understandable, but with awkward phrasing or small errors. |
| 0 | Unnatural, ungrammatical, or partly not in Dutch. |

*Auto hint:* a warning when the output does not look like Dutch.

## 3. Are dates and numbers kept? (*auto*, confirmed by a human)

| Points | Meaning |
| --- | --- |
| 2 | Every date, number and amount from the original is still there and still means the same thing. |
| 1 | A detail was dropped, but nothing became wrong (for example "€ 93 miljoen" became "veel geld"). |
| 0 | A date, number or amount changed or was attached to the wrong thing. **Meaning error.** |

*Auto check:* the numbers in the original and in the output are compared.
Written-out numbers ("vijftien") and changed formats ("03.00 uur" → "3 uur
's nachts") need a human look.

## 4. Did a negation or condition change? (*auto* hint, decided by a human)

| Points | Meaning |
| --- | --- |
| 2 | Every negation (niet, geen, nooit, niemand, niets) and condition (als, tenzij, indien, mits, "Heeft u …? Dan …") keeps its meaning. |
| 1 | The meaning is kept but weakened or made less precise (for example "alleen als" became "als"). |
| 0 | A negation was lost or added, or a condition was dropped, reversed or turned into a fact. **Meaning error.** |

*Auto hint:* counts of negation and condition words before and after. A
different count is not always an error (a simpler sentence may say "geen"
instead of "niet een"), so a human decides.

## Examples

Original (Rijksoverheid.nl, motorcycle licence Q&A, shortened):

> Heeft u al een rijbewijs lichte motor (A1)? Dan mag u vanaf 19 jaar rijles
> nemen op een middelzware motor. U hoeft niet opnieuw theorie-examen te doen.

| Output | Q3 | Q4 | Why |
| --- | --- | --- | --- |
| Heeft u al rijbewijs A1? Dan mag u vanaf 19 jaar lessen op een zwaardere motor. U hoeft geen nieuw theorie-examen te doen. | 2 | 2 | Age kept; condition and negation kept. |
| U mag vanaf 19 jaar rijles nemen op een zwaardere motor. U hoeft geen theorie-examen te doen. | 2 | 0 | The condition "if you already have A1" was dropped: now it sounds true for everyone. |
| Heeft u rijbewijs A1? Dan mag u vanaf 18 jaar rijles nemen. | 0 | 1 | 19 became 18; the sentence about the theory exam is gone. |
