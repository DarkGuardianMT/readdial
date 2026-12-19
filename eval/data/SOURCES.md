# Sources and licenses of the evaluation data

The files `dev.jsonl` and `test.jsonl` contain 31 Dutch paragraphs copied
word for word from the sources below. Nothing was changed, shortened or
translated. All texts were retrieved on 2026-12-08 and checked against the
source on that day. The English set is described [at the end](#english-set).

**These paragraphs are not covered by the repository's MIT license.** Each
paragraph keeps the license of its source, as listed here and in the `license`
field of every line.

The phrase help set (`phrases-dev.jsonl`) quotes single sentences from the
dev paragraphs below; each entry names its paragraph (`source_id`) and
carries the same source and license.

The names set (`phrases-names-dev.jsonl`) quotes four sentences the same way
(n-01 to n-04). Three short sentences (n-05 to n-07) were written for
ReadDial and are dedicated to the public domain under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The product
names in them belong to their owners; ReadDial is not affiliated with them.

## Rijksoverheid.nl — CC0 1.0

Texts from [Rijksoverheid.nl](https://www.rijksoverheid.nl/), the website of
the Dutch central government, are dedicated to the public domain under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (see
[Rijksoverheid.nl copyright](https://www.rijksoverheid.nl/copyright)). None
of the pages used is marked as copyrighted. No images were taken.

ReadDial is not affiliated with the Dutch government. Use of these texts does
not mean that the Rijksoverheid endorses ReadDial.

| ID | Split | Page |
| --- | --- | --- |
| nl-001 | dev | [Kabinet wil eergerelateerd geweld zwaarder bestraffen](https://www.rijksoverheid.nl/actueel/nieuws/2026/12/08/kabinet-wil-eergerelateerd-geweld-zwaarder-bestraffen) (news, 2026-12-08) |
| nl-002 | dev | [Kabinet en onderwijspartijen maken afspraken over AI en technologie op school](https://www.rijksoverheid.nl/actueel/nieuws/2026/12/07/kabinet-en-onderwijspartijen-maken-afspraken-over-ai-en-technologie-op-school) (news, 2026-12-07) |
| nl-003, nl-004 | dev, test | [Gemeenten krijgen tijdelijke aanvulling op budget voor inburgering](https://www.rijksoverheid.nl/actueel/nieuws/2026/12/07/gemeenten-krijgen-tijdelijke-aanvulling-op-budget-voor-inburgering) (news, 2026-12-07) |
| nl-005 | dev | [Bijdrage van € 350 miljoen voor Oekraïne](https://www.rijksoverheid.nl/actueel/nieuws/2026/12/07/bijdrage-van-euro-350-miljoen-voor-oekraine) (news, 2026-12-07) |
| nl-006, nl-007, nl-008 | dev | [Dubbele belasting thuisbatterijen te voorkomen vanaf 2027](https://www.rijksoverheid.nl/actueel/nieuws/2026/12/07/dubbele-belasting-thuisbatterijen-te-voorkomen-vanaf-2027) (news, 2026-12-07) |
| nl-009, nl-010 | test, dev | [Voldoende elektriciteit voor laadpalen langs de snelweg gegarandeerd](https://www.rijksoverheid.nl/actueel/nieuws/2026/12/07/voldoende-elektriciteit-voor-laadpalen-langs-de-snelweg-gegarandeerd) (news, 2026-12-07) |
| nl-011, nl-012 | dev, test | [Sjoerdsma: meer steun om hulpverleners in oorlog te beschermen](https://www.rijksoverheid.nl/actueel/nieuws/2026/12/07/sjoerdsma-meer-steun-om-hulpverleners-in-oorlog-te-beschermen) (news, 2026-12-07) |
| nl-013 | dev | [Mbo, werkgevers en ministerie bereiken akkoord over opleiden voor talent van de toekomst](https://www.rijksoverheid.nl/actueel/nieuws/2026/12/07/mbo-werkgevers-en-ministerie-bereiken-akkoord-over-opleiden-voor-talent-van-de-toekomst) (news, 2026-12-07) |
| nl-014 | dev | [Nederland versterkt positie als koploper in agrifoodinnovatie](https://www.rijksoverheid.nl/actueel/nieuws/2026/12/07/nederland-versterkt-positie-als-koploper-in-agrifoodinnovatie) (news, 2026-12-07) |
| nl-027 | dev | [Wanneer heb ik recht op de inkomensafhankelijke combinatiekorting?](https://www.rijksoverheid.nl/themas/belastingen-uitkeringen-en-toeslagen/kinderbijslag/vraag-en-antwoord/inkomstenbelasting/recht-op-inkomensafhankelijke-combinatiekorting) (Q&A) |
| nl-028 | dev | [Welk rijbewijs heb ik nodig voor een brommer, scooter, speedpedelec, snorfiets of brommobiel?](https://www.rijksoverheid.nl/themas/verkeer-en-vervoer/rijbewijs/vraag-en-antwoord/rijbewijs/voor-welke-soorten-bromfietsen-heb-ik-een-bromfietsrijbewijs-brommerrijbewijs-nodig) (Q&A) |
| nl-029 | dev | [Hoe oud moet ik zijn voor rijles en rijexamen motor?](https://www.rijksoverheid.nl/themas/verkeer-en-vervoer/rijbewijs/vraag-en-antwoord/rijbewijs/wanneer-mag-ik-rijles-nemen-en-rijexamen-doen-voor-mijn-motorrijbewijs) (Q&A) |
| nl-030 | test | [Hoe oud moet ik zijn voor ik rijles mag nemen en rijexamen mag doen voor mijn autorijbewijs?](https://www.rijksoverheid.nl/themas/verkeer-en-vervoer/rijbewijs/vraag-en-antwoord/rijbewijs/wanneer-mag-ik-rijles-nemen-en-rijexamen-doen-voor-mijn-autorijbewijs) (Q&A) |
| nl-031 | test | [Welke rijbewijzen (rijbewijscategorieën) zijn er?](https://www.rijksoverheid.nl/themas/verkeer-en-vervoer/rijbewijs/vraag-en-antwoord/rijbewijs/welke-rijbewijscategorieen-zijn-er) (Q&A) |

## Dutch Wikipedia — CC BY-SA 4.0

Texts from the [Dutch Wikipedia](https://nl.wikipedia.org/) are by Wikipedia
contributors and licensed under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Each link
points to the exact revision the paragraph was copied from; the list of
authors is in that article's history. The paragraphs are unchanged. If you
share these paragraphs, or material adapted from them, you must keep the
attribution and the CC BY-SA 4.0 license.

| ID | Split | Article | Revision |
| --- | --- | --- | --- |
| nl-015 | dev | Elfstedentocht | [72325233](https://nl.wikipedia.org/w/index.php?oldid=72325233) |
| nl-016, nl-017 | test, dev | Watersnood van 1953 | [72277249](https://nl.wikipedia.org/w/index.php?oldid=72277249) |
| nl-018 | dev | Deltawerken | [72206627](https://nl.wikipedia.org/w/index.php?oldid=72206627) |
| nl-019 | dev | Afsluitdijk | [72015930](https://nl.wikipedia.org/w/index.php?oldid=72015930) |
| nl-020, nl-021 | dev | Zomertijd | [72117388](https://nl.wikipedia.org/w/index.php?oldid=72117388) |
| nl-022, nl-023 | dev, test | OV-chipkaart | [72323706](https://nl.wikipedia.org/w/index.php?oldid=72323706) |
| nl-024 | dev | Sinterklaas | [72364284](https://nl.wikipedia.org/w/index.php?oldid=72364284) |
| nl-025, nl-026 | dev, test | Statiegeld | [72235235](https://nl.wikipedia.org/w/index.php?oldid=72235235) |

# English set

The files `en-dev.jsonl` (23 paragraphs) and `en-test.jsonl` (8 paragraphs)
contain English paragraphs copied word for word from the sources below, all
retrieved and checked against the source on 2026-12-18. Nothing was changed,
shortened or translated; Wikipedia footnote markers such as "[1]" are left
out. A script fetched each page and copied the paragraph that starts with the
chosen words, so no text was typed by hand.

Unlike the Dutch set, no test paragraph comes from a page that a dev paragraph
comes from.

The phrase help set (`en-phrases-dev.jsonl`) quotes single sentences from the
English dev paragraphs; each entry names its paragraph (`source_id`) and
carries the same source and license.

**These paragraphs are not covered by the repository's MIT license.** Each
keeps the license of its source, as listed here and in the `license` field of
every line.

## GOV.UK — Open Government Licence v3.0

Contains public sector information licensed under the
[Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
Every page used says at its foot: "All content is available under the Open
Government Licence v3.0, except where otherwise stated"; none of the
paragraphs used is marked otherwise (see
[GOV.UK terms and conditions](https://www.gov.uk/help/terms-conditions)). No
images or logos were taken.

ReadDial is not affiliated with the UK government. Use of these texts does not
mean that the UK government or any department endorses ReadDial. GOV.UK pages
change over time and keep no fixed revisions; the paragraphs are as they were
on 2026-12-18.

| ID | Split | Page |
| --- | --- | --- |
| en-001 | dev | [Jury service: Ask to change the date or be excused](https://www.gov.uk/jury-service/delaying-or-being-excused-from-jury-service) (guide) |
| en-002, en-003 | dev | [Child Benefit: Who can get Child Benefit](https://www.gov.uk/child-benefit/eligibility) (guide) |
| en-004, en-005 | dev | [Tenancy deposit protection](https://www.gov.uk/tenancy-deposit-protection) (guide) |
| en-006 | dev | [Driving eyesight rules](https://www.gov.uk/driving-eyesight-rules) (guide) |
| en-007, en-008 | dev | [Universal Credit: Who can get Universal Credit](https://www.gov.uk/universal-credit/eligibility) (guide) |
| en-009, en-010 | dev | [Young people urged to get free MenB jab as deadline extended](https://www.gov.uk/government/news/young-people-urged-to-get-free-menb-jab-as-deadline-extended) (press release, 2026-12-17) |
| en-011 | dev | [Two batches of asthma medicine, Uniphyllin 200 mg recalled as a precaution](https://www.gov.uk/government/news/two-batches-of-asthma-medicine-uniphyllin-200-mg-recalled-as-a-precaution) (press release, 2026-12-18) |
| en-012 | dev | [First cut to licence fee in history brings price down for millions of households](https://www.gov.uk/government/news/first-cut-to-licence-fee-in-history-brings-price-down-for-millions-of-households) (press release, 2026-12-16) |
| en-013 | dev | [New online service cuts paperwork for families after a loved one dies](https://www.gov.uk/government/news/new-online-service-cuts-paperwork-for-families-after-a-loved-one-dies) (press release, 2026-12-16) |
| en-024 | test | [Holiday entitlement](https://www.gov.uk/holiday-entitlement-rights) (guide) |
| en-025 | test | [Pension Credit: Eligibility](https://www.gov.uk/pension-credit/eligibility) (guide) |
| en-026 | test | [Marriage Allowance: How it works](https://www.gov.uk/marriage-allowance/eligibility) (guide) |
| en-027 | test | [Workers to get faster justice under landmark proposals to reform employment tribunal system](https://www.gov.uk/government/news/workers-to-get-faster-justice-under-landmark-proposals-to-reform-employment-tribunal-system) (press release, 2026-12-16) |

## English Wikinews — CC BY 4.0

Texts from [English Wikinews](https://en.wikinews.org/) published after
16 December 2024 are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (earlier ones under
CC BY 2.5; see [Wikinews:Copyright](https://en.wikinews.org/wiki/Wikinews:Copyright)).
All articles used were published in 2025 or 2026, so all are CC BY 4.0.
Attribution: "Wikinews"; each link points to the exact revision the paragraph
was copied from. Wikinews has been read-only since 4 May 2026, after the
Wikimedia Foundation closed it, so these articles no longer change.

| ID | Split | Article (published) | Revision |
| --- | --- | --- | --- |
| en-014, en-015 | dev | Australian Minister for Energy lowers fuel standards for 60 days amid rising oil prices, panic buying (2026-03-13) | [5024646](https://en.wikinews.org/w/index.php?oldid=5024646) |
| en-016, en-017 | dev | Moreton Bay illegally evicted homeless campers, Queensland Supreme Court rules (2026-03-09) | [5024658](https://en.wikinews.org/w/index.php?oldid=5024658) |
| en-018 | dev | Randwick City Council opens public consultation about parking near beaches (2026-03-06) | [5010348](https://en.wikinews.org/w/index.php?oldid=5010348) |
| en-019 | dev | UK voting age to be lowered to 16, among other reforms (2025-07-23) | [4955406](https://en.wikinews.org/w/index.php?oldid=4955406) |
| en-028 | test | German unemployment tops three million for first time since 2015 (2025-09-03) | [4878114](https://en.wikinews.org/w/index.php?oldid=4878114) |
| en-029 | test | Resident doctors in England begin five-day strike during flu surge (2025-12-22) | [4992425](https://en.wikinews.org/w/index.php?oldid=4992425) |

## English Wikipedia — CC BY-SA 4.0

Texts from the [English Wikipedia](https://en.wikipedia.org/) are by Wikipedia
contributors and licensed under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Each link
points to the exact revision the paragraph was copied from; the list of
authors is in that article's history. If you share these paragraphs, or
material adapted from them, you must keep the attribution and the CC BY-SA 4.0
license.

| ID | Split | Article | Revision |
| --- | --- | --- | --- |
| en-020 | dev | Daylight saving time | [1391875744](https://en.wikipedia.org/w/index.php?oldid=1391875744) |
| en-021 | dev | Container-deposit legislation | [1390301823](https://en.wikipedia.org/w/index.php?oldid=1390301823) |
| en-022 | dev | Driving licence in the United Kingdom | [1385750681](https://en.wikipedia.org/w/index.php?oldid=1385750681) |
| en-023 | dev | Council Tax | [1387301537](https://en.wikipedia.org/w/index.php?oldid=1387301537) |
| en-030 | test | Road speed limits in the United Kingdom | [1391849274](https://en.wikipedia.org/w/index.php?oldid=1391849274) |
| en-031 | test | National Minimum Wage Act 1998 | [1392139615](https://en.wikipedia.org/w/index.php?oldid=1392139615) |
