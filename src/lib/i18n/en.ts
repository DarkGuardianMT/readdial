// ReadDial's own words on screen, in English. The other languages (tr.ts) have
// the same keys; TypeScript checks that none is missing. The interface follows
// the reader's "Explain words in" setting (see index.ts).
// Pure module: no browser APIs.

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export const en = {
  app: {
    views: 'Views',
    reader: 'Reader',
    notebook: 'Notebook',
    settings: 'Settings',
    loading: 'Loading…',
    level: 'Reading level',
    levelIn: (language: string) => `Reading level in ${language}`,
    pageLanguage: 'Language of this page',
    themes: { auto: 'Automatic', light: 'Light', dark: 'Dark' },
    theme: (name: string) => `Colours: ${name}. Click to change.`,
  },

  reader: {
    readPage: 'Read this page',
    readAgain: 'Read the page again',
    pasteText: 'Paste text',
    reading: 'Reading…',
    /** How to let ReadDial read the page; used inside the texts below. */
    pressButton: 'click the ReadDial button in the toolbar',
    pressButtonAndPanel: 'click the ReadDial button in the toolbar, then “Open side panel”',
    /** The empty panel: how to start reading. The words between the two parts are the button's own. */
    startTitle: 'Open an article to start',
    startOpen: (site: string) => `Open an article you want to read, for example on ${site}.`,
    startPress: 'Click the ReadDial button in the toolbar.',
    startPressWindow: 'Click the ReadDial button in the toolbar, then ',
    startPressWindowEnd: '.',
    startClick: 'Click a paragraph on the page: its simpler version opens right below it.',
    startPanel: 'The article appears here in simpler words.',
    startPanelOriginal: 'The article appears here, without menus or ads.',
    startPanelCards: 'You can also click a paragraph on the page.',
    startWholeArticle: 'To read the whole article here, click “Open side panel” in the small window.',
    otherPage: 'Another page opened in this tab. The article below is from ',
    otherPageEnd: '.',
    otherPageHow: (press: string) => `To read the new page, ${press}.`,
    list: 'This looks like a list of articles. Open one of them in this tab and ReadDial reads it by itself. To read the list, click “Read this page”.',
    errorRestricted:
      'Chrome does not let extensions read this page (browser pages, the Web Store and similar). Open an article on a normal website, or paste the text.',
    errorNoAccess: (press: string) =>
      `ReadDial may only read a page right after you click its button in the toolbar. To read this page, ${press}. Or paste the text.`,
    errorNoArticle: 'No article text was found on this page. You can paste the text instead.',
    errorFailed: 'Something went wrong while reading this page. You can paste the text instead.',
    details: (detail: string) => `Details: ${detail}`,
    choosePageText: 'Choose text on the page',
    pageHelpBlockedSetup: 'Finish setting up ReadDial in its side panel first.',
    pageHelpBlockedLanguage: (language: string, reading: string) => `This page looks like ${language}; you read ${reading}.`,
    pageHelpBlockedSite: (site: string) => `Allow ${site} in the ReadDial side panel to have its paragraphs simplified.`,
    pageHelpBlockedNoSite: 'ReadDial does not send this text to the cloud: it could not tell which website it comes from.',
  },

  paste: {
    back: '← Back',
    title: 'Paste text',
    label: 'The text you want to read',
    placeholder: 'Leave an empty line between paragraphs.',
    show: 'Show text',
    pastedTitle: 'Pasted text',
    staysHere: 'Text you paste stays on this computer: the local model simplifies it.',
    goesToCloud: (model: string) =>
      `Text you paste is sent to OpenRouter, which passes it to the model ${model}, to simplify it and to explain phrases.`,
  },

  article: {
    paragraphs: (count: number) => plural(count, 'paragraph', 'paragraphs'),
    simplifying: (done: number, total: number) => `${done}/${total} simplifying…`,
    simplified: (done: number, total: number) => `${done}/${total} simplified`,
    paused: (done: number, total: number) => `${done}/${total} simplified, paused`,
    pause: 'Pause',
    resume: 'Resume',
    onThisComputer: 'on this computer',
    inTheCloud: 'in the cloud',
    details: 'Details',
    originals: 'Originals',
    more: 'More',
    pageHelpOn: 'Turn on help on the page',
    pageHelpOff: 'Turn off help on the page',
    infoLocal: (model: string) => `Simplified by ${model} on your computer. It was not sent anywhere for that.`,
    infoCloud: (provider: string, model: string, characters: string, requests: number) =>
      `Sent to ${provider} (${model}) from this page so far: ${characters} characters in ${plural(requests, 'request', 'requests')}.`,
    infoNothing: 'Nothing on this page is simplified yet, so nothing was sent anywhere.',
    infoWords: 'Click a word to see what it means in this sentence.',
    infoChromeTranslates: ' Chrome translates the sentence on this computer.',
    pageHelpStarting: 'Adding help to the page…',
    pageHelpIsOff: 'Help on the page is off. Turn it on in the ⋯ menu.',
    pageHelpAnyText: 'Click a text on the page to see it simplified there.',
    pageHelpNoneFound: 'ReadDial found none of these paragraphs on the page itself, but you can click any other text there.',
    pageHelpFound: (found: number, total: number) =>
      `Click a paragraph on the page to see it simplified there (${found} of ${total} found). Other text works too, such as the title.`,
    labelledOther: (lang: string, target: string) => `This page says its language is “${lang}”, not ${target}.`,
    wrongLanguage: (language: string, reading: string) =>
      `This text looks like ${language}, and you read ${reading}, so ReadDial shows it as it is.`,
    simplifyAnyway: 'Simplify anyway',
    longPage: (limit: number) => `Long page: only the first ${limit} paragraphs are simplified.`,
    tables: (count: number, cardsOn: boolean) =>
      `${count === 1 ? 'This page has a table' : `This page has ${count} tables`} that ReadDial does not show here. Read ${count === 1 ? 'it' : 'them'} on the page${cardsOn ? '; click a cell there to see it simplified.' : '.'}`,
    noSite:
      'ReadDial could not tell which website this text comes from, so it does not send it to the cloud. You read the original. To have it simplified, copy the text and paste it.',
    failed: (count: number) => `${plural(count, 'paragraph', 'paragraphs')} could not be simplified.`,
    tryAgain: 'Try again',
    loadingModel: (percent: number) => `Loading the local model… ${percent}%`,
    preparingModel: 'Preparing the local model for your graphics card. This can take a minute.',
    siteAccessOn: (host: string) => `While this panel is open, ReadDial reads and simplifies articles you open on ${host} by itself.`,
    remove: 'Remove',
    alwaysAllow: (host: string) => `Read ${host} articles automatically`,
    alwaysAllowWhy: ': while this panel is open, articles you open there are read and simplified by themselves.',
  },

  consent: {
    region: 'Send text to the cloud',
    site: (site: string) => `Paragraphs from ${site} will be sent to OpenRouter, which passes them to the model `,
    thisPage: (paragraphs: number) =>
      paragraphs > 0
        ? `This page: up to ${plural(paragraphs, 'paragraph', 'paragraphs')}, and the texts you click.`
        : 'This page: only the texts you click.',
    allow: (site: string) => `Allow for ${site}`,
    siteHint: (site: string) =>
      `ReadDial will not ask again for ${site}: the next articles you open there while this panel is open can be sent by themselves. Settings → Privacy lists the sites you allowed. Until then you read the original text.`,
    paste: 'You pasted this text before OpenRouter was chosen, so nothing of it was sent there. If you send it, OpenRouter passes it to the model ',
    pasteEnd: ', to simplify it and to explain phrases.',
    sendThis: 'Send this text',
    pasteHint: 'This is only for this text. Until then you read the original.',
  },

  paragraph: {
    simplifyingOriginal: 'Original · simplifying…',
    waiting: 'Original · waiting',
    simplifyNow: 'Simplify now',
    readyOriginal: 'Original · Simplified text ready',
    failedOriginal: 'Original · Could not be simplified',
    showIt: 'Show it',
    showWhy: 'Show why',
    original: 'Original',
    hideOriginal: 'Hide original',
    originalFromPage: 'Original, from the page',
    translateOriginal: 'Translate original with Google',
    retry: 'Retry',
  },

  phrase: {
    keys: 'Choose a word with the arrow keys and press Enter to explain it.',
    explain: 'Explain phrases',
    looking: 'Looking up phrases…',
    region: 'Phrase help',
    notFound: (word: string) => `No explanation was found for “${word}”.`,
    openSentence: 'Open the sentence in Google Translate',
    close: 'Close',
    sentenceLabel: 'The whole sentence, translated by Chrome',
    translatorReady: 'Getting the translator ready…',
    downloadingLanguages: (percent: number) => `Chrome is downloading the languages, only this once… ${percent}%`,
    translating: 'Translating…',
    translatingSentence: 'Translating the sentence…',
    translateFailed: 'Chrome could not translate this sentence. Close this and click again to retry.',
    translateFailedShort: 'Chrome could not translate this sentence.',
    cancelled: 'The request was cancelled.',
  },

  google: {
    newTab: ' (new tab; the text goes to Google)',
    linkTitle:
      'Opens Google Translate in a new tab. The text goes to Google and is part of the page’s address, so it can stay in your browser history.',
    linkTooLong: (max: number) => ` Google Translate takes at most ${max} characters; the rest is left out.`,
  },

  card: {
    label: (level: string, where: string) => `ReadDial · ${level} · ${where}`,
    cloud: 'cloud',
    onThisComputer: 'on this computer',
    simplifying: 'Simplifying…',
    retry: 'Retry',
    close: 'Close',
    textLabel: 'Simplified text. Choose a word with the arrow keys and press Enter to explain it.',
    tipWords: 'Click a word, here or in the original paragraph above, to see what it means in its sentence.',
    inOriginal: 'In the original text',
    updated: 'ReadDial was updated. Click the ReadDial button in the toolbar again to go on here.',
    stopped: 'ReadDial stopped before the answer came.',
    stoppedWord: 'ReadDial stopped before the answer came. Click the word again.',
    nothingSimplified: 'Nothing is simplified right now.',
    firstParagraphs: (limit: number) =>
      `Only the first ${limit} paragraphs of a page are simplified. You can raise this in Settings.`,
    noAccess: 'ReadDial may only work on this page right after a click on its toolbar button. Click it, then try again.',
    couldNotAdd: (message: string) => `ReadDial could not add cards to this page. (${message})`,
    otherPage: 'This tab shows another page now. Read it first, then try again.',
    cloudOnly: 'The cloud model is not set up. Click the ReadDial button in the toolbar to read this page in the side panel.',
    localMissing: 'The local model is not on this computer yet. Open the side panel to download it.',
    siteNotAllowed: 'This site is not allowed to send text to the cloud. Click the ReadDial button in the toolbar to allow it.',
    settingsChangedText: 'The settings changed while this text was on its way. Click Retry.',
    settingsChangedWord: 'The settings changed while this word was on its way. Click it again.',
    unknownSite: 'ReadDial cannot tell which website this page belongs to.',
    tabMoved: 'The tab shows another page now. Click the ReadDial button again.',
    pickedLanguage: (language: string, reading: string) => `This text looks like ${language}; you read ${reading}.`,
    pickedMax: (max: number) =>
      `You picked ${max} texts on this page, the most ReadDial simplifies. You can raise “Max paragraphs per page” in Settings.`,
  },

  launcher: {
    cannotRead: 'ReadDial cannot read this page. Open an article on a website and click the button again.',
    clickHint: 'Click a paragraph, the title or other text on the page to see it simplified.',
    stop: 'Stop on this page',
    read: 'Simplify this page',
    readHint: 'Only the texts you click are simplified, right under them on the page.',
    readHintLocal: 'The article is simplified on this computer, paragraph by paragraph. Click a paragraph to see it.',
    consent: (site: string) => `Texts you click on ${site} will be sent to OpenRouter, which passes them to the model `,
    allowAndRead: 'Allow and simplify this page',
    consentHint: (site: string) =>
      `ReadDial will not ask again for ${site}. Settings → Privacy lists the sites you allowed.`,
    openPanel: 'Open side panel',
    cloud: 'Cloud',
    local: (model: string) => `On this computer · ${model}`,
    modelPreparing: 'Getting the model ready…',
    modelReady: 'Model ready',
    spent: (spent: string, budget: string) => ` · $${spent} of $${budget} this month`,
    meter: 'Share of monthly budget spent',
  },

  setup: {
    step: (n: number, total: number) => `Step ${n} of ${total}`,
    welcome: 'Welcome to ReadDial',
    welcomeText:
      'ReadDial makes Dutch and English pages simpler, at your level. The text stays in its own language; click a word to see what it means in that sentence.',
    yourLevel: 'Your level',
    levels: {
      A2: 'Basic: common words, clear sentences',
      B1: 'Intermediate: everyday texts',
      B2: 'Upper intermediate: only the hard parts',
    },
    levelLater: 'You can change it any time at the top of the panel.',
    next: 'Next',
    back: 'Back',
    recommended: 'Suggested for this computer',
    prepareLocal: 'Download the local model',
    prepareCloud: 'Connect OpenRouter',
    /** After a finished setup, when the model chosen in Settings is not ready. */
    localMissing: (model: string) => `You chose ${model}, and it is not on this computer yet. Until then you read the original text.`,
    goOnWith: (model: string) => `Go on with ${model}`,
    cloudMissing: 'You chose OpenRouter, and it is not connected yet. Until then you read the original text.',
    title: 'Choose how ReadDial simplifies text',
    local: 'On this device',
    localCannot: (reason: string) => `${reason} Use a cloud model instead.`,
    localText: 'Free, no account. The text is simplified on your computer and not sent anywhere for that.',
    localCaution:
      'In our tests it sometimes changed the meaning: for anything important (a rule, a right, a payment), check the original or use the cloud.',
    thisComputer: (gpu: string) => `This computer: ${gpu}`,
    memory: (gb: number) => `, ${gb >= 8 ? '8 GB or more' : `about ${gb} GB`} of computer memory (RAM)`,
    modelFacts: (download: string, cardGb: number | null, fast: number, slow: number) =>
      `${download} download${cardGb === null ? '' : ` · needs a graphics card with ${cardGb} GB of its own memory`} · usually ${fast}–${slow} minutes on a home connection`,
    cloudSuggested: 'The cloud is suggested.',
    suggested: 'Suggested',
    probablyBest: 'Probably best',
    useInstead: (model: string, current: string) => `Use ${model} instead of ${current}`,
    smallerNote: 'Faster, but it makes more mistakes in the text and in word help.',
    guess: 'This is a guess. Once it runs, ReadDial tells you if reading is slow.',
    chatgpt: 'With your ChatGPT plan',
    chatgptText: 'No extra cost if you have a ChatGPT plan. Better results than the local model.',
    chatgptWhat: 'The paragraphs you read are sent to OpenAI and count against the usage limit of your ChatGPT plan.',
    openrouter: 'With OpenRouter',
    openrouterText: 'Without a plan: you pay for what you use (at least $5 of credit). An article usually costs less than one US cent.',
    openrouterWhat: 'The paragraphs you read are sent to OpenRouter.',
    cloudIntro:
      'OpenRouter is a website that runs AI models for you with one account. ReadDial gets a key from it for this browser; the key stays in this browser only.',
    cloudIntroCost:
      'The default model (Gemma 4) is paid: your account needs credit (at least $5). An article usually costs less than one US cent.',
    haveKey: 'Have a key already?',
    pasteInSettings: 'Paste it in Settings',
    prepareChatGpt: 'Connect ChatGPT',
    chatgptMissing: 'You chose ChatGPT, and it is not connected yet. Until then you read the original text.',
    later: 'You can change this later in Settings. Reading the original text works without a model.',
  },

  /** The last step of setup: the model is ready, and how to read. */
  ready: {
    title: 'Ready. How to read',
    titleLater: 'How to read with ReadDial',
    local: (model: string) => `${model} is ready on this computer.`,
    testing: 'Testing the connection to OpenRouter…',
    cloudOk: (model: string, seconds: string) =>
      `Connected to OpenRouter; a test request worked (${model}, ${seconds} s). The key is saved in this browser only.`,
    credits: 'Connected, but your OpenRouter account has no credit. The default model is paid; ReadDial works once you add credit.',
    failed: (message: string) => `Connected, but a test request failed. ${message}`,
    testAgain: 'Try again',
    paragraphTitle: 'Click a paragraph',
    paragraphText:
      'Click a paragraph on the page: its simpler version opens right under it. The panel shows the whole article simplified too.',
    wordTitle: 'Click a word',
    wordText: (language: string) =>
      `Click a word you are stuck on: you see what it means in this sentence, in ${language}. Verbs split in two, like “neemt … over”, are explained as one.`,
    pin: 'Tip: pin ReadDial to the toolbar: puzzle piece → pin.',
    cloudSites: 'With the cloud, ReadDial asks once per site: nothing from a site is sent before you allow it.',
    start: 'Start reading',
  },

  /** The tab that opens once, when ReadDial is installed. */
  welcome: {
    title: 'ReadDial is installed',
    lead: 'It makes Dutch and English pages simpler, at your level. The text stays in its own language.',
    pinTitle: 'Pin the button.',
    pinText: 'Click the puzzle piece at the top right, then the pin next to ReadDial. The button then stays in the toolbar.',
    setupTitle: 'Finish setup.',
    setupText: 'The button below opens the side panel: four short steps, about two minutes.',
    readTitle: 'Open an article and click the ReadDial button.',
    readText: 'An article on nos.nl, for example. ReadDial does the rest.',
    start: 'Start setup',
    noPanel: 'Click the ReadDial button in the toolbar to open the side panel.',
  },

  slow: {
    seconds: (model: string, seconds: number) => `${model} needs about ${seconds} seconds per paragraph on this computer. `,
    smaller: (smaller: string) =>
      `${smaller} is smaller and faster, but its word help is weaker; a cloud model is faster and better, but the text leaves this computer.`,
    cloud: 'A cloud model would be much faster, but the text leaves this computer.',
    use: (model: string) => `Use ${model}`,
    openSettings: 'Open Settings',
    keep: (model: string) => `Keep ${model}`,
  },

  smaller: {
    failed: (current: string, memory: boolean, currentGb: string, smaller: string, smallerGb: string, download: string) =>
      `${current} could not run on this graphics card${memory ? ', most likely because it has too little graphics memory' : ''}. ${current} needs about ${currentGb} of it; ${smaller} needs about ${smallerGb} and is a ${download} download. Its word help is weaker.`,
    use: (model: string) => `Use ${model}`,
    inThisWindow: (model: string) => `Use ${model} in this window`,
  },

  download: {
    downloading: (model: string, percent: number, size: string) => `Downloading ${model}: ${percent}% of ${size}`,
    loading: (model: string, percent: number) => `Loading ${model}: ${percent}%`,
    preparing: (model: string) => `Preparing ${model} for your graphics card. This can take a minute.`,
    keepOpen: 'It goes on when you close the panel. If you stop, the parts already downloaded are kept.',
    stop: 'Stop',
    onDevice: (model: string, size: string) => `${model} is on this device (${size}).`,
    remove: 'Remove',
    download: (model: string, size: string) => `Download ${model} (${size})`,
    otherDownloading: 'Another model is being downloaded.',
    oneTime: 'One-time download from Hugging Face. After that it also works without internet.',
    leftover: (size: string | null) =>
      `${size ?? 'Part'} of an unfinished download is on this device; downloading again goes on from there.`,
    deleteIt: 'Delete it',
    failed: 'The model could not be downloaded. Check your internet connection and try again. Parts that are already here are kept.',
  },

  settings: {
    reading: 'Reading',
    readingIn: 'Languages I read',
    readingHint: 'Each page is simplified in the language it is written in. A page in another language is shown as it is.',
    explainIn: 'Explain words in',
    explainHint: 'ReadDial’s own buttons and notes use this language too.',
    textSize: 'Text size',
    textSizes: { small: 'Small', normal: 'Normal', large: 'Large', larger: 'Larger' },
    textSizeHint: 'For the text you read, here and in the card on the page.',
    toolbarOpens: 'Toolbar button opens',
    smallWindow: 'Small window',
    sidePanel: 'Side panel',
    toolbarHint:
      'The small window lets you read on the page without this panel. With the cloud model only the texts you click are simplified; a local model works through the article and stays loaded for 10 minutes after its last use.',
    model: 'Model',
    provider: 'Provider',
    cannotLocal: (reason: string) => `${reason} Choose the cloud provider instead.`,
    localModel: 'Local model',
    suggestedHere: ' · suggested for this computer',
    modelSize: (download: string, memory: string) => `${download} download, about ${memory} of graphics memory.`,
    thisComputer: 'This computer',
    pasteKey: 'Or paste an API key',
    apiKey: 'API key',
    hide: 'Hide',
    show: 'Show',
    keyHint:
      'Stored only in this browser. It is never synced and is sent only to the provider above. Tip: give this key a credit limit in your OpenRouter account as a second safety net.',
    removeKey: 'Remove saved key',
    modelId: 'Model id',
    modelIdFrom: 'Copy a model id from ',
    limits: 'Limits',
    budget: 'Monthly budget (USD)',
    budgetHint:
      'ReadDial adds up what OpenRouter reports for each request and stops sending when this month’s total, plus a little set aside for requests on their way, would pass this amount. The credit limit of the key on OpenRouter is the hard stop, for all months together.',
    maxChars: 'Max characters per request',
    maxCharsHint:
      'A longer paragraph is not simplified or explained, so it is never sent. Only the paragraph counts, not the instructions sent with it.',
    maxParagraphs: 'Max paragraphs per page',
    maxParagraphsHint: 'With a cloud model, only the first paragraphs of very long pages are simplified. The local model goes on as you read.',
    spent: 'Spent this month (estimate)',
    spentAmount: (spent: string, budget: string, requests: number) =>
      `$${spent} of $${budget} · ${plural(requests, 'request', 'requests')}`,
    meter: 'Share of monthly budget spent',
    noCost: (count: number) => `${count} request(s) had no reported cost and are not counted.`,
    interrupted: (count: number) =>
      `${count} request(s) were stopped on the way; OpenRouter may have charged for them, and they are not counted.`,
    countedBy: 'Counted by ReadDial from what OpenRouter reports. The exact amount is on your ',
    activityPage: 'OpenRouter activity page',
    saved: 'Saved',
    couldNotSave: (message: string) => `Could not save: ${message}`,
    errorSpaces: 'Model id cannot contain spaces.',
    errorNumber: 'Enter a number.',
    errorRange: (min: number, max: number) => `Must be between ${min} and ${max}.`,
    errorWhole: 'Must be a whole number.',
  },

  connect: {
    waiting: 'Waiting for OpenRouter…',
    again: 'Connect OpenRouter again',
    connect: 'Connect OpenRouter',
    hint: (limit: number) =>
      `Opens OpenRouter in a new window: sign in or create an account, then allow ReadDial. OpenRouter makes a key named ReadDial for this browser and suggests a $${limit} credit limit for it, which you can change there. Paid models need credit on your OpenRouter account.`,
    done: 'Connected. The key is saved in this browser only.',
    addCredit: 'Add credit on OpenRouter',
  },

  /** The reader's own ChatGPT plan. */
  ollama: {
    row: 'I use Ollama',
    rowText: 'Works with a model in Ollama. Free; the text stays on your computer.',
    opening: (model: string) => `Opening ${model}. The first time can take a few minutes; after that it is much faster.`,
    notOpened: (model: string) => `${model} could not be opened. It may not fit in memory: choose a smaller model in Settings.`,
    connectTitle: 'Connect Ollama',
    chooseTitle: 'Choose a model',
    /** After a finished setup, when Ollama was chosen in Settings and no model yet. */
    missing: 'You chose Ollama, and no model is picked yet. Until then you read the original text.',
    checking: 'Looking for Ollama…',
    intro: 'Have Ollama open. Chrome will ask whether ReadDial may reach Ollama on this computer.',
    connect: 'Connect Ollama',
    /** Around a link to ollama.com. */
    none: 'No Ollama? Install it from ',
    noneEnd: ', or choose ReadDial’s own model.',
    off: 'Ollama was not found.',
    offHow: ' Open Ollama, then try again.',
    blocked: 'Ollama is open, but does not let ReadDial in.',
    blockedHow: ' You have to allow it once:',
    run: (program: string) => `Open ${program} and run:`,
    restartWindows: 'Right-click the Ollama icon next to the clock, choose “Quit Ollama”, then open Ollama again.',
    restartMac: 'Click the Ollama icon in the menu bar, choose “Quit Ollama”, then open Ollama again.',
    /** Linux: Ollama has its own way to change a setting; followed by a link. */
    setting: 'Add this setting to Ollama and restart it. ',
    settingHow: 'How to do that',
    commandNote:
      'This lets in ReadDial only. If you set OLLAMA_ORIGINS before, it replaces what was there; then write both addresses, with a comma between them.',
    copy: 'Copy',
    copied: 'Copied',
    again: 'Try again',
    connected: 'Connected to Ollama',
    noModels: (size: string) => `Ollama has no model that can be used yet. Download one with this command (${size}):`,
    model: 'Ollama model',
    choose: 'Choose a model',
    use: 'Use this model',
    modelsNote: (tried: string) =>
      `ReadDial was only tried with ${tried}. A model that does not fit in the memory of your graphics card is very slow. Ollama’s cloud models are not shown here, because with those the text leaves your computer.`,
    caution: 'Local models sometimes change the meaning: for anything important (a rule, a right, a payment), check the original.',
    free: 'The text stays on your computer, and it is free.',
    testHint: 'Asks the model one very short question. The first time it opens can take a few minutes.',
    privacyWhere: (translator: boolean) =>
      `To Ollama on this computer (127.0.0.1). ReadDial does not send it to the internet and does not use Ollama’s cloud models.${translator ? ' Chrome’s translation of a sentence you click also runs on this computer.' : ''} ReadDial has no server of its own.`,
  },

  chatgpt: {
    intro:
      'Sign in on OpenAI’s page and allow ReadDial to use your ChatGPT plan. ReadDial never sees your password; the sign-in key stays in this browser only.',
    chromeAsks: 'First Chrome asks for access to OpenAI’s addresses.',
    whatGoes:
      'Only the paragraphs being simplified and the words you ask about go to OpenAI. OpenAI’s rules and your data setting in ChatGPT apply there. ',
    privacy: 'Privacy',
    waiting: 'Finish signing in in the tab that opened. This panel then goes on by itself.',
    openAgain: 'Open the page again',
    ended: 'The ChatGPT connection ended.',
    endedHow: ' Sign in again to go on.',
    refused: 'OpenAI does not allow this with your account.',
    refusedWhy: ' Your plan, region or workspace settings may not include it. Choose another way.',
    chooseOther: 'Choose another way',
    using: 'You are using your ChatGPT plan.',
    usingWhat: ' ReadDial’s requests count against your plan’s usage limit.',
    gotIt: 'OK',
    manageUsage: 'Manage usage',
    testing: 'Testing the connection…',
    limit: 'You reached your ChatGPT usage limit.',
    limitWhat: ' ReadDial stopped; finished paragraphs stay, and the others show the original.',
    goOnLocal: 'Go on with the model on this computer',
    connected: 'Connected with ChatGPT',
    model: (model: string, requests: number) =>
      `Model: ${model}. No extra cost; requests count against your ChatGPT plan’s usage limit. ReadDial sent ${plural(requests, 'request', 'requests')} this month.`,
    notConnected: 'No extra cost; requests count against your ChatGPT plan’s usage limit. ReadDial never sees your password.',
    disconnect: 'Disconnect',
    disconnectedHereOnly:
      'Disconnected here. OpenAI did not confirm it; you can also remove ReadDial in ChatGPT’s settings.',
    testHint: 'Sends one very short request.',
    plan: 'ChatGPT plan · ',
    pasteGoes: 'Text you paste is sent to OpenAI, to simplify it and to explain phrases. It counts against your ChatGPT plan’s usage limit.',
    consentSite: (site: string) =>
      `Paragraphs from ${site} will be sent to OpenAI and count against your ChatGPT plan’s usage limit. `,
    consentClicked: (site: string) =>
      `Texts you click on ${site} will be sent to OpenAI and count against your ChatGPT plan’s usage limit.`,
    consentPaste:
      'You pasted this text before ChatGPT was chosen, so nothing of it was sent to OpenAI. If you send it, OpenAI simplifies it and explains phrases, and it counts against your plan’s usage limit.',
    privacyWhere:
      'The paragraphs ReadDial simplifies, and the words you ask about, go to OpenAI. ReadDial asks once per site before the first one is sent; after that, articles you open on that site while the panel is open can be sent by themselves. Text you paste while ChatGPT is chosen is sent without asking; a note above the paste box says so. Text you pasted before that is asked about first. OpenAI’s ',
    privacyWhereEnd: ' and your data setting in ChatGPT say what happens there. ReadDial has no server of its own.',
    privacyKept: 'Your ChatGPT sign-in key. It is sent only to OpenAI and never synced to your Google account.',
    finishing: 'Finishing the sign-in…',
    finished: 'Connected with ChatGPT. You can close this tab and open the ReadDial side panel.',
    failed: {
      denied: 'Not connected. ReadDial was not allowed to use your ChatGPT plan. Try again and allow it on OpenAI’s page.',
      expired: 'Not connected. This sign-in is no longer valid. Try again.',
      refused: 'Not connected. OpenAI did not accept the sign-in. Try again.',
      network: 'Not connected. OpenAI could not be reached. Check your internet connection and try again.',
      'bad-response': 'Not connected. OpenAI sent an answer ReadDial could not read. Try again.',
    },
  },

  test: {
    testing: 'Testing…',
    test: 'Test connection',
    hint: 'Sends one very short request with the key and model above.',
    connected: 'Connected to ',
    seconds: (seconds: string) => ` in ${seconds} s.`,
    cost: (cost: string) => ` This test cost $${cost}.`,
    noLimit:
      'This key has no credit limit on OpenRouter. Set one on the Keys page of your OpenRouter account, so a leaked key can never spend more than that.',
    limit: (limit: string, left: string | null) => `Key credit limit: $${limit}${left === null ? '' : ` ($${left} left)`}.`,
  },

  privacy: {
    title: 'Privacy',
    where: 'Where the text goes',
    local: (translator: boolean) =>
      `Simplifying and explaining send it nowhere: the local model runs on this computer${translator ? ', and so does Chrome’s translation of a sentence you click' : ''}. ReadDial has no server of its own.`,
    cloud: (model: string) =>
      `The paragraphs ReadDial simplifies, and the ones you ask about, go to OpenRouter, which passes them to the model (${model}). ReadDial asks once per site before the first one is sent; after that, articles you open on that site while the panel is open can be sent by themselves. Text you paste while a cloud model is chosen is sent without asking; a note above the paste box says so. Text you pasted before that is asked about first. OpenRouter’s `,
    noModel: 'none chosen',
    policy: 'privacy policy',
    policyEnd: ' says what happens there. ReadDial has no server of its own.',
    google:
      'The “Google Translate” links send a paragraph or sentence to Google, only when you click one. They open a new tab with the text in the address, so it can stay in your browser history.',
    kept: 'Kept in this browser only',
    keptSettings: 'Your settings and this month’s spending counter.',
    keptKey: 'Your OpenRouter key. It is sent only to OpenRouter and never synced to your Google account.',
    keptSites: 'The sites you allowed, listed below, and the language each one is in.',
    keptNotebook:
      'Your word notebook: every phrase you looked up, with its meaning, its sentences and the site each one was on (not the article’s address). It never leaves this computer. Delete one word in the notebook, or all of it here.',
    keptModels: (count: number, list: string) => `Local model${count === 1 ? '' : 's'}: ${list}. Remove them under Model.`,
    notSaved:
      'Apart from the word notebook, ReadDial does not save the pages you read. The answers stay in memory only, never on disk, until Chrome closes: at most the last 200, each with its site, so the help on the page still shows them after the panel closes. Forget removes the ones the cloud made for that site. What you sent to OpenRouter, OpenAI or Google is kept by their own rules.',
    deleteNotebook: 'Delete notebook',
    deleteNotebookAsk: (count: number) => `Delete all ${plural(count, 'word', 'words')} in the notebook? This cannot be undone.`,
    deleteNotebookYes: 'Yes, delete',
    cancel: 'Cancel',
    notebookEmpty: 'The notebook is empty.',
    cloudSites: (cloud: string) => `Sites allowed to send text to ${cloud}`,
    none: 'None yet.',
    forget: 'Forget',
    forgetNote: 'Forget stops new requests at once, in every window. Text that was already sent cannot be taken back.',
    readSites: 'Sites ReadDial may read without a click on its button',
    readSitesNone:
      'None. ReadDial reads a page when you click its toolbar button, and the next ones you open in that tab on the same site while the panel is open.',
    remove: 'Remove',
  },

  notebook: {
    empty:
      'Words you look up land here by themselves. Click a word in an article: once its meaning shows, ReadDial keeps the phrase, its meaning and its sentence in this notebook, on this computer only.',
    count: (count: number) => plural(count, 'word', 'words'),
    search: 'Search the notebook',
    searchPlaceholder: 'Search words, meanings, sentences',
    sort: 'Order',
    newest: 'Newest',
    most: 'Most looked up',
    noMatch: (search: string) => `No word matches “${search}”.`,
    lookups: (count: number) => (count === 1 ? 'looked up once' : `looked up ${count} times`),
    pasted: 'Pasted text',
    remove: 'Delete',
    removeLabel: (lemma: string) => `Delete “${lemma}” from the notebook`,
    exportAnki: 'Export to Anki',
    exportHint:
      'Downloads a text file for Anki (File → Import). Front: the phrase and its sentence. Back: the meaning. Importing a newer file again updates the cards.',
    kept: 'Kept on this computer only, with the site of each sentence but not the article’s address. Settings → Privacy deletes the whole notebook.',
  },

  errors: {
    auth: 'The API key was not accepted. Check that it is correct and still active.',
    credits: 'There are no credits left on this account or key.',
    forbidden: 'The provider refused this request (a key budget or a content rule).',
    'rate-limit': 'Too many requests right now. Wait a moment and try again.',
    timeout: 'The model took too long to answer. Try again.',
    unavailable: 'The model is not available right now. Try again later or pick another model.',
    'bad-request': 'The request was rejected. Check that the model id exists.',
    'data-policy':
      'On OpenRouter, this model is only run by companies that may keep your text or train on it, so ReadDial does not use it. Choose another model in Settings.',
    network: 'Could not reach the provider. Check your internet connection.',
    aborted: 'The request was cancelled.',
    'bad-response': 'The model sent an answer ReadDial could not read.',
    device:
      'The local model could not run on this graphics card. Close other heavy tabs or programs and try again, or pick a smaller or a cloud model in Settings.',
    storage: 'There is not enough free disk space for the local model.',
    elsewhere:
      'The local model is running in another ReadDial window. Two copies do not fit in graphics memory, so only one window can use it at a time.',
    'model-missing':
      'The local model is not complete on this device. Download it again; parts that are still here are kept.',
    'ollama-off': 'Could not reach Ollama. Open Ollama, then try again.',
    'ollama-blocked': 'Ollama does not let ReadDial in. Settings → Model shows how to allow it.',
    'ollama-model': 'The chosen model is not in Ollama any more. Choose another one in Settings.',
    'plan-limit': 'You reached your ChatGPT usage limit.',
    'plan-refused':
      'OpenAI does not allow this with your ChatGPT account. Your plan, region or workspace settings may not include it. Choose another way in Settings.',
    'sign-in': 'The connection with ChatGPT ended. Sign in again to go on.',
    tooLong: (message: string) => `${message} Raise “Max characters per request” in Settings to simplify it.`,
    somethingWrong: (detail: string) => `Something went wrong: ${detail}`,
  },

  /** Details of a failed request, said after the general message in parentheses. */
  details: {
    cutOff: 'The answer was cut off before the end. Try again or pick another model.',
    emptyAnswer: 'The model sent an empty answer.',
    noPhraseList: 'The model did not send a phrase list.',
    noText: 'The model sent an answer without text.',
    unreadable: 'The model sent an answer ReadDial could not read.',
    tookTooLong: 'The model took too long to answer.',
    cancelled: 'The request was cancelled.',
    couldNotReach: (label: string) => `Could not reach ${label}. Check your internet connection.`,
    answerLanguage: 'The model answered in another language than the paragraph, so its answer is not shown.',
    helpLanguage: 'The model explained the word in another language, so its answer is not shown.',
    answerLonger: 'The answer was much longer than the paragraph, so it is not shown.',
    answerShort: 'The answer left out most of the paragraph, so it is not shown.',
    answerNumber: (number: string) => `The model got a number wrong (${number}), so its answer is not shown.`,
    answerAddress: 'The answer has a web address that is not in the paragraph, so it is not shown.',
    localStopped: 'The local model was stopped.',
    localNotAnswering: 'The local model stopped answering, so ReadDial restarted it.',
    localNotLoading: 'The local model stopped responding while it was loading.',
    otherDownload: 'Another model is being downloaded. Try again when it is done.',
    gpuNotClaimed: 'The graphics card could not be claimed.',
    ollamaKeepsModel: 'Ollama still has its model in memory. Close Ollama or wait a few minutes.',
    noDiskSpace: 'There is not enough free disk space.',
    tooLongLocal: 'This text is too long for the local model.',
    downloadInterrupted: 'The download was interrupted.',
    budgetTooLong: (length: number, limit: number) => `This text is ${length} characters; the limit per request is ${limit}.`,
    budgetUsedUp: (budget: string, spent: string, moreOnTheWay: boolean) =>
      `This month's budget of ${budget} is used up (${spent} spent${moreOnTheWay ? ', more on its way' : ''}). Raise it in Settings or wait for next month.`,
  },

  /** What ReadDial can tell about this computer, to suggest a model. */
  device: {
    unknownGpu: 'an unknown graphics card',
    gpu: (name: string, architecture: string | null) => (architecture ? `${name} graphics (${architecture})` : `${name} graphics`),
    cannotRun: 'This computer cannot run the local models.',
    tooLittleMemory: (gb: number) =>
      `This computer has about ${gb} GB of computer memory (RAM), too little for a local model next to the browser.`,
    smallerSafer: (gb: number) => `This computer has about ${gb} GB of computer memory (RAM), so the smaller model is safer.`,
    separate: (gpu: string) => `${gpu} has its own memory. Qwen3.5 4B needs about 6 GB of it; with less, choose Qwen3.5 2B.`,
    apple: (gpu: string) => `${gpu} shares the computer's memory. With 16 GB or more Qwen3.5 4B runs well; with 8 GB choose Qwen3.5 2B.`,
    builtIn: (gpu: string) => `${gpu} is built into the processor: the smaller model will be much faster.`,
    unclear: (gpu: string) =>
      `${gpu}: it is not clear how much graphics memory there is. Qwen3.5 4B needs about 6 GB; with less, choose Qwen3.5 2B.`,
    diskSmaller: 'There is not enough free disk space for Qwen3.5 4B, so the smaller model.',
    diskNone: 'There is not enough free disk space for a local model.',
    noWebGpu:
      'This browser does not let ReadDial use the graphics card (it is turned off or not supported). Updating Chrome may help.',
    noAdapter: 'No suitable graphics card was found for the local model.',
    software: 'The browser can only draw with the processor here, not the graphics card: far too slow for a local model.',
    noF16: 'This graphics card lacks a feature the local model needs.',
    notChecked: 'The graphics card could not be checked for the local model.',
  },

  /** The word before the last item of a list: "Dutch and English" (see listOf in index.ts). */
  and: 'and',

  languages: {
    nl: 'Dutch',
    en: 'English',
    de: 'German',
    fr: 'French',
    tr: 'Turkish',
  },

  providers: {
    ollama: 'Ollama (on this device, free)',
    webllm: 'On this device (free, private)',
    chatgpt: 'ChatGPT (cloud, your own plan)',
    openrouter: 'OpenRouter (cloud, your own key)',
  },

  /** A local model's one-line description; English is in models.ts itself. */
  modelHint: (_id: string, english: string): string => english,
};

export type UiText = typeof en;
