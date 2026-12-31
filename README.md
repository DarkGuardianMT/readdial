# ReadDial — Read the web at your level

ReadDial is an open-source, local-first Chrome extension that rewrites a web
page at your reading level (A2, B1 or B2) **in the language you are learning**,
so you keep reading instead of translating. When you get stuck on a word, it
explains what the phrase means **in that sentence**, in your own language,
including Dutch separable verbs such as "hangt … af".

By default it runs on a model inside your browser, so simplifying and explaining
send your text nowhere. You can also use a model in your own
[Ollama](https://ollama.com), or a cloud model with your ChatGPT plan or
OpenRouter account.

> **Status:** early. Reads Dutch and English, with help in Turkish or English.
> Not in the Chrome Web Store yet: you build it and load it yourself.

## What it does

- **Reads the page you are on** in the side panel, without menus or ads. You
  can also paste text. Pick the languages you read in Settings (Dutch,
  English or both); each page is simplified in its own language, which the
  panel shows at the top, and each language has its own level.
- **Simplifies it** to A2, B1 or B2, paragraph by paragraph. You read the
  original at once; each paragraph is replaced when its simplified version is
  ready, starting with the ones on screen. An **Original** button under each
  paragraph shows what it really said. An answer with a wrong number is asked
  again, and not shown when it stays wrong.
- **Helps on the page itself.** Click a paragraph, the title or other text on the
  page and its simplified version appears right under it. Once set up, the
  toolbar button opens a small window: **Simplify this page** does this
  without the side panel. A cloud model simplifies only the texts you click;
  the local model works through the article and stays loaded for 10 minutes.
  Opening the side panel later takes over what was already simplified.
- **Explains phrases.** Click a word to see what the phrase means in that
  sentence. With a local model, Chrome also translates the whole sentence. On
  an English page with help in English, it explains in plain English instead.
- **Keeps a word notebook.** Every phrase you look up lands in the panel's
  notebook (the book icon) with its meaning and sentence. Search it, sort it by
  most looked up, and export it to Anki.
- **Runs locally or in the cloud.** The local model is free and private but
  makes more mistakes (see [below](#how-well-it-works)). A cloud model is better: with your ChatGPT plan it
  costs nothing extra and counts toward the plan’s usage limit; on your own
  OpenRouter account it costs about $0.0001 per paragraph.
- **Protects your money and your text:** a monthly budget for OpenRouter, and in cloud mode
  nothing from a site is sent before you allow that site once.

## Install (unpacked)

You need [Node.js](https://nodejs.org/) 24 and npm, and Chrome 138 or newer on
a desktop computer.

```sh
git clone https://github.com/DarkGuardianMT/readdial.git
cd readdial
npm ci
npm run build
```

`npm run build` also downloads the files that run the local models (about
15 MB) and checks them.

Then open `chrome://extensions`, turn on **Developer mode**, click **Load
unpacked** and pick the `.output/chrome-mv3` folder. Pin ReadDial and click its
toolbar button on any article.

## First run

A welcome tab opens; its button opens the side panel, which asks for your level
and how to simplify text, then shows how to read:

- **On this device:** a one-time download (2.4 GB), then it works offline. It
  needs a graphics card with WebGPU and about 6 GB of graphics memory; Settings
  has smaller models.
- **With your ChatGPT plan:** click **Continue with ChatGPT**, sign in on
  OpenAI's page and allow ReadDial. OpenAI decides which plans can do this.
- **I use Ollama**, for readers who have it already: click **Connect Ollama** and
  pick one of your models. Ollama refuses browser extensions until you allow this
  one; ReadDial shows the command to run once. Only `qwen3.5:4b` was tried.
- **With OpenRouter:** click **Connect OpenRouter**, sign in or create an account,
  and allow ReadDial. Paid models need credit on your OpenRouter account.

## Privacy

ReadDial has no server. What it keeps stays in your browser
(`chrome.storage.local`, never synced to your Google account).

| What | Where it goes |
| --- | --- |
| Page text, local model | Nowhere: the model and Chrome's sentence translation run on your computer. |
| Page text, Ollama | To Ollama on your own computer (`127.0.0.1`), and nowhere else: ReadDial does not use Ollama's cloud models. |
| Page text, ChatGPT | To OpenAI, only for sites you allowed for ChatGPT. OpenAI's rules and your data setting in ChatGPT apply there. |
| Page text, OpenRouter | To OpenRouter and the model's provider, only for sites you allowed for OpenRouter. ReadDial asks OpenRouter to use only providers that do not collect user data. |
| A paragraph or sentence you open in Google Translate | To Google, only when you click that link. It is part of the address, so it can stay in your browser history. |
| Your OpenRouter key | Kept in this browser, sent only to OpenRouter. |
| Your ChatGPT sign-in key | Kept in this browser, sent only to OpenAI. ReadDial never sees your password. **Disconnect** in Settings deletes the key and withdraws it at OpenAI. |
| Settings, spending, allowed sites and the language of each | This browser only. |
| Word notebook: the phrases you looked up, their meanings and sentences, and the site of each sentence (not the article's address) | This browser only; it never leaves your computer. Delete single words in the notebook, or all of it in Settings → Privacy. |
| The pages you read | In memory only: while the panel is open, or for the help on the page until Chrome closes. |
| The answers (simplified paragraphs, explained phrases) | In memory only, until Chrome closes: at most the last 200, each with its site, so the help on the page still shows them after the panel closes. Forget removes the ones the cloud made for that site. |

ReadDial reads a page when you click its toolbar button. While its panel stays
open, it also reads the next articles you open in that tab on the same site, and
on sites you allow permanently. Settings → Privacy shows all of this and lets you remove
sites. The full text is in the [privacy policy](docs/privacy-policy.md).

## How well it works

Measured on 23 Dutch paragraphs and 18 clicked phrases with help in Turkish:

| | OpenRouter (Gemma 4 31B) | ChatGPT plan (GPT-6 Luna) | This device (Qwen3.5 4B) |
| --- | --- | --- | --- |
| Paragraphs that would teach the reader something wrong, B1 | 0 of 23 | 0 of 23 | 4 to 8 of 23 |
| The same at A2 | 1 of 23 | 0 of 23 | 4 of 23 |
| Points for the meaning of a clicked phrase | 36 of 36 | 35 of 36 | 27 to 30 of 36 |

So with the local model about one paragraph in four can mislead you: a condition
that disappears, or a plan that becomes a fact. Read the simplified text as help,
not as the source, and check the **Original** when it matters.

These numbers flatter: an AI model gave the scores, not native speakers, and the
set is small and was also used to choose the models and improve their
instructions. Expect more mistakes on other texts. B2 was not scored, and English
less than Dutch. Method, examples and limits:
[docs/evaluation.md](docs/evaluation.md).

## How it is built

```mermaid
flowchart LR
  subgraph tab[The page you read]
    page[Article] --> extract[extract-article.ts<br/>Readability]
  end
  subgraph panel[Side panel, React]
    reader[Reader view] --> queue[Simplify queue<br/>and phrase help]
    settings[Settings view]
  end
  extract -- "after a toolbar click<br/>(activeTab)" --> reader
  queue --> guard[Budget guard<br/>and send counter]
  guard --> iface{{ChatProvider}}
  iface --> cloud[OpenRouter client<br/>fetch, your key]
  iface --> chatgpt[ChatGPT client<br/>fetch, your plan]
  iface --> local[WebLLM in a worker<br/>WebGPU]
  iface --> ollama[Ollama client<br/>fetch, 127.0.0.1]
  cloud -. "only allowed sites" .-> openrouter[(openrouter.ai)]
  chatgpt -. "only allowed sites" .-> openai[(api.openai.com)]
  local -. "model files, once" .-> hf[(Hugging Face)]
  reader --> translator[Chrome Translator<br/>on the device]
  settings --> store[(chrome.storage.local)]
  guard --> store
```

Every model sits behind one small interface, `ChatProvider`
(`src/lib/providers/types.ts`), so adding a provider does not touch the rest.

## Development

```sh
npm run dev       # Chrome with hot reload
npm run compile   # type check
npm test          # unit tests
```

The evaluation scripts and how to run them are described in
[eval/README.md](eval/README.md).

## Known limits

- Reads Dutch and English; help in Turkish or English. English was measured
  less than Dutch, and English help on English pages only once, in the cloud
  ([docs/evaluation.md](docs/evaluation.md)).
- Local models sometimes change the meaning. Check the original when it matters:
  most wrong numbers are caught and such an answer is not shown, but a changed negation or
  condition is not noticed.
- With Ollama, simplified text was not measured. A model that does not fit in your
  graphics card's memory is very slow.
- Readability does not find the text on every page; you can click the text on the
  page instead, and pasting always works.
- Chrome on desktop only; the sentence translation needs Chrome 138 or newer.

## Roadmap

Next ideas: simplifying the page in place, more languages, better local phrase
help, and the Chrome Web Store.

## License

The code is [MIT](LICENSE). The evaluation texts keep their own licenses
([eval/data/SOURCES.md](eval/data/SOURCES.md)). The local models (Qwen3.5)
are Apache 2.0. The files that run them are our own build of Apache TVM and
MLC LLM ([docs/model-libraries.md](docs/model-libraries.md)). The licenses of all
software in the extension are in
[THIRD_PARTY_NOTICES.txt](public/THIRD_PARTY_NOTICES.txt) and
[MODEL_LIBRARY_NOTICES.txt](public/MODEL_LIBRARY_NOTICES.txt).
