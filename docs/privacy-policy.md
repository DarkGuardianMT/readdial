# ReadDial privacy policy

Last updated: 1 January 2027

ReadDial is an open-source Chrome extension that rewrites a web page at your
reading level and explains phrases in your own language. This page says what
data it handles, where that data goes and how to remove it.

**In short:** ReadDial has no server. The people who make it never receive your
text, your keys or anything about you. With a model on your computer,
ReadDial's own or one in Ollama, the text is simplified and explained there.
With a cloud model you choose, ChatGPT or OpenRouter, the text goes to that
company, and page text only from sites you allowed for it.

## Who is responsible

ReadDial is made by the owner of the GitHub project
[DarkGuardianMT/readdial](https://github.com/DarkGuardianMT/readdial).
Questions about this policy: open an issue at
<https://github.com/DarkGuardianMT/readdial/issues>, or use the contact address
on ReadDial's page in the Chrome Web Store. Issues are public, so leave private
details out of them.

## What ReadDial reads

- **The page you are on, after you click its toolbar button.** Chrome then lets
  ReadDial read that tab. It takes the text of the article and looks at which
  language it is in. This happens on your computer.
- **The next articles you open in that tab on the same site,** while the side
  panel is open or the help on the page is on.
- **Sites you chose "Read … articles automatically" for.** Chrome asks you for
  each site. While the side panel is open, articles you open there are read
  without a click.
- **Text you click on the page,** when the help on the page is on.
- **Text you paste** into the side panel.

ReadDial keeps no list of the pages you visit. The site names it does keep are
in the table [below](#what-is-kept-in-your-browser).

## Where the text goes

That depends on the model you choose. You can change it in Settings at any time.
ReadDial never moves from one to another by itself.

### On this device

The model runs in your browser, on your graphics card. Simplifying and
explaining send your text nowhere. When you click a word, Chrome's built-in
translator may translate that sentence, also on your computer.

The model is downloaded once (1.1 to 2.4 GB) from
[Hugging Face](https://huggingface.co/privacy), and Chrome may download language
files from Google for its translator. These downloads contain none of your text,
but like any download they show your IP address and what was downloaded.

### With Ollama on your computer

Only if you choose Ollama, a separate program that you install yourself, and
allow ReadDial to reach it. Requests go to Ollama on this computer
(`127.0.0.1`), never to another computer.

- **What is sent to it:** the paragraphs to simplify; for a word you click, the
  paragraph it is in and that word; and the instructions for the model, with
  your reading level and help language.
- Ollama also offers cloud models, which send text to other computers. ReadDial
  does not list them and checks before every request that the model is one on
  this computer, as Ollama reports it.
- What Ollama itself keeps, such as its logs, is up to Ollama and its settings.
- As with ReadDial's own model, Chrome's built-in translator may translate a
  sentence you click, on your computer.

### With your ChatGPT plan

Only if you choose ChatGPT and sign in. Requests go straight from your browser
to OpenAI.

- **What is sent:** the paragraphs to simplify; for a word you click, the
  paragraph it is in and that word; the instructions for the model, with your
  reading level and help language; and your sign-in key. The address of the page
  is not sent.
- **What OpenAI does with it** is decided by OpenAI's
  [privacy policy](https://openai.com/policies/privacy-policy/) and the data
  settings of your ChatGPT account. ReadDial asks OpenAI not to store the answers
  (`store: false`), but cannot check or promise what OpenAI keeps.
- **Signing in** happens on OpenAI's own page. ReadDial never sees your
  password, and it cannot read your ChatGPT conversations. ReadDial does not ask
  for your name or e-mail address. OpenAI's answer to the sign-in contains an id
  for your account; ReadDial only checks that the answer is genuine and does not
  use, show or save that id. The sign-in keys it does save are made by OpenAI
  and belong to your account.
- ReadDial makes a random number that names this installation to OpenAI. It says
  nothing about you or your computer.

### With OpenRouter

Only if you choose OpenRouter and connect your account or paste a key. Requests
go from your browser to [OpenRouter](https://openrouter.ai), which passes them to
a company that runs the model you chose (by default Gemma 4 31B).

- **What is sent:** the paragraphs to simplify; for a word you click, the
  paragraph it is in and that word; the instructions for the model, with your
  reading level and help language; and your OpenRouter key. The name and
  the GitHub address of ReadDial go along, so OpenRouter knows which app asks.
  The address of the page is not sent.
- **What happens with it** is decided by OpenRouter's
  [privacy policy](https://openrouter.ai/privacy), your OpenRouter account
  settings and the company that runs the model. OpenRouter
  [says](https://openrouter.ai/docs/guides/privacy/data-collection) it does not
  store prompts and answers unless you turn that on, with a few exceptions, and
  that it keeps facts about a request, such as its length. Companies that run
  models have their own rules. ReadDial asks OpenRouter with every request to use
  only companies that do not collect user data (`data_collection: "deny"`). A
  model that no such company runs does not work in ReadDial. Which companies
  those are is OpenRouter's judgement; ReadDial cannot check it.
- **Signing in** happens on OpenRouter's own page. ReadDial never sees your
  password and gets a key for your account.

### Sites you allow, for both clouds

- **Text from a website is only sent after you allow that site,** once for each
  site and each cloud: a yes to OpenRouter is not a yes to ChatGPT. After that,
  articles you open there while the side panel is open can be sent without a new
  question. Without the panel, only the texts you click are sent.
- A page whose address ReadDial cannot tell is never sent.
- **Settings → Privacy → Forget** takes a site off the list and stops its
  requests in every window. Text that was already sent cannot be taken back.
- **Text you paste is sent without a question,** because you hand it over
  yourself. A note above the box says where it goes. If you pasted it before you
  chose that cloud, ReadDial asks first.
- Think before you allow a site that shows private things, such as mail or
  medical records. ReadDial cannot tell which text is private.

### Google Translate, only when you click it

Some answers have a link that opens a paragraph or sentence in Google Translate.
Nothing goes to Google before you click it. The text is then part of the address
of the new tab, so it can stay in your browser history.
[Google's privacy policy](https://policies.google.com/privacy) applies there.

## What is kept in your browser

This is kept in Chrome's storage for the extension on this computer
(`chrome.storage.local`). It is not synced to your Google account. It is not
encrypted by ReadDial, so someone who can use your computer account may be able
to read it.

| What | Why | How to remove it |
| --- | --- | --- |
| Your settings, including the name of the Ollama model you chose, and which notices you have seen | So you set them up once | Uninstall |
| Your OpenRouter key | Sent only to OpenRouter, with your requests and to read the key's credit limit | Settings |
| Your ChatGPT sign-in keys, and the numbers that name this installation | Sent only to OpenAI, with your requests and to renew the sign-in | **Disconnect** in Settings removes the keys here and asks OpenAI to end them; the numbers stay until you uninstall |
| This month's counter: requests, tokens and estimated cost | To stop at your monthly budget | Uninstall |
| The sites you allowed for each cloud, and the language of each allowed site | So ReadDial asks once per site | Settings → Privacy → **Forget** or **Remove** |
| Your word notebook: the phrases you looked up, their meanings, up to 3 sentences each, the name of the site and the date. Not the address or title of the article | So you can look them up again and export them | One word in the notebook, or all of it under Settings → Privacy → **Delete notebook** |
| Downloaded models | So they are downloaded once | Settings → Model → **Remove** |

**In memory only, until you close Chrome:** the last 200 simplified paragraphs
with their site, explained phrases, and the address and texts of a page where the
help is on. This keeps the help on the page working after the side panel closes.
**Forget** also removes what that cloud answered for the site.

A file you export for Anki is a normal file in your downloads folder. ReadDial
does not manage it after that.

## What ReadDial does not do

- No analytics, tracking, ads or crash reports.
- No ReadDial account.
- No selling of data, and no use of it for advertising, credit decisions or
  training models by us.
- Nobody who works on ReadDial can read your text: it never reaches us, unless
  you put it in a message to us yourself.

The Chrome Web Store itself is run by Google. It shows a publisher totals, such as
the number of installs, not who you are or what you read.

## Limited Use

ReadDial's use of information received from Chrome's extension interfaces
follows the
[Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq),
including the
[Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use).
ReadDial uses your data only to simplify text and explain phrases for you, and
passes it on only to the service you chose for that.

## Before you uninstall

Uninstalling removes what ReadDial stored in Chrome, but it does not end keys at
the companies that gave them:

- **ChatGPT:** click **Disconnect** in Settings first, or remove ReadDial in
  ChatGPT's settings afterwards.
- **OpenRouter:** delete the key at <https://openrouter.ai/settings/keys>. This is
  also needed when you only delete it in ReadDial.

For text you sent to OpenAI, OpenRouter or Google, use the choices those companies
offer. We hold no data about you, so there is nothing we can look up or delete.

## Children

ReadDial is not aimed at children under 13. The cloud services have their own age
limits.

## Changes to this policy

Changes appear on this page with a new date at the top. The
[history of this file](https://github.com/DarkGuardianMT/readdial/commits/main/docs/privacy-policy.md)
shows every earlier version.
