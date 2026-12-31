# Chrome Web Store listing

The texts for the Chrome Web Store developer dashboard. Keep them in step with
the code, [README.md](../README.md) and [privacy-policy.md](privacy-policy.md).
The package comes from `npm run release`.

## Store listing

**Name:** ReadDial

**Summary** (the `description` in `wxt.config.ts`, at most 132 characters):

> Read Dutch and English pages at your level, A2 to B2, and see what a phrase means in that sentence, in Turkish or English.

**Category:** Education · **Language:** English

**Description:**

> ReadDial helps you read real web pages in Dutch or English while you are still learning the language. Open an article, click the ReadDial button, and read it at your level: A2, B1 or B2. The text stays in its own language, so you keep reading instead of translating.
>
> Stuck on a word? Click it. ReadDial explains what the phrase means in that sentence, in Turkish or English, including verbs that are split in two, such as the Dutch "hangt … af".
>
> WHAT IT DOES
> • Simplifies an article paragraph by paragraph, in the side panel or right on the page.
> • Keeps the original one click away, under every paragraph.
> • Explains the word you click, in its sentence.
> • Puts every phrase you look up in a word notebook, which you can export to Anki.
> • Also simplifies text you paste.
>
> FOUR WAYS TO USE IT
> • On your own computer: free, no account. One download of 2.4 GB (1.1 GB for a smaller, weaker model), then it works offline. It needs a graphics card with about 6 GB of its own memory.
> • With a model in Ollama, if you already use that program: free, on your own computer.
> • With your ChatGPT plan: no extra cost. Requests count toward your plan's usage limit. OpenAI decides which plans and regions can do this.
> • With your own OpenRouter account: you pay OpenRouter for what you use, usually less than one US cent per article. You set a monthly budget in ReadDial.
>
> YOUR TEXT
> • ReadDial has no server, no account, no ads and no tracking.
> • With a model on your computer, simplifying and explaining send your text nowhere. ReadDial does not use Ollama's cloud models.
> • With ChatGPT or OpenRouter, text from a website is sent only after you allow that site.
>
> GOOD TO KNOW
> • AI makes mistakes. A simplified text can change the meaning, and a model on your computer does this more often than the cloud models. For anything important, such as a rule, a right or a payment, read the original.
> • ReadDial does not find the article on every page. You can then click the text on the page or paste it.
> • For Chrome 138 or newer on a desktop computer.
>
> ReadDial is open source (MIT): https://github.com/DarkGuardianMT/readdial
> ReadDial is an independent project. It is not made or endorsed by OpenAI, OpenRouter, Ollama or Google.

## Privacy practices

### Single purpose

> ReadDial helps people who are learning a language read web pages: it rewrites the text of the page they open at a simpler level in the same language, and explains what a clicked word or phrase means in that sentence.

### Permission justifications

**`sidePanel`**
> The side panel shows the simplified article, the explanations, the word notebook and the settings next to the page the reader is on.

**`storage`**
> Keeps the reader's settings, their own OpenRouter key or ChatGPT sign-in, the monthly spending counter, the sites they allowed, and their word notebook. Only chrome.storage.local and chrome.storage.session are used; nothing is synced.

**`unlimitedStorage`**
> The model that runs on the reader's computer is a one-time download of 1.1 to 2.4 GB. Without this permission Chrome may delete it when the disk fills up, and the reader would have to download it again.

**`activeTab`**
> ReadDial reads a page after the reader clicks its toolbar button. This gives access to that tab only, without lasting access to any site.

**`scripting`**
> Runs ReadDial's own bundled scripts in the tab the reader opened ReadDial on, or on a site they allowed: one takes the text of the article, the other shows the simplified text under a paragraph the reader clicks. No remote code is injected.

**`offscreen`**
> Runs the local AI model in a hidden extension page, so it keeps working when the side panel is closed and is loaded only once for all windows. A service worker cannot do this: it has no DOM and Chrome stops it while the model is loading. The page closes after 10 minutes without use.

**`identity`**
> Only for "Connect OpenRouter": chrome.identity.launchWebAuthFlow opens OpenRouter's own sign-in page, and OpenRouter returns a key (OAuth with PKCE). ReadDial does not use the reader's Google account.

**`declarativeNetRequestWithHostAccess`**
> Only for "Continue with ChatGPT". After the sign-in, OpenAI sends the browser to the fixed address http://127.0.0.1:14551/auth/callback. One temporary rule opens ReadDial's own page instead, only in the tab ReadDial opened for the sign-in, and it is removed when the sign-in ends. No other request is blocked, changed or observed.

**Host permission `https://openrouter.ai/*`**
> Sends the reader's requests to OpenRouter with their own key, exchanges the sign-in code for that key and reads its credit limit. Used only if the reader chooses OpenRouter.

**Optional host permissions `https://*/*` and `http://*/*`**
> Nothing is granted at install. ReadDial asks for one site when the reader chooses to have its articles read automatically, because that can be any site they read. It asks for auth.openai.com, api.openai.com and 127.0.0.1 when the reader clicks "Continue with ChatGPT", and gives these back when they disconnect. It asks for 127.0.0.1 when the reader clicks "Connect Ollama", to send requests to the Ollama program on the reader's own computer (http://127.0.0.1:11434); disconnecting ChatGPT then leaves this one address.

### Remote code

Answer: **No, I am not using remote code.**

> All JavaScript and WebAssembly is in the package. The local model's weights, tokenizer and settings are data, downloaded from Hugging Face at a fixed revision after the reader asks for it. The bundled WebLLM library contains a list of its own default models with addresses at raw.githubusercontent.com; ReadDial gives it its own list instead, with WebAssembly files from the package, so those addresses are never used. 'wasm-unsafe-eval' is needed to run the bundled WebAssembly.

### Data use

Google counts data as handled also when it stays on the computer, so this
table errs on the side of telling more. It must match the privacy policy.

| Category | Tick | Why |
| --- | --- | --- |
| Personally identifiable information | Yes | OpenAI's answer to a ChatGPT sign-in contains an id for the account. ReadDial does not ask for a name or e-mail address, checks the answer and does not save the id. |
| Health information | No | |
| Financial and payment information | No | Payments happen at OpenRouter. The spending counter is an estimate. |
| Authentication information | Yes | The reader's OpenRouter key or ChatGPT sign-in keys, kept on their computer and sent only to the company that gave them. |
| Personal communications | No | ReadDial is made for articles. |
| Location | No | |
| Web history | Yes | Kept on the computer only: the names of allowed sites and of the sites in the word notebook. No page addresses are saved. |
| User activity | No | Clicks and scrolling on the page are used at once to show the right text. They are not recorded. |
| Website content | Yes | The text the reader wants simplified or explained. With a cloud model it is sent to that service, from allowed sites or when pasted. |

All three certifications apply: data is not sold or passed on outside the
approved uses, not used for anything but the single purpose, and not used for
creditworthiness or lending.

**Privacy policy address:**
<https://github.com/DarkGuardianMT/readdial/blob/main/docs/privacy-policy.md>

## Notes for the reviewer

> ReadDial needs a model before it can simplify text. Without an account: install, open the side panel from the welcome tab, choose a level, then "On this device". This downloads 2.4 GB and needs a graphics card with WebGPU; Settings offers a 1.1 GB model. Then open a Dutch or English news article, click the toolbar button and choose "Simplify this page".
>
> ChatGPT and OpenRouter use the reviewer's own account. Ollama is a separate program that the reviewer would have to install. Reading the original text in the side panel works without any model.

## Images

- **Store icon:** `public/icon/128.png`.
- **Screenshots:** 1 to 5, 1280×800, PNG or JPEG. Use texts with a free license
  (Rijksoverheid.nl is CC0), not a newspaper's.
  1. An article with the side panel open, simplified at B1.
  2. A clicked split verb with its explanation in Turkish.
  3. The card under a paragraph on the page itself.
  4. The ways to use ReadDial, during setup.
  5. The word notebook.
- **Small promo tile:** 440×280, optional. Without one the store shows an
  extension lower.
