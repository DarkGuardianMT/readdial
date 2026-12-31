// ReadDial's own words on screen, in Turkish: product help text (see en.ts for
// the keys and what each one is for).
// Pure module: no browser APIs.

import type { UiText } from './en';

const MODEL_HINTS: Record<string, string> = {
  'Qwen3.5-4B-q4f16_1-MLC': 'En doğal metin. 6 GB’lık ekran kartı ister.',
  'Qwen3.5-2B-q4f16_1-MLC': 'Zayıf ekran kartları için. Kelime yardımı sık yanılır.',
  'gemma-4-E2B-it-q4f16_1-MLC': 'Biraz daha az bellek ister ama arada tuhaf cümleler yazar.',
};

export const tr: UiText = {
  app: {
    views: 'Görünümler',
    reader: 'Okuma',
    notebook: 'Defter',
    settings: 'Ayarlar',
    loading: 'Yükleniyor…',
    level: 'Okuma seviyesi',
    levelIn: (language) => `${language} okuma seviyesi`,
    pageLanguage: 'Bu sayfanın dili',
    themes: { auto: 'Otomatik', light: 'Açık', dark: 'Koyu' },
    theme: (name) => `Renk: ${name}. Değiştirmek için tıkla.`,
  },

  reader: {
    readPage: 'Bu sayfayı oku',
    readAgain: 'Sayfayı yeniden oku',
    pasteText: 'Metin yapıştır',
    reading: 'Okunuyor…',
    pressButton: 'araç çubuğundaki ReadDial düğmesine bas',
    pressButtonAndPanel: 'araç çubuğundaki ReadDial düğmesine, sonra “Yan paneli aç”a bas',
    startTitle: 'Bir haber aç ve başla',
    startOpen: (site) => `Okumak istediğin haberi aç, örneğin ${site} sitesinde.`,
    startPress: 'Araç çubuğundaki ReadDial düğmesine bas.',
    startPressWindow: 'Araç çubuğundaki ReadDial düğmesine, sonra ',
    startPressWindowEnd: '’e bas.',
    startClick: 'Sayfada bir paragrafa tıkla: sade hali hemen altında açılır.',
    startPanel: 'Haber burada sade haliyle görünür.',
    startPanelOriginal: 'Haber burada, menü ve reklam olmadan görünür.',
    startPanelCards: 'Sayfadaki bir paragrafa da tıklayabilirsin.',
    startWholeArticle: 'Bütün haberi burada okumak istersen küçük pencerede “Yan paneli aç”a bas.',
    otherPage: 'Bu sekmede başka bir sayfa açıldı. Aşağıdaki haber ',
    otherPageEnd: ' sitesinden.',
    otherPageHow: (press) => `Yeni sayfayı okumak için ${press}.`,
    list: 'Bu bir haber listesine benziyor. Haberlerden birini bu sekmede aç, ReadDial onu kendiliğinden okur. Listeyi okumak için “Bu sayfayı oku”ya bas.',
    errorRestricted:
      'Chrome, eklentilerin bu sayfayı okumasına izin vermiyor (tarayıcı sayfaları, Web Mağazası ve benzerleri). Normal bir sitede bir haber aç ya da metni yapıştır.',
    errorNoAccess: (press) =>
      `ReadDial bir sayfayı ancak araç çubuğundaki düğmesine bastıktan hemen sonra okuyabilir. Bu sayfayı okumak için ${press}. Ya da metni yapıştır.`,
    errorNoArticle: 'Bu sayfada haber metni bulunamadı. Metni yapıştırabilirsin.',
    errorFailed: 'Bu sayfa okunurken bir sorun çıktı. Metni yapıştırabilirsin.',
    details: (detail) => `Ayrıntı: ${detail}`,
    choosePageText: 'Sayfada metin seç',
    pageHelpBlockedSetup: 'Önce ReadDial’ın yan panelinde kurulumu bitir.',
    pageHelpBlockedLanguage: (language, reading) => `Bu sayfa ${language} görünüyor; okuduğun diller: ${reading}.`,
    pageHelpBlockedSite: (site) => `Paragraflarının sadeleşmesi için ReadDial yan panelinde ${site} sitesine izin ver.`,
    pageHelpBlockedNoSite: 'ReadDial bu metni buluta göndermiyor: hangi siteden geldiğini anlayamadı.',
  },

  paste: {
    back: '← Geri',
    title: 'Metin yapıştır',
    label: 'Okumak istediğin metin',
    placeholder: 'Paragrafların arasına boş satır bırak.',
    show: 'Metni göster',
    pastedTitle: 'Yapıştırılan metin',
    staysHere: 'Yapıştırdığın metin bu bilgisayarda kalır: yerel model sadeleştirir.',
    goesToCloud: (model) =>
      `Yapıştırdığın metin OpenRouter’a gönderilir; OpenRouter onu sadeleştirmek ve ifadeleri açıklamak için ${model} modeline verir.`,
  },

  article: {
    paragraphs: (count) => `${count} paragraf`,
    simplifying: (done, total) => `${done}/${total} sadeleşiyor…`,
    simplified: (done, total) => `${done}/${total} sadeleşti`,
    paused: (done, total) => `${done}/${total} sadeleşti, duraklatıldı`,
    pause: 'Durdur',
    resume: 'Devam et',
    onThisComputer: 'bu bilgisayarda',
    inTheCloud: 'bulutta',
    details: 'Ayrıntılar',
    originals: 'Orijinaller',
    more: 'Diğer',
    pageHelpOn: 'Sayfada yardımı aç',
    pageHelpOff: 'Sayfada yardımı kapat',
    infoLocal: (model) => `${model} bu bilgisayarda sadeleştirdi. Metin bunun için hiçbir yere gönderilmedi.`,
    infoCloud: (provider, model, characters, requests) =>
      `Bu sayfadan şimdiye kadar ${provider}’a (${model}) gönderilen: ${requests} istekte ${characters} karakter.`,
    infoNothing: 'Bu sayfada henüz hiçbir şey sadeleşmedi, yani hiçbir yere bir şey gönderilmedi.',
    infoWords: 'Bir kelimeye tıkla, bu cümlede ne demek olduğunu gör.',
    infoChromeTranslates: ' Chrome cümleyi bu bilgisayarda çevirir.',
    pageHelpStarting: 'Sayfaya yardım ekleniyor…',
    pageHelpIsOff: 'Sayfada yardım kapalı. ⋯ menüsünden açabilirsin.',
    pageHelpAnyText: 'Sayfada bir metne tıkla, sade hali orada görünür.',
    pageHelpNoneFound: 'ReadDial bu paragrafların hiçbirini sayfanın kendisinde bulamadı, ama oradaki başka bir metne tıklayabilirsin.',
    pageHelpFound: (found, total) =>
      `Sayfada bir paragrafa tıkla, sade hali orada görünür (${total} paragrafın ${found} tanesi bulundu). Başlık gibi başka metinler de olur.`,
    labelledOther: (lang, target) => `Bu sayfa dilinin “${lang}” olduğunu söylüyor, ${target} değil.`,
    wrongLanguage: (language, reading) =>
      `Bu metin ${language} görünüyor; okuduğun diller: ${reading}. Bu yüzden ReadDial onu olduğu gibi gösteriyor.`,
    simplifyAnyway: 'Yine de sadeleştir',
    longPage: (limit) => `Uzun sayfa: sadece ilk ${limit} paragraf sadeleşir.`,
    tables: (count, cardsOn) =>
      `${count === 1 ? 'Bu sayfada bir tablo var' : `Bu sayfada ${count} tablo var`}; ReadDial tabloları burada göstermiyor. Sayfada oku${cardsOn ? '; sade halini görmek için oradaki bir hücreye tıkla.' : '.'}`,
    noSite:
      'ReadDial bu metnin hangi siteden geldiğini anlayamadı, bu yüzden buluta göndermiyor. Orijinali okuyorsun. Sadeleşmesi için metni kopyalayıp yapıştır.',
    failed: (count) => `${count} paragraf sadeleştirilemedi.`,
    tryAgain: 'Yeniden dene',
    loadingModel: (percent) => `Yerel model yükleniyor… %${percent}`,
    preparingModel: 'Yerel model ekran kartın için hazırlanıyor. Bu bir dakika sürebilir.',
    siteAccessOn: (host) => `Bu panel açıkken ReadDial, ${host} sitesinde açtığın haberleri kendiliğinden okur ve sadeleştirir.`,
    remove: 'Kaldır',
    alwaysAllow: (host) => `${host} haberlerini kendiliğinden oku`,
    alwaysAllowWhy: ': panel açıkken orada açtığın haberler kendiliğinden okunur ve sadeleşir.',
  },

  consent: {
    region: 'Metni buluta gönder',
    site: (site) => `${site} sitesindeki paragraflar OpenRouter’a gönderilecek; OpenRouter onları şu modele verir: `,
    thisPage: (paragraphs) =>
      paragraphs > 0
        ? `Bu sayfa: en çok ${paragraphs} paragraf ve tıkladığın metinler.`
        : 'Bu sayfa: sadece tıkladığın metinler.',
    allow: (site) => `${site} için izin ver`,
    siteHint: (site) =>
      `ReadDial ${site} için bir daha sormaz: bu panel açıkken orada açtığın sonraki haberler kendiliğinden gönderilebilir. Ayarlar → Gizlilik izin verdiğin siteleri listeler. O zamana kadar orijinal metni okursun.`,
    paste: 'Bu metni OpenRouter seçilmeden önce yapıştırdın, bu yüzden hiçbir parçası oraya gönderilmedi. Gönderirsen OpenRouter onu sadeleştirmek ve ifadeleri açıklamak için şu modele verir: ',
    pasteEnd: '.',
    sendThis: 'Bu metni gönder',
    pasteHint: 'Bu izin sadece bu metin için. O zamana kadar orijinali okursun.',
  },

  paragraph: {
    simplifyingOriginal: 'Orijinal · sadeleşiyor…',
    waiting: 'Orijinal · sırada',
    simplifyNow: 'Şimdi sadeleştir',
    readyOriginal: 'Orijinal · Sade metin hazır',
    failedOriginal: 'Orijinal · Sadeleştirilemedi',
    showIt: 'Göster',
    showWhy: 'Nedenini göster',
    original: 'Orijinal',
    hideOriginal: 'Orijinali gizle',
    originalFromPage: 'Orijinal, sayfadan',
    translateOriginal: 'Orijinali Google ile çevir',
    retry: 'Yeniden dene',
  },

  phrase: {
    keys: 'Ok tuşlarıyla bir kelime seç, açıklaması için Enter’a bas.',
    explain: 'İfadeleri açıkla',
    looking: 'İfadeler aranıyor…',
    region: 'İfade yardımı',
    notFound: (word) => `“${word}” için açıklama bulunamadı.`,
    openSentence: 'Cümleyi Google Çeviri’de aç',
    close: 'Kapat',
    sentenceLabel: 'Cümlenin tamamı, Chrome çevirisi',
    translatorReady: 'Çevirmen hazırlanıyor…',
    downloadingLanguages: (percent) => `Chrome dilleri indiriyor, sadece bu sefer… %${percent}`,
    translating: 'Çevriliyor…',
    translatingSentence: 'Cümle çevriliyor…',
    translateFailed: 'Chrome bu cümleyi çeviremedi. Yeniden denemek için bunu kapatıp tekrar tıkla.',
    translateFailedShort: 'Chrome bu cümleyi çeviremedi.',
    cancelled: 'İstek iptal edildi.',
  },

  google: {
    newTab: ' (yeni sekme; metin Google’a gider)',
    linkTitle:
      'Google Çeviri’yi yeni bir sekmede açar. Metin Google’a gider ve sayfanın adresinde yer alır, bu yüzden tarayıcı geçmişinde kalabilir.',
    linkTooLong: (max) => ` Google Çeviri en çok ${max} karakter alır; gerisi dışarıda kalır.`,
  },

  card: {
    label: (level, where) => `ReadDial · ${level} · ${where}`,
    cloud: 'bulutta',
    onThisComputer: 'bu bilgisayarda',
    simplifying: 'Sadeleşiyor…',
    retry: 'Yeniden dene',
    close: 'Kapat',
    textLabel: 'Sade metin. Ok tuşlarıyla bir kelime seç, açıklaması için Enter’a bas.',
    tipWords: 'Bir kelimeye tıkla (burada ya da yukarıdaki asıl metinde), o cümlede ne demek olduğunu gör.',
    inOriginal: 'Asıl metinde',
    updated: 'ReadDial güncellendi. Burada devam etmek için araç çubuğundaki ReadDial düğmesine yeniden bas.',
    stopped: 'ReadDial cevap gelmeden durdu.',
    stoppedWord: 'ReadDial cevap gelmeden durdu. Kelimeye yeniden tıkla.',
    nothingSimplified: 'Şu an hiçbir şey sadeleşmiyor.',
    firstParagraphs: (limit) =>
      `Bir sayfanın sadece ilk ${limit} paragrafı sadeleşir. Bu sınırı Ayarlar’da yükseltebilirsin.`,
    noAccess: 'ReadDial bu sayfada ancak araç çubuğundaki düğmesine basıldıktan hemen sonra çalışabilir. Ona bas, sonra yeniden dene.',
    couldNotAdd: (message) => `ReadDial bu sayfaya kart ekleyemedi. (${message})`,
    otherPage: 'Bu sekmede artık başka bir sayfa var. Önce onu oku, sonra yeniden dene.',
    cloudOnly: 'Bulut modeli kurulu değil. Bu sayfayı yan panelde okumak için araç çubuğundaki ReadDial düğmesine bas.',
    localMissing: 'Yerel model bu bilgisayarda henüz yok. İndirmek için yan paneli aç.',
    siteNotAllowed: 'Bu sitenin metni buluta göndermesine izin verilmedi. İzin vermek için araç çubuğundaki ReadDial düğmesine bas.',
    settingsChangedText: 'Bu metin yoldayken ayarlar değişti. Yeniden dene’ye bas.',
    settingsChangedWord: 'Bu kelime yoldayken ayarlar değişti. Ona yeniden tıkla.',
    unknownSite: 'ReadDial bu sayfanın hangi siteye ait olduğunu anlayamıyor.',
    tabMoved: 'Sekmede artık başka bir sayfa var. ReadDial düğmesine yeniden bas.',
    pickedLanguage: (language, reading) => `Bu metin ${language} görünüyor; okuduğun diller: ${reading}.`,
    pickedMax: (max) =>
      `Bu sayfada ${max} metin seçtin, ReadDial’ın sadeleştirdiği en çok sayı bu. Ayarlar’da “Sayfa başına en çok paragraf” sınırını yükseltebilirsin.`,
  },

  launcher: {
    cannotRead: 'ReadDial bu sayfayı okuyamıyor. Bir sitede haber aç ve düğmeye yeniden bas.',
    clickHint: 'Sade halini görmek için sayfada bir paragrafa, başlığa veya başka bir metne tıkla.',
    stop: 'Bu sayfada durdur',
    read: 'Bu sayfayı sadeleştir',
    readHint: 'Sadece tıkladığın metinler sadeleşir, sayfada hemen altlarında.',
    readHintLocal: 'Haber bu bilgisayarda paragraf paragraf sadeleşir. Görmek için bir paragrafa tıkla.',
    consent: (site) => `${site} sitesinde tıkladığın metinler OpenRouter’a gönderilecek; OpenRouter onları şu modele verir: `,
    allowAndRead: 'İzin ver ve bu sayfayı sadeleştir',
    consentHint: (site) => `ReadDial ${site} için bir daha sormaz. Ayarlar → Gizlilik izin verdiğin siteleri listeler.`,
    openPanel: 'Yan paneli aç',
    cloud: 'Bulut',
    local: (model) => `Bu bilgisayarda · ${model}`,
    modelPreparing: 'Model hazırlanıyor…',
    modelReady: 'Model hazır',
    spent: (spent, budget) => ` · bu ay $${spent} / $${budget}`,
    meter: 'Aylık bütçenin harcanan kısmı',
  },

  setup: {
    step: (n, total) => `Adım ${n}/${total}`,
    welcome: 'ReadDial’a hoş geldin',
    welcomeText:
      'ReadDial Hollandaca ve İngilizce sayfaları senin seviyene göre sadeleştirir. Metin kendi dilinde kalır; bir kelimeye tıklayınca o cümledeki anlamını görürsün.',
    yourLevel: 'Seviyen',
    levels: {
      A2: 'Temel: sık kullanılan kelimeler, açık cümleler',
      B1: 'Orta: günlük metinler',
      B2: 'İleri: sadece zor yerler',
    },
    levelLater: 'Panelin üstünden istediğin zaman değiştirebilirsin.',
    next: 'Devam',
    back: 'Geri',
    recommended: 'Bu bilgisayar için önerilen',
    prepareLocal: 'Yerel modeli indir',
    prepareCloud: 'OpenRouter’a bağlan',
    localMissing: (model) => `${model} modelini seçtin ama henüz bu bilgisayarda değil. O zamana kadar orijinal metni okursun.`,
    goOnWith: (model) => `${model} ile devam et`,
    cloudMissing: 'OpenRouter’ı seçtin ama henüz bağlı değil. O zamana kadar orijinal metni okursun.',
    title: 'ReadDial metni nasıl sadeleştirsin?',
    local: 'Bu bilgisayarda',
    localCannot: (reason) => `${reason} Bunun yerine bir bulut modeli kullan.`,
    localText: 'Ücretsiz, hesap gerekmez. Metin bilgisayarında sadeleşir ve bunun için hiçbir yere gönderilmez.',
    localCaution:
      'Denemelerimizde bazen anlamı değiştirdi: önemli bir şeyde (bir kural, bir hak, bir ödeme) orijinale bak ya da bulutu kullan.',
    thisComputer: (gpu) => `Bu bilgisayar: ${gpu}`,
    memory: (gb) => `, ${gb >= 8 ? '8 GB veya daha çok' : `yaklaşık ${gb} GB`} bilgisayar belleği (RAM)`,
    modelFacts: (download, cardGb, fast, slow) =>
      `${download} indirme${cardGb === null ? '' : ` · kendi belleği ${cardGb} GB olan bir ekran kartı ister`} · ev internetinde genelde ${fast}–${slow} dakika`,
    cloudSuggested: 'Bulut öneriliyor.',
    suggested: 'Önerilen',
    probablyBest: 'Büyük ihtimalle en iyisi',
    useInstead: (model, current) => `${current} yerine ${model} kullan`,
    smallerNote: 'Daha hızlıdır ama metinde ve kelime yardımında daha çok hata yapar.',
    guess: 'Bu bir tahmin. Model çalışmaya başlayınca okuma yavaşsa ReadDial söyler.',
    chatgpt: 'ChatGPT aboneliğinle',
    chatgptText: 'ChatGPT aboneliğin varsa ek ücret ödemezsin. Yerel modelden daha iyi sonuç verir.',
    chatgptWhat: 'Okuduğun paragraflar OpenAI’a gönderilir ve ChatGPT planının kullanım sınırından düşer.',
    openrouter: 'OpenRouter ile',
    openrouterText: 'Aboneliğin yoksa: kullandığın kadar ödersin (en az 5 $ kredi). Bir haber genelde 1 sentten az tutar.',
    openrouterWhat: 'Okuduğun paragraflar OpenRouter’a gönderilir.',
    cloudIntro:
      'OpenRouter, yapay zekâ modellerini tek hesapla kullandıran bir site. ReadDial ondan bu tarayıcı için bir anahtar alır; anahtar sadece bu tarayıcıda durur.',
    cloudIntroCost:
      'Varsayılan model (Gemma 4) ücretli: hesabında kredi olmalı (en az 5 $). Bir haber genelde 1 sentten az tutar.',
    haveKey: 'Anahtarın var mı?',
    pasteInSettings: 'Ayarlar’a yapıştır',
    prepareChatGpt: 'ChatGPT’ye bağlan',
    chatgptMissing: 'ChatGPT’yi seçtin ama henüz bağlı değil. O zamana kadar orijinal metni okursun.',
    later: 'Bunu sonra Ayarlar’da değiştirebilirsin. Orijinal metni okumak için model gerekmez.',
  },

  ready: {
    title: 'Hazır. Nasıl okunur?',
    titleLater: 'ReadDial ile nasıl okunur?',
    local: (model) => `${model} bu bilgisayarda hazır.`,
    testing: 'OpenRouter bağlantısı deneniyor…',
    cloudOk: (model, seconds) =>
      `OpenRouter’a bağlandı, deneme isteği çalıştı (${model}, ${seconds} sn). Anahtar sadece bu tarayıcıda.`,
    credits: 'Bağlandı, ama OpenRouter hesabında kredi yok. Varsayılan model ücretli; kredi yükleyince ReadDial çalışır.',
    failed: (message) => `Bağlandı, ama deneme isteği başarısız oldu. ${message}`,
    testAgain: 'Yeniden dene',
    paragraphTitle: 'Paragrafa tıkla',
    paragraphText: 'Sayfada bir paragrafa tıkla: sade hali hemen altında açılır. Panelde de bütün haber sade haliyle durur.',
    wordTitle: 'Kelimeye tıkla',
    wordText: (language) =>
      `Takıldığın kelimeye tıkla: bu cümlede ne demek olduğunu ${language} görürsün. “neemt … over” gibi ayrılan fiiller de bir bütün olarak açıklanır.`,
    pin: 'İpucu: ReadDial’ı araç çubuğuna sabitle: yapboz parçası → raptiye.',
    cloudSites: 'Bulutta her site için bir kez sorulur: izin vermeden o siteden hiçbir şey gönderilmez.',
    start: 'Okumaya başla',
  },

  welcome: {
    title: 'ReadDial kuruldu',
    lead: 'Hollandaca ve İngilizce sayfaları senin seviyene göre sadeleştirir. Metin kendi dilinde kalır.',
    pinTitle: 'Düğmeyi sabitle.',
    pinText: 'Sağ üstteki yapboz parçasına, sonra ReadDial’ın yanındaki raptiyeye bas. Düğme hep araç çubuğunda durur.',
    setupTitle: 'Kurulumu bitir.',
    setupText: 'Aşağıdaki düğme yan paneli açar: dört kısa adım, yaklaşık iki dakika.',
    readTitle: 'Bir haber aç ve ReadDial düğmesine bas.',
    readText: 'Örneğin nos.nl’de bir haber. Gerisini ReadDial yapar.',
    start: 'Kuruluma başla',
    noPanel: 'Yan paneli açmak için araç çubuğundaki ReadDial düğmesine bas.',
  },

  slow: {
    seconds: (model, seconds) => `${model} bu bilgisayarda paragraf başına yaklaşık ${seconds} saniye harcıyor. `,
    smaller: (smaller) =>
      `${smaller} daha küçük ve daha hızlı ama kelime yardımı daha zayıf; bulut modeli daha hızlı ve daha iyi ama metin bu bilgisayardan çıkar.`,
    cloud: 'Bulut modeli çok daha hızlı olur ama metin bu bilgisayardan çıkar.',
    use: (model) => `${model} kullan`,
    openSettings: 'Ayarlar’ı aç',
    keep: (model) => `${model} ile devam et`,
  },

  smaller: {
    failed: (current, memory, currentGb, smaller, smallerGb, download) =>
      `${current} bu ekran kartında çalışamadı${memory ? '; büyük ihtimalle ekran kartı belleği yetmiyor' : ''}. ${current} bu bellekten yaklaşık ${currentGb} ister; ${smaller} yaklaşık ${smallerGb} ister ve ${download} indirmedir. Kelime yardımı daha zayıftır.`,
    use: (model) => `${model} kullan`,
    inThisWindow: (model) => `${model} modelini bu pencerede kullan`,
  },

  download: {
    downloading: (model, percent, size) => `${model} indiriliyor: ${size} içinden %${percent}`,
    loading: (model, percent) => `${model} yükleniyor: %${percent}`,
    preparing: (model) => `${model} ekran kartın için hazırlanıyor. Bu bir dakika sürebilir.`,
    keepOpen: 'Paneli kapatsan da sürer. Durdurursan indirilen parçalar saklanır.',
    stop: 'Durdur',
    onDevice: (model, size) => `${model} bu cihazda (${size}).`,
    remove: 'Kaldır',
    download: (model, size) => `${model} indir (${size})`,
    otherDownloading: 'Başka bir model indiriliyor.',
    oneTime: 'Hugging Face’ten tek seferlik indirme. Sonra internet olmadan da çalışır.',
    leftover: (size) =>
      `Yarım kalan bir indirmenin ${size ?? 'bir parçası'} bu cihazda; yeniden indirince oradan devam eder.`,
    deleteIt: 'Sil',
    failed: 'Model indirilemedi. İnternet bağlantını kontrol et ve yeniden dene. İnen parçalar saklanır.',
  },

  settings: {
    reading: 'Okuma',
    readingIn: 'Okuduğum diller',
    readingHint: 'Her sayfa yazıldığı dilde sadeleşir. Başka dildeki sayfa olduğu gibi gösterilir.',
    explainIn: 'Kelimeleri açıklama dili',
    explainHint: 'ReadDial’ın kendi düğmeleri ve notları da bu dilde görünür.',
    textSize: 'Yazı boyutu',
    textSizes: { small: 'Küçük', normal: 'Normal', large: 'Büyük', larger: 'Daha büyük' },
    textSizeHint: 'Okuduğun metin için, burada ve sayfadaki kartta.',
    toolbarOpens: 'Araç çubuğu düğmesi açar',
    smallWindow: 'Küçük pencere',
    sidePanel: 'Yan panel',
    toolbarHint:
      'Küçük pencere, bu panel açılmadan sayfada okumanı sağlar. Bulut modelinde sadece tıkladığın metinler sadeleşir; yerel model haberi baştan sona sadeleştirir ve son kullanımdan sonra 10 dakika yüklü kalır.',
    model: 'Model',
    provider: 'Nerede çalışsın',
    cannotLocal: (reason) => `${reason} Bunun yerine bulutu seç.`,
    localModel: 'Yerel model',
    suggestedHere: ' · bu bilgisayar için önerilen',
    modelSize: (download, memory) => `${download} indirme, yaklaşık ${memory} ekran kartı belleği.`,
    thisComputer: 'Bu bilgisayar',
    pasteKey: 'Ya da bir API anahtarı yapıştır',
    apiKey: 'API anahtarı',
    hide: 'Gizle',
    show: 'Göster',
    keyHint:
      'Sadece bu tarayıcıda saklanır. Hiçbir yere eşitlenmez ve sadece yukarıdaki sağlayıcıya gönderilir. İpucu: ikinci bir güvenlik için OpenRouter hesabında bu anahtara bir kredi sınırı koy.',
    removeKey: 'Kayıtlı anahtarı sil',
    modelId: 'Model kimliği',
    modelIdFrom: 'Bir model kimliğini şuradan kopyala: ',
    limits: 'Sınırlar',
    budget: 'Aylık bütçe (USD)',
    budgetHint:
      'ReadDial, OpenRouter’ın her istek için bildirdiği tutarı toplar; bu ayın toplamı, yoldaki istekler için ayrılan küçük payla birlikte bu tutarı geçecekse göndermeyi durdurur. Kesin sınır, anahtarın OpenRouter’daki kredi sınırıdır (bütün aylar için).',
    maxChars: 'İstek başına en çok karakter',
    maxCharsHint:
      'Daha uzun bir paragraf sadeleşmez ve açıklanmaz, yani hiç gönderilmez. Sadece paragraf sayılır, onunla giden talimatlar sayılmaz.',
    maxParagraphs: 'Sayfa başına en çok paragraf',
    maxParagraphsHint: 'Bulut modelde çok uzun sayfalarda sadece ilk paragraflar sadeleşir. Yerel model sen okudukça devam eder.',
    spent: 'Bu ay harcanan (tahmin)',
    spentAmount: (spent, budget, requests) => `$${spent} / $${budget} · ${requests} istek`,
    meter: 'Aylık bütçenin harcanan kısmı',
    noCost: (count) => `${count} istek için tutar bildirilmedi, bunlar sayılmadı.`,
    interrupted: (count) =>
      `${count} istek yolda durduruldu; OpenRouter bunlar için ücret almış olabilir, bunlar sayılmadı.`,
    countedBy: 'ReadDial, OpenRouter’ın bildirdiklerinden sayar. Kesin tutar şurada: ',
    activityPage: 'OpenRouter etkinlik sayfan',
    saved: 'Kaydedildi',
    couldNotSave: (message) => `Kaydedilemedi: ${message}`,
    errorSpaces: 'Model kimliğinde boşluk olamaz.',
    errorNumber: 'Bir sayı gir.',
    errorRange: (min, max) => `${min} ile ${max} arasında olmalı.`,
    errorWhole: 'Tam sayı olmalı.',
  },

  connect: {
    waiting: 'OpenRouter bekleniyor…',
    again: 'OpenRouter’a yeniden bağlan',
    connect: 'OpenRouter’a bağlan',
    hint: (limit) =>
      `OpenRouter’ı yeni bir pencerede açar: giriş yap ya da hesap oluştur, sonra ReadDial’a izin ver. OpenRouter bu tarayıcı için ReadDial adında bir anahtar oluşturur ve onun için $${limit} kredi sınırı önerir; bunu orada değiştirebilirsin. Ücretli modeller OpenRouter hesabında kredi ister.`,
    done: 'Bağlandı. Anahtar sadece bu tarayıcıda saklanıyor.',
    addCredit: 'OpenRouter’da kredi yükle',
  },

  chatgpt: {
    intro:
      'OpenAI’ın sayfasında giriş yap ve ReadDial’ın ChatGPT planını kullanmasına izin ver. ReadDial şifreni görmez; giriş anahtarı sadece bu tarayıcıda durur.',
    chromeAsks: 'Önce Chrome, OpenAI adreslerine erişim için izin sorar.',
    whatGoes:
      'OpenAI’a sadece sadeleşen paragraflar ve sorduğun kelimeler gider. Orada OpenAI’ın kuralları ve ChatGPT’deki veri ayarın geçerlidir. ',
    privacy: 'Gizlilik',
    waiting: 'Açılan sekmede girişi bitir. Sonra bu panel kendiliğinden devam eder.',
    openAgain: 'Sayfayı yeniden aç',
    ended: 'ChatGPT bağlantısı kesildi.',
    endedHow: ' Devam etmek için yeniden giriş yap.',
    refused: 'OpenAI bu hesapla kullanıma izin vermiyor.',
    refusedWhy: ' Planın, bölgen ya da iş hesabının ayarı buna kapalı olabilir. Başka bir yol seç.',
    chooseOther: 'Başka yol seç',
    using: 'ChatGPT planını kullanıyorsun.',
    usingWhat: ' ReadDial’ın istekleri planının kullanım sınırından düşer.',
    gotIt: 'Tamam',
    manageUsage: 'Kullanımı yönet',
    testing: 'Bağlantı deneniyor…',
    limit: 'ChatGPT kullanım sınırına ulaştın.',
    limitWhat: ' ReadDial durdu; hazır paragraflar kalır, ötekilerin orijinali görünür.',
    goOnLocal: 'Bu bilgisayardaki modelle devam et',
    connected: 'ChatGPT’ye bağlı',
    model: (model, requests) =>
      `Model: ${model}. Ek ücret yok; istekler ChatGPT planının kullanım sınırından düşer. Bu ay ReadDial’dan ${requests} istek gitti.`,
    notConnected: 'Ek ücret yok; istekler ChatGPT planının kullanım sınırından düşer. ReadDial şifreni görmez.',
    disconnect: 'Bağlantıyı kes',
    disconnectedHereOnly:
      'Bağlantı burada kesildi. OpenAI bunu onaylamadı; istersen ReadDial’ı ChatGPT ayarlarından da kaldır.',
    testHint: 'Çok kısa bir istek gönderir.',
    plan: 'ChatGPT planı · ',
    pasteGoes: 'Yapıştırdığın metin sadeleştirmek ve ifadeleri açıklamak için OpenAI’a gönderilir ve ChatGPT planının kullanım sınırından düşer.',
    consentSite: (site) =>
      `${site} sitesindeki paragraflar OpenAI’a gönderilecek ve ChatGPT planının kullanım sınırından düşecek. `,
    consentClicked: (site) =>
      `${site} sitesinde tıkladığın metinler OpenAI’a gönderilecek ve ChatGPT planının kullanım sınırından düşecek.`,
    consentPaste:
      'Bu metni ChatGPT seçilmeden önce yapıştırdın, bu yüzden hiçbir parçası OpenAI’a gönderilmedi. Gönderirsen OpenAI onu sadeleştirir ve ifadeleri açıklar; planının kullanım sınırından düşer.',
    privacyWhere:
      'ReadDial’ın sadeleştirdiği paragraflar ve sorduğun kelimeler OpenAI’a gider. ReadDial her site için ilki gönderilmeden önce bir kez sorar; sonra panel açıkken o sitede açtığın haberler kendiliğinden gönderilebilir. ChatGPT seçiliyken yapıştırdığın metin sorulmadan gönderilir; yapıştırma kutusunun üstündeki not bunu söyler. Ondan önce yapıştırdığın metin için önce sorulur. Orada ne olduğunu OpenAI’ın ',
    privacyWhereEnd: ' ve ChatGPT’deki veri ayarın belirler. ReadDial’ın kendi sunucusu yoktur.',
    privacyKept: 'ChatGPT giriş anahtarın. Sadece OpenAI’a gönderilir ve Google hesabına asla eşitlenmez.',
    finishing: 'Giriş tamamlanıyor…',
    finished: 'ChatGPT’ye bağlandı. Bu sekmeyi kapatıp ReadDial yan panelini açabilirsin.',
    failed: {
      denied: 'Bağlanmadı. ReadDial’a ChatGPT planını kullanma izni verilmedi. Yeniden dene ve OpenAI’ın sayfasında izin ver.',
      expired: 'Bağlanmadı. Bu giriş artık geçerli değil. Yeniden dene.',
      refused: 'Bağlanmadı. OpenAI girişi kabul etmedi. Yeniden dene.',
      network: 'Bağlanmadı. OpenAI’a ulaşılamadı. İnternet bağlantını kontrol edip yeniden dene.',
      'bad-response': 'Bağlanmadı. OpenAI, ReadDial’ın okuyamadığı bir cevap gönderdi. Yeniden dene.',
    },
  },

  test: {
    testing: 'Deneniyor…',
    test: 'Bağlantıyı dene',
    hint: 'Yukarıdaki anahtar ve modelle çok kısa bir istek gönderir.',
    connected: 'Bağlandı: ',
    seconds: (seconds) => `, ${seconds} sn.`,
    cost: (cost) => ` Bu deneme $${cost} tuttu.`,
    noLimit:
      'Bu anahtarın OpenRouter’da kredi sınırı yok. OpenRouter hesabının Keys sayfasında bir sınır koy; böylece sızan bir anahtar asla bundan fazlasını harcayamaz.',
    limit: (limit, left) => `Anahtarın kredi sınırı: $${limit}${left === null ? '' : ` ($${left} kaldı)`}.`,
  },

  privacy: {
    title: 'Gizlilik',
    where: 'Metin nereye gidiyor',
    local: (translator) =>
      `Sadeleştirme ve açıklama onu hiçbir yere göndermez: yerel model bu bilgisayarda çalışır${translator ? '; tıkladığın cümlenin Chrome çevirisi de öyle' : ''}. ReadDial’ın kendi sunucusu yoktur.`,
    cloud: (model) =>
      `ReadDial’ın sadeleştirdiği ve senin sorduğun paragraflar OpenRouter’a gider; OpenRouter onları modele (${model}) verir. ReadDial her site için ilki gönderilmeden önce bir kez sorar; sonra panel açıkken o sitede açtığın haberler kendiliğinden gönderilebilir. Bulut modeli seçiliyken yapıştırdığın metin sorulmadan gönderilir; yapıştırma kutusunun üstündeki not bunu söyler. Ondan önce yapıştırdığın metin için önce sorulur. Orada ne olduğunu OpenRouter’ın `,
    noModel: 'seçilmedi',
    policy: 'gizlilik politikası',
    policyEnd: ' anlatır. ReadDial’ın kendi sunucusu yoktur.',
    google:
      '“Google Çeviri” bağlantıları bir paragrafı veya cümleyi sadece tıkladığında Google’a gönderir. Metin adreste olacak şekilde yeni bir sekme açarlar, bu yüzden metin tarayıcı geçmişinde kalabilir.',
    kept: 'Sadece bu tarayıcıda saklananlar',
    keptSettings: 'Ayarların ve bu ayın harcama sayacı.',
    keptKey: 'OpenRouter anahtarın. Sadece OpenRouter’a gönderilir ve Google hesabına asla eşitlenmez.',
    keptSites: 'İzin verdiğin siteler (aşağıda) ve her birinin dili.',
    keptNotebook:
      'Kelime defterin: baktığın her ifade, anlamı, cümleleri ve her cümlenin geçtiği site (haberin adresi değil). Bu bilgisayardan hiç çıkmaz. Tek kelimeyi defterde, hepsini burada silebilirsin.',
    keptModels: (_count, list) => `Yerel model: ${list}. Model bölümünden kaldırabilirsin.`,
    notSaved:
      'Kelime defteri dışında ReadDial okuduğun sayfaları kaydetmez. Cevaplar Chrome kapanana kadar sadece bellekte kalır, diske yazılmaz: en çok son 200 cevap, her biri sitesiyle; böylece panel kapanınca da sayfadaki kartlar onları gösterir. Unut, o site için bulutun yaptıklarını siler. OpenRouter’a, OpenAI’a veya Google’a gönderdiklerin onların kurallarına göre saklanır.',
    deleteNotebook: 'Defteri sil',
    deleteNotebookAsk: (count) => `Defterdeki ${count} kelimenin hepsi silinsin mi? Bu geri alınamaz.`,
    deleteNotebookYes: 'Evet, sil',
    cancel: 'Vazgeç',
    notebookEmpty: 'Defter boş.',
    cloudSites: (cloud) => `${cloud}: metin göndermesine izin verdiğin siteler`,
    none: 'Henüz yok.',
    forget: 'Unut',
    forgetNote: 'Unut, yeni istekleri bütün pencerelerde hemen durdurur. Önceden gönderilen metin geri alınamaz.',
    readSites: 'ReadDial’ın düğmeye basılmadan okuyabileceği siteler',
    readSitesNone:
      'Yok. ReadDial bir sayfayı araç çubuğu düğmesine bastığında okur; panel açıkken aynı sekmede aynı sitede açtığın sonraki sayfaları da.',
    remove: 'Kaldır',
  },

  notebook: {
    empty:
      'Baktığın kelimeler buraya kendiliğinden gelir. Bir haberde kelimeye tıkla: anlamı görününce ReadDial ifadeyi, anlamını ve cümlesini bu deftere, sadece bu bilgisayarda saklar.',
    count: (count) => `${count} kelime`,
    search: 'Defterde ara',
    searchPlaceholder: 'Kelime, anlam, cümle ara',
    sort: 'Sıra',
    newest: 'En yeni',
    most: 'En çok bakılan',
    noMatch: (search) => `“${search}” ile eşleşen kelime yok.`,
    lookups: (count) => (count === 1 ? 'bir kez bakıldı' : `${count} kez bakıldı`),
    pasted: 'Yapıştırılan metin',
    remove: 'Sil',
    removeLabel: (lemma) => `“${lemma}” kelimesini defterden sil`,
    exportAnki: 'Anki’ye aktar',
    exportHint:
      'Anki için bir metin dosyası indirir (Dosya → İçe Aktar). Ön yüz: ifade ve cümlesi. Arka yüz: anlamı. Daha yeni bir dosyayı yeniden içe aktarmak kartları günceller.',
    kept: 'Sadece bu bilgisayarda saklanır; cümlenin geçtiği site kalır, haberin adresi kalmaz. Ayarlar → Gizlilik bütün defteri siler.',
  },

  errors: {
    auth: 'API anahtarı kabul edilmedi. Doğru ve hâlâ geçerli olduğunu kontrol et.',
    credits: 'Bu hesapta veya anahtarda kredi kalmadı.',
    forbidden: 'Sağlayıcı bu isteği reddetti (anahtar bütçesi veya bir içerik kuralı).',
    'rate-limit': 'Şu an çok fazla istek var. Biraz bekle ve yeniden dene.',
    timeout: 'Modelin cevabı çok uzun sürdü. Yeniden dene.',
    unavailable: 'Model şu an kullanılamıyor. Sonra yeniden dene ya da başka bir model seç.',
    'bad-request': 'İstek reddedildi. Model kimliğinin var olduğunu kontrol et.',
    'data-policy':
      'OpenRouter’da bu modeli sadece metnini saklayabilen veya eğitimde kullanabilen şirketler çalıştırıyor; ReadDial bu yüzden onu kullanmıyor. Ayarlar’da başka bir model seç.',
    network: 'Sağlayıcıya ulaşılamadı. İnternet bağlantını kontrol et.',
    aborted: 'İstek iptal edildi.',
    'bad-response': 'Model, ReadDial’ın okuyamadığı bir cevap gönderdi.',
    device:
      'Yerel model bu ekran kartında çalışamadı. Diğer ağır sekmeleri veya programları kapatıp yeniden dene ya da Ayarlar’da daha küçük bir model veya bulut modeli seç.',
    storage: 'Yerel model için yeterli boş disk alanı yok.',
    elsewhere:
      'Yerel model başka bir ReadDial penceresinde çalışıyor. İki kopya ekran kartı belleğine sığmıyor, bu yüzden aynı anda sadece bir pencere kullanabilir.',
    'model-missing':
      'Yerel model bu cihazda eksik. Yeniden indir; burada kalan parçalar saklanır.',
    'plan-limit': 'ChatGPT kullanım sınırına ulaştın.',
    'plan-refused':
      'OpenAI bu ChatGPT hesabıyla kullanıma izin vermiyor. Planın, bölgen ya da iş hesabının ayarı buna kapalı olabilir. Ayarlar’da başka bir yol seç.',
    'sign-in': 'ChatGPT bağlantısı kesildi. Devam etmek için yeniden giriş yap.',
    tooLong: (message) => `${message} Sadeleşmesi için Ayarlar’da “İstek başına en çok karakter” sınırını yükselt.`,
    somethingWrong: (detail) => `Bir sorun çıktı: ${detail}`,
  },

  details: {
    cutOff: 'Cevap sonuna gelmeden kesildi. Yeniden dene ya da başka bir model seç.',
    emptyAnswer: 'Model boş bir cevap gönderdi.',
    noPhraseList: 'Model bir ifade listesi göndermedi.',
    noText: 'Model metin içermeyen bir cevap gönderdi.',
    unreadable: 'Model, ReadDial’ın okuyamadığı bir cevap gönderdi.',
    tookTooLong: 'Modelin cevabı çok uzun sürdü.',
    cancelled: 'İstek iptal edildi.',
    couldNotReach: (label) => `${label} sunucusuna ulaşılamadı. İnternet bağlantını kontrol et.`,
    answerLanguage: 'Model paragraftan farklı bir dilde cevap verdi, bu yüzden cevabı gösterilmiyor.',
    helpLanguage: 'Model kelimeyi başka bir dilde açıkladı, bu yüzden cevabı gösterilmiyor.',
    answerLonger: 'Cevap paragraftan çok daha uzundu, bu yüzden gösterilmiyor.',
    answerShort: 'Cevap paragrafın çoğunu atlamıştı, bu yüzden gösterilmiyor.',
    answerNumber: (number) => `Model bir sayıyı yanlış yazdı (${number}), bu yüzden cevabı gösterilmiyor.`,
    answerAddress: 'Cevapta paragrafta olmayan bir web adresi var, bu yüzden gösterilmiyor.',
    localStopped: 'Yerel model durduruldu.',
    localNotAnswering: 'Yerel model cevap vermeyi bıraktı, bu yüzden ReadDial onu yeniden başlattı.',
    localNotLoading: 'Yerel model yüklenirken cevap vermeyi bıraktı.',
    otherDownload: 'Başka bir model indiriliyor. O bitince yeniden dene.',
    gpuNotClaimed: 'Ekran kartı kullanılamadı.',
    noDiskSpace: 'Yeterli boş disk alanı yok.',
    tooLongLocal: 'Bu metin yerel model için çok uzun.',
    downloadInterrupted: 'İndirme yarıda kesildi.',
    budgetTooLong: (length, limit) => `Bu metin ${length} karakter; istek başına sınır ${limit}.`,
    budgetUsedUp: (budget, spent, moreOnTheWay) =>
      `Bu ayın ${budget} bütçesi bitti (${spent} harcandı${moreOnTheWay ? ', yolda olanlar da var' : ''}). Ayarlar’da yükselt ya da gelecek ayı bekle.`,
  },

  device: {
    unknownGpu: 'bilinmeyen bir ekran kartı',
    gpu: (name, architecture) => (architecture ? `${name} ekran kartı (${architecture})` : `${name} ekran kartı`),
    cannotRun: 'Bu bilgisayar yerel modelleri çalıştıramıyor.',
    tooLittleMemory: (gb) =>
      `Bu bilgisayarda yaklaşık ${gb} GB bilgisayar belleği (RAM) var; tarayıcının yanında yerel model için çok az.`,
    smallerSafer: (gb) => `Bu bilgisayarda yaklaşık ${gb} GB bilgisayar belleği (RAM) var, bu yüzden küçük model daha güvenli.`,
    separate: (gpu) => `${gpu} kendi belleğine sahip. Qwen3.5 4B bundan yaklaşık 6 GB ister; daha azsa Qwen3.5 2B’yi seç.`,
    apple: (gpu) => `${gpu} bilgisayarın belleğini paylaşıyor. 16 GB veya daha çok bellekle Qwen3.5 4B iyi çalışır; 8 GB’ta Qwen3.5 2B’yi seç.`,
    builtIn: (gpu) => `${gpu} işlemcinin içinde: küçük model çok daha hızlı olur.`,
    unclear: (gpu) =>
      `${gpu}: ne kadar ekran kartı belleği olduğu belli değil. Qwen3.5 4B yaklaşık 6 GB ister; daha azsa Qwen3.5 2B’yi seç.`,
    diskSmaller: 'Qwen3.5 4B için yeterli boş disk alanı yok, bu yüzden küçük model.',
    diskNone: 'Yerel model için yeterli boş disk alanı yok.',
    noWebGpu:
      'Bu tarayıcı ReadDial’ın ekran kartını kullanmasına izin vermiyor (kapalı ya da desteklenmiyor). Chrome’u güncellemek işe yarayabilir.',
    noAdapter: 'Yerel model için uygun bir ekran kartı bulunamadı.',
    software: 'Tarayıcı burada ekran kartıyla değil, sadece işlemciyle çiziyor: yerel model için çok yavaş.',
    noF16: 'Bu ekran kartında yerel modelin ihtiyaç duyduğu bir özellik yok.',
    notChecked: 'Ekran kartı yerel model için kontrol edilemedi.',
  },

  and: 've',

  languages: {
    nl: 'Hollandaca',
    en: 'İngilizce',
    de: 'Almanca',
    fr: 'Fransızca',
    tr: 'Türkçe',
  },

  providers: {
    webllm: 'Bu bilgisayarda (ücretsiz, gizli)',
    chatgpt: 'ChatGPT (bulut, kendi aboneliğin)',
    openrouter: 'OpenRouter (bulut, kendi anahtarın)',
  },

  modelHint: (id, english) => MODEL_HINTS[id] ?? english,
};
