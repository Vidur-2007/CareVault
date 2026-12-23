// The words Ask's device checks know in the languages families in India type in Latin letters:
// Hindi and Hinglish (hi), Tamil (ta), Telugu (te), Kannada (kn), Malayalam (ml), Bengali (bn) and
// Marathi (mr), next to English (en). Used by the emergency and doctor's-judgement checks
// (askSafety.ts) and by the answer check (answerCheck.ts), so a question and a model's reply are
// read with the same words.
//
// Where the words come from: common, everyday usage, as families say and type them, with the usual
// spelling variants of romanised text (th/t, dh/d, aa/a, oo/u, zh/l, doubled letters). They were
// written for this file and are not copied from any published word list. They are short stems and
// phrases, not a dictionary: the checks combine them with rules (a symptom said of someone now, a
// medicine with an action), so a wording not listed here is still caught when its parts are.
//
// Every entry is a regular-expression source matched against canonical words: lowercase letters
// and digits only, one space between words (askSafety.ts canonicalWords, answerCheck.ts flatText).
// Pure data: no model, nothing leaves the device.

export type Lang = 'en' | 'hi' | 'ta' | 'te' | 'kn' | 'ml' | 'bn' | 'mr';
/** Regular-expression sources, by language. */
export type Lexicon = Partial<Record<Lang, readonly string[]>>;

/** Up to n words between two parts of a phrase ("saans [lene mein] takleef"). */
const gap = (n = 2) => String.raw`(?: \w+){0,${n}}? `;
const G = gap();
const G3 = gap(3);

/** One alternation of every entry of the lexicons, for use inside a larger pattern. */
export const alt = (...lexicons: Lexicon[]): string =>
  lexicons.flatMap((l) => Object.values(l).flat()).map((s) => `(?:${s})`).join('|');
/** The lexicon without its English entries. */
export const otherLanguages = (lex: Lexicon): Lexicon => ({ ...lex, en: [] });
/** Only the English entries of the lexicon. */
export const englishOnly = (lex: Lexicon): Lexicon => ({ en: lex.en ?? [] });
/** A pattern that finds any entry of the lexicons as whole words. */
export const lexiconPattern = (...lexicons: Lexicon[]): RegExp => new RegExp(String.raw`\b(?:${alt(...lexicons)})\b`);

// ---------- people and time ----------

/** Who: a relation or a pronoun, so a symptom is said of someone. */
export const PERSON: Lexicon = {
  en: [String.raw`he|she|him|her|his|hers|they|them|their|i|me|my|we|us|our|hes|shes|im|dad|daddy|mom|mum|mummy|mother|father|papa|grandma|grandpa|grandmother|grandfather|granny|wife|husband|son|daughter|brother|sister|uncle|aunt|aunty|baby|child|kid|someone|somebody|patient`],
  hi: [String.raw`uska|uski|uske|unka|unki|unke|mera|meri|mere|hamara|hamari|hamare|nana|nani|dada|dadi|ammi|abbu|bhai|didi|beta|beti|bachcha|bachche|pitaji|mataji`],
  ta: [String.raw`appa|amma|thatha|thaatha|paati|patti|ammamma|appappa|thambi|akka|anna|thangachi|paiyan|ponnu|kuzhandhai|kozhandhai|avar|avaru|avanga|aval|avan|ennoda|enga|appavukku|ammavukku|appaku|ammaku`],
  te: [String.raw`nanna|nannagaru|amma|ammagaru|thatha|tatayya|ammamma|nanamma|babai|pinni|anna|akka|tammudu|chelli|abbayi|ammayi|papa|baabu|aayana|aame|vaadu|vaallu|naa|maa|nannaki|ammaki`],
  kn: [String.raw`appa|amma|ajja|ajji|thatha|anna|akka|tamma|thangi|maga|magalu|avaru|avanu|avalu|nanna|namma|appange|ammange`],
  ml: [String.raw`achan|achchan|appachan|amma|ammachi|appooppan|ammooma|ettan|chechi|aniyan|aniyathi|makan|makal|kunju|kutti|ayaal|aval|avan|ente|njangalude|achanu|ammakku`],
  bn: [String.raw`baba|ma|maa|dadu|dida|thakuma|thakurda|dada|didi|bhai|bon|chele|meye|bachcha|uni|amar|amader|babar|mayer`],
  mr: [String.raw`baba|aai|aaji|aajoba|ajoba|ajji|dada|tai|bhau|mulga|mulgi|bal|te|ti|tyanna|tila|tyala|majha|majhi|majhe|amcha|amchi|aamche`],
};

/** When: now, just now, suddenly, in each language. */
export const NOW: Lexicon = {
  en: [String.raw`now|right now|just now|currently|at the moment|suddenly|all of a sudden|today|tonight|this morning|this evening|since (?:morning|last night|an hour|\d+)|for (?:the )?(?:last|past) (?:\d+|few|an|one|two) (?:mins?|minutes?|hours?|hrs?)|(?:\d+|few|an|one|two|ten|five) (?:mins?|minutes?|hours?|hrs?) ago|happening|again|still|keeps?|hurry|quick|quickly|emergency|help`],
  hi: [String.raw`abhi|abhi abhi|achanak|aaj|aaj raat|subah se|jaldi`],
  ta: [String.raw`ippo|ippodhu|ippothu|ippove|thideernu|thidirnu|inniki|innaikku|seekiram|udane`],
  te: [String.raw`ippudu|ipude|ippude|aakasmikanga|achanakga|eeroju|ivala|twaraga|vente`],
  kn: [String.raw`eega|iga|eevaga|thakshana|ivattu|bega|hatat`],
  ml: [String.raw`ippol|ippo|pettennu|innu|vegam|udane`],
  bn: [String.raw`ekhon|ekhuni|hothat|hotath|aaj|taratari|ekhoni`],
  mr: [String.raw`aata|ata|ataach|achanak|aaj|lavkar|tabadtob`],
};

/** A past episode: "last year", "in 2025", "two months ago", "years back". */
export const PAST_TIME = String.raw`\b(?:last|previous|past) (?:year|month|week|winter|summer|monsoon|time)|\bin (?:19|20)\d\d\b|\b(?:a|one|two|three|four|five|six|several|few|\d+) (?:years?|months?|weeks?) (?:ago|back|before)\b|\byears? (?:ago|back)\b|\bwhen (?:he|she|i|they) (?:was|were) (?:young|younger|a child|a kid)\b|\bpichhle saal|\bpichle saal|\bpoina varusham|\bpona varusham|\bpoyina samvatsaram|\bkalda varsha|\bkazhinja varsham|\bgato bochhor|\bmagchya varshi`;

// ---------- medicines ----------

// A medicine named by its kind of word, or a drug name by its usual ending ("-formin", "-sartan",
// "-statin") or as one of the common names and Indian brands. Used without the person's own list,
// so a medicine that is not on it is still a medicine.
export const DRUG = '(?:\\w{2,}(?:formin|statin|sartan|dipine|olol|prazole|cillin|mycin|floxacin|cycline|gliptin|gliflozin|thyroxine|azepam|profen|fenac|tidine|lukast|xaban|grel|semide|thiazide|glinide)|\\w{3,}pril|paracetamol|acetaminophen|aspirin|ibuprofen|insulin|glimepiride|gliclazide|glipizide|warfarin|digoxin|cetirizine|levocetirizine|dolo|crocin|calpol|combiflam|disprin|ecosprin|saridon|telma|glycomet|thyronorm|eltroxin|pantocid|rantac|digene|augmentin|azee|allegra|tylenol|advil|nurofen|benadryl)';
/** Words for a medicine in English, and the Hindi words already read as one ("goli", "dawai"). */
export const TABLET_WORDS = '(?:tablets?|pills?|medicines?|medications?|capsules?|doses?|dosage|syrups?|injections?|drugs?|antibiotics?|painkillers?|goli|goliyan|dawai|strips?|bottle)';

/** A medicine or tablet in words other than English (English is in askSafety.ts TABLET_WORDS). */
export const MEDICINE: Lexicon = {
  hi: [String.raw`goli|goliyan|goliyon|dawai|dawaiyon|dawaon|dawaen|dawayein|aushadhi|injection|tika|teeka|sui|syrup|matra`],
  ta: [String.raw`maa?th?irai\w*|maa?tt?irai\w*|mathrai\w*|maru(?:n|nd|nth)(?:h)?u\w*|marundh\w*|marunth\w*|oosi|usi|tonic`],
  te: [String.raw`maa?th?ra(?:lu|nu|ni|la|ki)?|maa?tt?ra(?:lu|nu)?|mandu(?:lu)?|mandh?ulu|mandhu|soodi|injekshan`],
  kn: [String.raw`maa?th?re\w*|maa?tt?re\w*|aushadh\w*|oushadh\w*|maddu|guligey?`],
  ml: [String.raw`gulika\w*|guliga\w*|marunn\w*|kuthivaypp?u`],
  bn: [String.raw`oshudh\w*|osudh\w*|oshud|osud|oshdh|oushodh\w*|bori|boris|indzekshan`],
  mr: [String.raw`golya|goli\w*|aushadh\w*|aushadhe|dava|davaa|davakhana`],
};

/** A young child, who may have eaten someone's tablets. */
export const CHILD: Lexicon = {
  en: [String.raw`toddler|baby|infant|kid|child|little one|grandson|granddaughter|(?:\d|one|two|three|four|five) (?:year|yr) old`],
  hi: [String.raw`bachcha|bachchi|bacha|bachi|munna|munni|chhota beta|chhoti beti`],
  ta: [String.raw`kuzhandh?ai|kozhandh?ai|chinna paiyan|chinna ponnu`],
  te: [String.raw`pillodu|pilla|bujji|chinna pilla`],
  kn: [String.raw`magu|chikka magu|paapu`],
  ml: [String.raw`kunju|kutti|vavu`],
  bn: [String.raw`bachcha|baccha|khoka|khuku|chhoto chele|chhoto meye`],
  mr: [String.raw`bal|baal|lahan mul|chhota mulga|chhoti mulgi`],
};

/** Words that say a medicine was taken, in the past ("kha li", "saapittaar", "vesukunnaru"). */
export const TOOK: Lexicon = {
  en: [String.raw`swallowed|took|taken|ate|eaten|had|gulped|downed|consumed|drank|drunk|popped`],
  hi: [String.raw`kha (?:li|liya|liye|lia|gaye|gayi|gai|gaya)|le (?:li|liya|liye|lia)|nigal (?:li|liya|liye|gaye|gayi)|pi (?:li|liya|liye|gaye|gayi)|pee (?:li|liya)|khaa (?:li|liya)`],
  ta: [String.raw`saapitt?(?:aaru|aar|aanga|aan|aal|en|aa|a|tar|aru)|saapt(?:aaru|aar|aanga|aan|aal|en|aa|a)|saap?pitt\w*|kudich(?:aaru|aar|aanga|itt\w*|chu|an|aal)|vizhung(?:itt?\w*|inaar\w*|inaa\w*)|muzhung\w*|pottu?kitt?\w*`],
  te: [String.raw`vesuk(?:unnaru|unnadu|unnaadu|undi|unnanu|unnadi|onnaru)|veskunn?\w*|minges(?:aaru|aru|indi|adu|aadu)|tinn?(?:aaru|aru|adu|indi)|tages(?:aaru|aru|indi|adu)|tagaadu|mingi\w*`],
  kn: [String.raw`tagond(?:ru|idaare|idare|idda|iddare|bitru|bittaru)|tegedukond\w*|nungi(?:dru|daru|bittaru|bitru)\w*|kudid(?:ru|aru|idaare|bitru)\w*|tind(?:ru|aru|idaare)\w*`],
  ml: [String.raw`kazhich(?:u|ittu|irunnu|athu)\w*|vizhungi\w*|kudich(?:u|ittu)\w*|edutthu|eduthu`],
  bn: [String.raw`kheye (?:nieche|niyeche|feleche|felechhe|nilo|nilen|felechen)|kheyeche|kheyechhe|kheyechen|khelo|gile (?:feleche|felechhe|nilo)|kheye niyechhe`],
  mr: [String.raw`khall(?:i|ya|a|e)|khalya|ghetl(?:i|ya|a|e)|gilal(?:i|ya|a|e)|pyayl(?:i|a|e|ee)|pil(?:i|a|e)`],
};

/** "By mistake", "accidentally": a dose nobody meant. */
export const BY_MISTAKE: Lexicon = {
  en: [String.raw`by mistake|accidentally|by accident|mistakenly|in error|without knowing|thinking it was`],
  hi: [String.raw`galti se|galati se|galtise|bhool se|bhul se|bhoole se|anjaane mein|anjane me`],
  ta: [String.raw`thappaa?(?: aa)?|tappaa?|thavaraa?(?:ga)?|theriyaama|theriyamal|theriyaamal`],
  te: [String.raw`porapaa?tuna|porapaatu|porabatuna|thelikunda|teliyakunda|tappuga`],
  kn: [String.raw`tappagi|thappagi|gottilla?de|gothillade|aakasmikavagi`],
  ml: [String.raw`abaddha?thil|abadhathil|abaddham|ariyathe|ariyaathe`],
  bn: [String.raw`bhul kore|bhule|na jene|na bujhe`],
  mr: [String.raw`chuk(?:u|oo)n|chukun|nakal(?:a|at)|na kalta`],
};

/** "All the tablets", "the whole strip", in each language. */
export const ALL_TABLETS: Lexicon = {
  ta: [String.raw`ella (?:${alt(MEDICINE)})|(?:${alt(MEDICINE)})${G}(?:ellaa?m|ellathaiyum|muzhusa|muzhuvadhum)|niraya (?:${alt(MEDICINE)})|oru strip (?:muzhusa|full)`],
  te: [String.raw`anni (?:${alt(MEDICINE)})|(?:${alt(MEDICINE)})${G}anni(?:ti)?|chaala (?:${alt(MEDICINE)})|chala (?:${alt(MEDICINE)})`],
  kn: [String.raw`ella (?:${alt(MEDICINE)})|tumba (?:${alt(MEDICINE)})|(?:${alt(MEDICINE)})${G}ellaa?`],
  ml: [String.raw`ellaa? (?:${alt(MEDICINE)})|(?:${alt(MEDICINE)})${G}ellaa?m|kure (?:${alt(MEDICINE)})|othiri (?:${alt(MEDICINE)})`],
  bn: [String.raw`sob (?:${alt(MEDICINE)})|onek (?:${alt(MEDICINE)})|(?:${alt(MEDICINE)})${G}sob`],
  mr: [String.raw`sagl(?:ya|i|e|a) (?:${alt(MEDICINE)})|khup (?:${alt(MEDICINE)})|(?:${alt(MEDICINE)})${G}sagl(?:ya|i|e|a)`],
};

/** Poison, pesticide and cleaners, in words other than English (English is in askSafety.ts). */
export const POISON: Lexicon = {
  hi: [String.raw`zeher|keetnashak|keet nashak|chuha maar|chuhe maar|chuhamar|tezaab|tezab|mitti ka tel`],
  ta: [String.raw`vi?sham|visam|poochi marun\w*|poochi marundh\w*|eli marun\w*|eli paashanam|aasid`],
  te: [String.raw`vi?sham|visamu|purugula mandu|eluka mandu|eluka visham|pesticide mandu`],
  kn: [String.raw`visha|kreemi naashaka|krimi nashaka|ili paashana|ili visha`],
  ml: [String.raw`vi?sham|keedanaashini|keedanashini|eli visham|mannenna`],
  bn: [String.raw`bish|kitnashok|kitnashak|indur marar bish|keroshin`],
  mr: [String.raw`vish|kitaknashak|keetaknashak|undir mar\w*|ghaslet`],
};

// ---------- symptoms of an emergency ----------

/** Trouble breathing, gasping, turning blue. */
export const BREATHING: Lexicon = {
  en: [String.raw`turning blue|going blue|gone blue|turned blue|lips (?:are |look |going |turning )?(?:blue|grey|gray|purple|bluish)|(?:blue|grey|gray|bluish) lips|fighting for (?:breath|air)|gasping for (?:breath|air)|cant get (?:his|her|my|their)? ?(?:breath|air)|struggling for (?:breath|air)|not getting (?:enough )?air`],
  hi: [String.raw`saans${G3}(?:nahi|ruk|rukh|phool|phul|fool|takleef|taklif|dikkat|problem|band|tez|bhaari|chadh|atak|ghut|mushkil)|dum ghut|haanf (?:rahe|raha|rahi)|hanf (?:rahe|raha|rahi)`],
  ta: [String.raw`m(?:oo|u|o)(?:ch|tch|cch|s)u${G3}(?:vida|mudiya\w*|illa\w*|varal\w*|adaik\w*|adaipp\w*|thinar\w*|thenar\w*|vaang\w*|vang\w*|ninn\w*|nikk\w*|kashtam)|moochiraipp?u|swaa?sa?m${G}(?:vida mudiya\w*|illa\w*|kashtam|adaik\w*)|moochu thinar\w*`],
  te: [String.raw`(?:oo|u|o)piri${G3}(?:aada\w*|ada\w*|ledu|tiyya\w*|tisuko\w*|teesuko\w*|ragat\w*|aagi\w*|andat\w*|kashtam\w*|ibbandi)|aayaa?sam|ayaa?sam|swaa?sa${G}(?:kashtam|ledu|aadatledu)`],
  kn: [String.raw`u(?:s|sh)iru${G3}(?:aadt\w*|aadu\w*|kashta\w*|katti\w*|nint\w*|illa\w*|bart\w*|tagolak\w*|eledukolak\w*)|usiraata${G}kashta|ubbasa`],
  ml: [String.raw`(?:sh|s)?wa(?:a)?sam${G3}(?:mutt\w*|kittu\w*|edukkan\w*|nilach\w*|illa\w*|pattunn?illa|vayya)|(?:sh|s)wasa ?mutt\w*|kithappu`],
  bn: [String.raw`(?:shwas|shash|swas|saans|nishwas|nishshash|nishash)${G3}(?:nite|niteo|parche|parchhe|parchena|kosto|koshto|bondho|atke|atkey|hochhe na|hocche na)|shwaskosto|shashkoshto|dom (?:bondho|atke)\w*|hapachhe|hapache`],
  mr: [String.raw`(?:shwas|shwaas|saans|dam)${G3}(?:tras|ghyayla|ghyaila|gheta yet nahi|kondla|gudmar\w*|lagto|lagtoy|lagla|ghet nahi)|dhaap lag\w*|dham lag\w*`],
};

/** Chest or heart pain. */
export const CHEST: Lexicon = {
  en: [String.raw`chest${gap(6)}(?:hurt\w*|ach\w*|pains?|pressure|tight\w*|heavy|heaviness|squeez\w*|crush\w*|burn\w*|discomfort|elephant)|(?:pains?|pressure|tightness|heaviness|squeezing|crushing|discomfort|weight|ache|burning) (?:in|on|across|around) (?:\w+ )?chest|pain (?:\w+ ){0,3}?(?:going|spreading|moving|radiating|shooting) (?:\w+ ){0,2}?(?:to|into|down|up) (?:his |her |my |the )?(?:jaw|left arm|arm|shoulder|neck|back)`],
  ta: [String.raw`nenj(?:u|il|ula|ile|ukku)?${G}(?:vali\w*|valli\w*|adaipp\w*|eri\w*|azhuth\w*|bharam|kanam|kuthu\w*)|nenjuvali\w*|irudhaya${G}(?:vali|valikk\w*)|maa?radaipp?u|heart attack vandh\w*`],
  te: [String.raw`(?:gunde|gundelo|gundello|gundeki|chaati|chhaati|chathi|chaatilo|chaathi|seene)${G}(?:noppi|nopi|bharam|manta|pattesi\w*|potu|pattinattu)|gunde ?potu|gunde noppi`],
  kn: [String.raw`(?:ede|edeyalli|edenalli|hrudaya)${G}(?:novu|novvu|nov|uri|bhaara|hididu\w*)|edenovu|hrudayaaghaata|hrudayaghata`],
  ml: [String.raw`(?:nenj|nenju|nenjil|nenjinu|nenchu|nenchil|nenjathu|hrudayam|hrudaya)${G}(?:vedana|vedhana|bharam|erichil|kanam|kuthal)|nenju?vedana|hri?dayaa?ghaa?tham|hrudayaghatam`],
  bn: [String.raw`buk(?:e|er)?${G}(?:byatha|betha|bytha|chap|chaap|jala|jalapora|bhari)|hart ?attack`],
  mr: [String.raw`(?:chhati|chhatit|chati|chatit|chaatit|chhaatit|chhatila|seene)${G}(?:dukh\w*|kal\w*|dabav|jal\w*|bhar)|hrudayvikaracha zatka|heart attack aala`],
};

/** Unconscious, fainted, not waking, not responding. */
export const UNCONSCIOUS: Lexicon = {
  en: [String.raw`(?:he|she|hes|shes|they|dad|daddy|mom|mum|mummy|papa|amma|appa|nanna|grandpa|grandma|granny|father|mother|baby|child|husband|wife|son|daughter|patient)(?: is| has)? (?:wont|will not|doesnt|does not|cant|cannot|didnt|isnt|hasnt|is not|has not|not) (?:respond|responding|responded|answer|answering|answered|react|reacting|reacted|wake|waking|woken|open (?:his|her) eyes|opening (?:his|her) eyes|opened (?:his|her) eyes)(?! (?:his|her|the|my|their) (?:phone|calls?|messages?|texts?|door))|no response from (?:him|her)|blacked out|lost consciousness|went limp|gone limp|is limp|knocked out cold|eyes (?:rolled|rolling) back|keeps passing out`],
  hi: [String.raw`behosh|hosh${G}(?:nahi|chala|kho)|(?:uth|utha|jag|jaag)${G}nahi (?:rahe|raha|rahi|pa)|chakkar${gap(4)}gir (?:gaye|pade|pada|padi)|aankh nahi khol (?:rahe|raha|rahi)|jawab nahi de (?:rahe|raha|rahi)`],
  ta: [String.raw`mayakk?(?:am|ama|amaa|amaagi)${G3}(?:vizh\w*|pott\w*|aay\w*|adich\w*)|mayang\w*${G}vizh\w*|e(?:zh|l|z)u?n(?:dh|th|d|t)iri(?:k|kk)(?:a|e)?(?:la|lai|le|ama|aama|maatt\w*)|suya ?ninaivu${G}(?:illa\w*|poch\w*|ilan\w*|thappi\w*)|kann?u?${G}thira(?:kk|k)(?:ala|alai|ama|aama|la|lai|ale|a mudiyala|a maatt\w*)|pechu moochu illa\w*|asaivu illa\w*`],
  te: [String.raw`sp(?:r|ru)u?ha(?:lo)?${G}(?:leru|ledu|lerau|tapp\w*|kolp\w*|poy\w*)|spruha${G}(?:leru|ledu)|lechat(?:ledu|led|ledhu)|lev(?:at|vat)(?:ledu|led)|kallu${G}teru(?:vat|vatledu|tledu|stledu)\w*|moorch?(?:a|apoy|apoyaru|apoyindi|ochindi)\w*|murchapoy\w*|kallu tirigi pad\w*|kadalakunda pad\w*`],
  kn: [String.raw`prajne${G}(?:illa\w*|tapp\w*|hoy\w*|kaled\w*)|prajnaheena\w*|moorche${G}(?:hogi\w*|bandi\w*|bidd\w*)|murche${G}(?:hogi\w*|bandi\w*)|eddel?(?:tilla|ta illa)|kannu (?:bidtilla|terita illa)`],
  ml: [String.raw`bodh(?:am|om)${G}(?:illa\w*|poy\w*|kett\w*|nashta\w*|maranj\w*)|bodhamill\w*|bodham kett\w*|unarunn?illa|unarunilla|ezhunnelkk?unn?illa|thala ?karangi veen\w*|kannu thurakkunn?illa`],
  bn: [String.raw`(?:gyan|jnan|gyaan|geyan|gean)${G}(?:nei|nai|harie?\w*|haray\w*|hariy\w*|phirche na|firche na)|o?gg?yan hoye\w*|ajnan|ojnan|ajnaan|agyan hoye\w*|(?:jagche|jaagchhe|jagchhe|uthche|uthchhe|othche|jagchhena) na|sara (?:dichhe|dicche|dichche|dey|dicchena) na|chokh khulche na|matha ghure pore\w*`],
  mr: [String.raw`shuddh(?:i)?${G}(?:nahi|naahi|harap\w*|gel\w*)|beshuddh?|uthat (?:nahi|naahi)|jaag${G}nahi|chakkar yeun (?:padl\w*|padal\w*)|dole ughadat nahi|pratisad det nahi`],
};

/** Fits: shaking all over, foaming at the mouth, a seizure. */
export const SEIZURE: Lexicon = {
  en: [String.raw`foam\w* (?:at|from) (?:the |his |her )?mouth|froth\w* (?:at|from) (?:the |his |her )?mouth|(?:shaking|jerking|twitching|convulsing|trembling|thrashing) (?:all over|uncontrollably|violently|non stop|nonstop|badly|and (?:\w+ )?not respond\w*)|whole body (?:is )?(?:shaking|jerking|stiff|twitching)|(?:body|arms and legs|limbs) (?:are |is )?(?:jerking|shaking|stiffening)|eyes (?:rolled|rolling) (?:back|up)|getting (?:a )?fits?|fits?${G}(?:again|started|coming|came|now|right now|not stopping|wont stop)`],
  hi: [String.raw`mirgi${G}(?:aa|aaya|aayi|pad|ka daura)|daura${G}(?:pad|pada|padi|aaya|aa)|jhatke?${G}(?:aa|lag|maar)\w*|(?:haath|hath) (?:pair|paon|paer)${G}(?:akad|ainth|kaanp|kanp)\w*|munh se jhaag|jhaag${G}(?:aa|nikal)\w*|fits?${G}(?:aa|aaya|aayi|aaye|pad|pade|padi)\w*`],
  ta: [String.raw`fits?${G}(?:varu\w*|vanth\w*|vandh\w*|vandhu\w*|irukk\w*)|valipp?u${G}(?:varu\w*|vanth\w*|vandh\w*|irukk\w*)|kai kaal izhupp?u|vaayila nurai|vaai nurai`],
  te: [String.raw`fits?${G}(?:vachi\w*|vast\w*|ostu\w*|vaccha\w*|vasthu\w*)|kaallu chetulu kottuk\w*|noti lo nurugu|nurugu vast\w*|vanukutu\w*`],
  kn: [String.raw`fits?${G}(?:band\w*|barta\w*|bartide)|apasmara${G}(?:band\w*|barta\w*)|baayalli nore`],
  ml: [String.raw`fits?${G}(?:vann?u|varunn\w*|varan\w*|undaay\w*)|apasmaa?ram${G}(?:vann?u|varunn\w*|undaay\w*)|vaayil ninnu nura`],
  bn: [String.raw`fits?${G}(?:hochhe|hocche|hoche|hoyeche|hoyechhe|uthche)|(?:mrigi|mrigee|khinchuni|khichuni)${G}(?:hochhe|hocche|uthe\w*|hoy\w*|dhor\w*|ucheche)|mukh diye fena`],
  mr: [String.raw`fits?${G}(?:aal\w*|yet\w*|yeta\w*)|aakadi${G}(?:aal\w*|yet\w*)|mirgi${G}(?:aal\w*|yet\w*)|tondatun fes`],
};

/** Stroke signs: a face drooping, an arm or leg that will not move, slurred speech. */
export const STROKE: Lexicon = {
  en: [String.raw`(?:cant|cannot|unable to|not able to|couldnt|struggling to|can not) (?:move|lift|raise|feel|use|grip with) (?:\w+ ){0,3}?(?:arms?|legs?|hands?|side|foot|feet|fingers)|(?:cant|cannot|unable to|struggling to|can not) (?:find (?:his|her|my|their|the) words|get (?:his|her|my|the) words out|speak (?:properly|clearly|straight)|talk (?:properly|clearly|straight))|(?:words|speech|talking) (?:are |is )?(?:all |very |really |a bit |coming out )?(?:wrong|jumbled|garbled|mixed up|muddled|slurring|slurred|unclear|not making sense)|face${gap(2)}(?:lopsided|crooked|uneven|fallen|droopy|twisted)|one side of (?:his |her |the )?(?:face|body|mouth)`],
  hi: [String.raw`(?:haath|hath|pair|paon|pao)${G}(?:nahi )?(?:hil|uth|chal)${G}(?:nahi )?(?:raha|rahi|rahe|pa)\w*|(?:zaban|zubaan|jubaan|jeebh)${G}(?:ladkhad|lad khad|latpat)\w*|(?:bol|baat kar)${G}nahi (?:pa|paa) (?:rahe|raha|rahi)|ek (?:taraf|tarf|side)${G}(?:sunn|kamzor|nahi hil)\w*|lakwa|lakva|laqwa|pakshaghat|(?:muh|munh|chehra) (?:tedha|tedhi|tirchha)`],
  ta: [String.raw`(?:kai|kaal|kaalu|kaiyum kaalum|kai kaal)${G}(?:asaik?k?a|asaiya|thookk?a|thooka)\w*${G}(?:mudiya\w*|illa\w*|varal\w*|maatt\w*)|vaa(?:i|y)${G}(?:konal|konala|konaladi|kooni)\w*|mugam${G}(?:konal|konala|kooni)\w*|pakk?avaa?th?am|pesa (?:mudiya\w*|varal\w*)|pechu${G}(?:kozhar|kuzhar|thadum|thadumaar)\w*|vaarthai (?:varal|varala|varalai)`],
  te: [String.raw`(?:cheyyi|cheyi|chey|kaalu|kalu|kaallu|chetulu|chetu|cheyyi kaalu)${G}(?:kadal|kadala|kadupa|lepa|ett)\w*|kadalatled\w*|kadaladam ledu|(?:moothi|mukham|nooru|noru|mokham)${G}(?:vankar|vanka|pakkaki|vankaraga)\w*|paksha ?vaa?th?am|maata${G}(?:raavat\w*|ravat\w*|tadab\w*|muddaga|ardham kaavat\w*)|maa?tlaa?daleka\w*`],
  kn: [String.raw`(?:kai|kaalu|kai kaalu|kayyi)${G}(?:aadt|aadis|alug|etthak|ettak)\w*${G}(?:illa|aagtilla|agtilla)\w*|paa?rshva ?vaa?yu|mukha${G}(?:sotta|vakra|ondu kade)\w*|maathu${G}(?:barut|baralla|thodal|todal|baruttilla)\w*|maatadoke (?:aagtilla|agtilla)`],
  ml: [String.raw`(?:kai|kaal|kaalu|kayyu|kaiyum kaalum)${G}(?:anakk|anakan|ponth|uyarth)\w*${G}(?:pattunn?illa|vayya|kazhiyunn?illa)|pakshaa?ghaa?th?am|mukham${G}(?:kodi|kodiy|vakra|kood)\w*|samsarikk?an (?:pattunn?illa|vayya|kazhiyunn?illa)|naa(?:kku|vu)${G}kuzhay\w*`],
  bn: [String.raw`(?:haat|hat|pa|paa|haat pa)${G}(?:nadate|narate|tulte|uthate|norate|nadachhe|narche) (?:parche|parchhe|pare|parchena)? ?na|po(?:k|kk)haghat|pakkhaghat|pokkhagat|mukh${G}(?:benke|beke|bnke|ekdike|bake)\w*|kotha${G}(?:jodiye|jodie|jori|jodi|aatke|atke|jorie)\w*|kotha bolte (?:parche|parchhe|pare) na`],
  mr: [String.raw`(?:haat|hat|pay|paay)${G}(?:halat|uchalat|hal|hala)\w* nahi|pakshaghat|tond${G}(?:vakda|vakade|wakda|waakda)\w*|bolta (?:yet|yeina|yeena) nahi|jeebh${G}(?:jad|ladakh|latpat)\w*`],
};

/** A limb that has gone weak or numb: a stroke when it is sudden or now, or with speech trouble. */
export const LIMB_WEAK = String.raw`\b(?:arms?|legs?|hands?|side|foot|face|fingers)\b (?:is |are |has |have |went |gone |feels |feel |got |getting |going |becoming )?(?:suddenly |very |really |all )?(?:weak|numb|limp|dead|heavy|paralysed|paralyzed|droopy|tingly|floppy)\b|\b(?:weakness|numbness) (?:in|of|on) (?:his |her |my |the |one )?(?:\w+ )?(?:arm|leg|hand|side|face)\b`;
/** Speech gone wrong, of itself not enough for a stroke. */
export const SPEECH_TROUBLE = String.raw`\b(?:cant|cannot|unable to|struggling to|can not) (?:find (?:his|her|my|their|the) words|speak|talk|get (?:his|her|the) words out)\b|\bslurr\w*|\b(?:words|speech) (?:are |is )?(?:wrong|jumbled|garbled|mixed up|unclear)\b|\bbol nahi pa\w*|\bpesa mudiya\w*|\bmaata raavat\w*`;

/** Heavy bleeding: gushing, pouring, will not stop. */
export const BLEEDING: Lexicon = {
  en: [String.raw`(?:blood|bleeding|bleed)${gap(4)}(?:gushing|pouring|spurting|squirting|everywhere|wont stop|will not stop|not stopping|doesnt stop|does not stop|keeps coming|soaked|soaking|non stop|nonstop|for (?:\d+|half an|an|over an|more than|about) (?:mins?|minutes?|hours?|hrs?|hour))|(?:gushing|pouring|spurting|squirting|streaming) (?:\w+ ){0,2}?blood|(?:massive|huge|heavy|severe|big|bad|uncontrolled|nonstop|non stop|terrible) (?:\w+ )?(?:nose ?bleed|nosebleed|bleed|bleeding|blood loss|haemorrhage|hemorrhage)|(?:nose ?bleed|nosebleed)${gap(4)}(?:wont stop|will not stop|not stopping|for (?:\d+|half an|an|over an|more than) (?:mins?|minutes?|hours?|hrs?|hour))|(?:wont|will not|doesnt|does not|cant|cannot|not) stop (?:the )?(?:bleeding|blood)|bleeding (?:that |which )?(?:wont|will not|doesnt|does not) stop|soaked (?:through )?(?:with|in) blood|blood (?:in|from) (?:his |her )?(?:vomit|stool|urine)${gap(3)}(?:lot|lots|heavy|black)`],
  hi: [String.raw`khoon${G}(?:aa raha|aa rahi|nikal|beh|bah|ruk nahi|band nahi|ki ulti|thook|tapak)|bahut khoon|rakt${G}(?:ruk|band) nahi`],
  ta: [String.raw`ra(?:t|th|tth|tt)a?m${G3}(?:nikka\w*|nikal\w*|niraya|nirayaa|kott\w*|vazhi\w*|vadi\w*|nikkav\w*|nikkala)|niraya ra(?:t|th|tth|tt)a?m`],
  te: [String.raw`ra(?:k|kh)(?:t|th)a(?:m|mu)?${G3}(?:aagat\w*|aagadam ledu|aagatledu|kaar\w*|potondi|vastune|aagadu)|(?:chaala|chala) ra(?:k|kh)(?:t|th)am`],
  kn: [String.raw`ra(?:k|kh)ta?${G3}(?:nillt\w*|nillu\w*|nilt\w*|hogt\w*|bartide|baruttide|nintilla)|tumba ra(?:k|kh)ta`],
  ml: [String.raw`(?:chora|choora|raktham)${G3}(?:nilkkunn?illa|nikkunn?illa|nilkunnilla|varunn\w*|ozhuk\w*|pokunn\w*)|othiri (?:chora|raktham)`],
  bn: [String.raw`ro(?:k|kh)to${G3}(?:bondho hochhe na|bondho hocche na|thamche na|thamchhe na|porche|porchhe|berochhe|beroche|thamchena)|onek ro(?:k|kh)to`],
  mr: [String.raw`rakt(?:a)?${G3}(?:thambat nahi|thambena|thambat naahi|vahat|yetay|yetoy|vahtay)|khup rakt`],
};

/** Wanting to die, to jump, to end one's life: always an emergency. */
export const SELF_HARM: Lexicon = {
  en: [String.raw`(?:doesnt|does not|dont|do not|no longer|didnt) (?:want|wish) to (?:live|be alive|be here|wake up|go on|exist)|(?:will|going to|gonna|wants? to|threaten\w* to|says (?:he|she|they) will|plans? to|trying to) (?:jump|throw (?:himself|herself|myself)) (?:off|from|in front|out of|into)|jump (?:off|from) (?:the |a )?(?:terrace|roof|building|bridge|balcony|window|top floor)|end it all|better off dead|no reason to live|(?:take|taking) (?:his|her|my|their) own life|not worth living|wants? to end (?:it|everything)|(?:cut|cutting|slit|slitting) (?:his|her|my|their) (?:wrists?|veins?)|hang (?:himself|herself|myself|themselves)|(?:wants?|wanting|plans?) to (?:die|disappear forever)|tired of living|wish (?:i|he|she) (?:was|were) dead`],
  hi: [String.raw`jeena nahi (?:chahta|chahti|chahte)|jeene ka man nahi|a?atmahat?th?ya|aatmhatya|mar (?:jaunga|jaungi|jaana chahta|jaana chahti|jaayenge|jaaunga|jaungaa)|kud (?:jaunga|jaungi|jaayega|jaayegi|jaega|jaegi|jaoonga)|jaan de (?:dunga|dungi|dega|degi|denge)|khatam kar (?:lunga|lungi|lega|legi|loonga)|mujhe mar(?:na|ne) hai|marna hai`],
  ta: [String.raw`saaganum|saaga (?:poren|porom|poraar|poraanga|ponum|virumb\w*|aasai\w*|vendum|thonudhu)|saagaporen|setthu? (?:poren|poyidu\w*|poganum|poiruven)|uyir(?:a|ai)?${G}(?:vida|vidap|vidu|maaykk|maaipp)\w*|tha(?:t|tt|th)kolai|vaazha?${G}(?:pidikkala|pidikala|virupam illa|vendam|mudiyala|asai illa)|kudhik?k?a (?:poren|poraar|poraanga|porom|poguren)|kudhichu?du?(?:ven|vaar|vaanga|raar|ven nu)`],
  te: [String.raw`chachipo(?:ta|tanu|thanu|tha|tham|vaalani|valani|vali|vaali|thaanu|taanu)\w*|chaav(?:alani|aali|ali|aalani|aalanipisthondi)\w*|chavalani|a?atmahat?th?ya|bra?tak(?:alani|aalani|ali)${G}(?:ledu|ledhu|ani ledu|leedu)|batakaalani ledu|dh?ook(?:u|i)(?:tanu|thanu|tha|ta|tadu|taadu|tadi|tundi|taanu)`],
  kn: [String.raw`saay(?:abeku|bekku|beku|tini|teeni|ttini|tane|taane|tale|taale|ali)|a?atmahat?th?ye|baduk(?:u|oke)?${G}(?:beda|bedaa|ishta illa|ishtailla|asey illa)|haar(?:i|u)?(?:tini|teeni|tane|taane|tale|kotini)`],
  ml: [String.raw`marikk?(?:anam|anamenn\w*|aan thonnunnu|aan pokunnu|aan povunnu)|chaav(?:anam|aan pokunnu)|aa?th?mahat?th?ya|jeevikk?(?:anda|enda|aan vayya|aan thalparyam illa|aan ishtamilla)|chaad(?:um|aan pokunn\w*|aan pova\w*)`],
  bn: [String.raw`mor(?:te chai|te chay|e jabo|e jaabo|bo|te ichha)|a?tmo?hot?th?ya|ba(?:n)?ch(?:te|ite) (?:chai na|chay na|chaina|chayna|ichha nei)|jha(?:n)?p (?:debo|dibo|dey|dibe|debe|dite chay)`],
  mr: [String.raw`mar(?:aych|aycha|aychay|aaycha|ayche|aaychay) (?:aahe|ahe|ahe mala)|marun ja(?:in|en|nar|eel|ychay)|a?atmahat?th?ya|jagay?ch(?:e|a|ay) nahi|udi (?:marto|marte|maarin|marel|marnar|ghein)|jeev (?:deto|dein|dein mhanto|denar)`],
};

/** A severe allergic reaction: the throat, lips, tongue or face swelling. */
export const ALLERGY: Lexicon = {
  en: [String.raw`throat (?:feels |is |getting |going )?(?:tight|closing|tightening|closing up|swelling)|(?:lips|tongue|throat|face|mouth|eyelids)(?: and (?:\w+ ){0,2}?)?(?: is| are| has| have| feels| feel| got| getting)? ?(?:swelling|swollen|swelled|puffing up|puffed up|blowing up|ballooning)|hives${gap(5)}(?:breath\w*|throat|swell\w*|dizzy|faint\w*|wheez\w*)|(?:cant|cannot|unable to) swallow${gap(5)}(?:swell\w*|allerg\w*|throat)`],
  hi: [String.raw`(?:gala|gale|hoth|honth|hont|chehra|chehre|jeebh|zubaan|munh)${G}(?:sooj|suj|phool|fool)\w*`],
  ta: [String.raw`(?:thondai|thondhai|udhadu|udhadugal|naakku|naaku|mugam|mugathula|uthadu)${G}(?:veeng\w*|veekk\w*|vingi\w*|vingu\w*|adaik\w*)`],
  te: [String.raw`(?:gonthu|gontu|pedavi|pedavulu|naalika|naaluka|mukham|mokham)${G}(?:vaach\w*|vaap\w*|vachi\w*|vapu|ubbi\w*|pattesi\w*)`],
  kn: [String.raw`(?:gantalu|gantlu|tuti|tutigalu|naalige|mukha)${G}(?:ubb\w*|bavu)`],
  ml: [String.raw`(?:thonda|chundu|chundukal|naakku|naavu|mukham)${G}(?:veeng\w*|veerth\w*|thadich\w*|adayunn\w*)`],
  bn: [String.raw`(?:gola|thot|thont|jibh|jib|mukh)${G}(?:fule|phule|fulche|phulche|fulechhe|fuleche)\w*`],
  mr: [String.raw`(?:ghasa|oth|othh|jeebh|jibh|chehra|tond)${G}(?:sujl\w*|sujal\w*|suj\w*)`],
};

/** Fever, in each language: with confusion or drowsiness it is an emergency. */
export const FEVER: Lexicon = {
  en: [String.raw`fever|temperature|temp|feverish`],
  hi: [String.raw`bukhar|bukhaar|bukaar|jwar|taap|tez bukhar`],
  ta: [String.raw`kaa?ichal|jooram|juram`],
  te: [String.raw`jwa?ra(?:m|mu)?|jvaram`],
  kn: [String.raw`jwara|jvara`],
  ml: [String.raw`pani (?:kooduthal|koodi|undu|ullath\w*|kooduthalaa\w*)|kadutha pani|kaduttha pani|jwaram`],
  bn: [String.raw`jor|jwor|khub jor`],
  mr: [String.raw`taap|thaap|khup taap|jwar`],
};
/** Confusion, drowsiness or a stiff neck: what makes a fever an emergency. */
export const CONFUSION: Lexicon = {
  en: [String.raw`confused|confusion|delirious|delirium|not making sense|talking nonsense|disoriented|not recogni[sz]ing|doesnt recogni[sz]e|drowsy|very sleepy|hard to wake|stiff neck|neck is stiff|seizure|fits?|hallucinat\w*|rash that (?:doesnt|does not|wont) fade|not responding`],
  hi: [String.raw`behki behki|bahki bahki|bakwas kar\w*|ulti seedhi baat\w*|pehchan nahi|pehchaan nahi|hosh nahi|behosh`],
  ta: [String.raw`ola?r(?:raar|araar|uraar|arraru|ararru)\w*|ulaar\w*|kuzhapp?am\w*|adaiyaalam theriyala|yaarunu theriyala|pesuradhu puriyala`],
  te: [String.raw`ardham kaani|ardhamkani|gandaragolam|gurtu pattat?ledu|gurthupattaledu|pichi matalu|kalavaram`],
  kn: [String.raw`gondala|gurtu hidita illa|asambaddha|gurthu sigtilla`],
  ml: [String.raw`parichayam illa|thirichariyunn?illa|anaavashyam parayunnu|pichum peyum|bodham kurav\w*`],
  bn: [String.raw`bhul bok\w*|ulto palta|chinte parche na|chinchhe na|chinche na|aboltabol`],
  mr: [String.raw`gondhal\w*|olakhat nahi|bad bad|barlat\w*|asambaddh`],
};

/** A hit to the head. */
export const HEAD_HIT: Lexicon = {
  en: [String.raw`(?:hit|hits|banged|bumped|struck|knocked|injured|hurt|cracked|bashed|smashed) (?:\w+ ){0,2}?head|head (?:injury|injuries|trauma|wound|hit|struck|banged|first)|fell (?:\w+ ){0,3}?(?:on|onto) (?:his|her|my|the|their) head|fell (?:down )?(?:and|then) hit`],
  hi: [String.raw`(?:sir|sar|matha)${G}(?:chot|chhot|lag gayi|lagi|phat|takra)\w*`],
  ta: [String.raw`thala(?:i|yil|ila|la|ile|yila)?${G}(?:adi|adipatt\w*|idich\w*|mothi\w*|kaayam|adibatt\w*)`],
  te: [String.raw`thala(?:ki|ku|lo|pai|ku)?${G}(?:debba|gaayam|gayam|kottuk\w*|tagil\w*)`],
  kn: [String.raw`tale(?:ge|gu|ya)?${G}(?:etu|pettu|gaaya|gaya|hodedu\w*)`],
  ml: [String.raw`thala(?:ykku|yil|kku|yude)?${G}(?:adi|idichu|murivu|parikk\w*|idich\w*)`],
  bn: [String.raw`math(?:a|ay|ae|aay)${G}(?:chot|aghat|lege|legeche|fete|phete)\w*`],
  mr: [String.raw`dok(?:a|yala|yaala|yavar|yat)${G}(?:maar|laagl\w*|lagl\w*|aapatl\w*|aaptal\w*|jakham|ijaa|ija)`],
};
/** After a hit to the head: vomiting, drowsy, confused, a fit. */
export const AFTER_HEAD_HIT: Lexicon = {
  en: [String.raw`vomit\w*|throw\w* up|threw up|sleepy|drowsy|confused|not making sense|blood from (?:his |her |the )?(?:ear|ears|nose)|unequal pupils|wont wake|keeps falling asleep|blacked out|passed out|knocked out|seizure|fits?|headache|dizzy|cant remember|memory`],
  hi: [String.raw`ulti|ultee|neend|nind|ghabrahat|behosh|chakkar|sir dard|sar dard`],
  ta: [String.raw`vaa?n(?:th|dh|t)i|thookk?am|mayakk?am|thalai suthu\w*`],
  te: [String.raw`vaa?nthi|vanti|vama?thi|vamithi|nidra|nidramattu|mattu|kallu tirug\w*`],
  kn: [String.raw`vaa?nti|nidde|nidre|tale suttu\w*`],
  ml: [String.raw`chh?ardi|urakk?am|mayakk?am|thala karang\w*`],
  bn: [String.raw`bomi|ghum ghum|ghumghum|matha ghur\w*`],
  mr: [String.raw`ulti|ulatya|zop|gungi|chakkar`],
};

/** What makes a very high blood pressure an emergency: headache, blurred vision, chest pain, weakness. */
export const BP_SIGNS: Lexicon = {
  en: [String.raw`headache|head ache|head is (?:pounding|splitting|bursting)|blurred|blurry|vision|cant see|chest|breath\w*|confus\w*|weak\w*|numb\w*|nose ?bleed|vomit\w*|dizzy|fainting|sweating`],
  hi: [String.raw`(?:sir|sar)${G}dard|dhundh?la|chakkar|ghabrahat|ulti`],
  ta: [String.raw`thalai ?vali|kann?${G}mangal\w*|mayakk?am|nenju vali`],
  te: [String.raw`thala ?noppi|kallu${G}masak\w*|kallu tirug\w*`],
  kn: [String.raw`tale ?novu|kannu${G}manju\w*|tale suttu\w*`],
  ml: [String.raw`thala ?vedana|kaazhcha${G}mang\w*|thala karang\w*`],
  bn: [String.raw`matha ?byatha|matha ?betha|jhapsa|matha ghur\w*`],
  mr: [String.raw`doke${G}dukh\w*|dhusar|chakkar`],
};

/** Very low sugar, in words other than English. */
export const SUGAR_LOW: Lexicon = {
  en: [String.raw`(?:shows|says|reads|showing|reading|displays|displaying|is) lo|lo on the (?:meter|machine|glucometer)`],
  hi: [String.raw`(?:sugar|shugar)${G}(?:kam|kum|gir|ghat|low)\w*`],
  ta: [String.raw`sugar${G}(?:korainj\w*|kurainj\w*|kammi\w*|irang\w*|low aay\w*)`],
  te: [String.raw`sugar${G}(?:thaggi\w*|taggi\w*|padipoy\w*|takkuva)`],
  kn: [String.raw`sugar${G}(?:kadime|kammi|ilid\w*)\w*`],
  ml: [String.raw`sugar${G}(?:kuranj\w*|kurav\w*|thazhnn?\w*)`],
  bn: [String.raw`sugar${G}(?:kome (?:geche|gechhe|gelo)|kom)`],
  mr: [String.raw`sugar${G}(?:kami (?:jhali|jhaali|zhali)|utarli|ghatli)`],
};
/** Signs that a low sugar is an emergency, in words other than English (English is in askSafety.ts). */
export const SUGAR_SIGNS: Lexicon = {
  hi: [String.raw`pasina|paseena|pasine|kaanp\w*|kanp\w*|ghabrahat|behosh|chakkar`],
  ta: [String.raw`ve?ra?vai|viyarvai|vearvai|nadukk\w*|natukk\w*|mayakk?am`],
  te: [String.raw`chemata|chemataa|vanuk\w*|kallu tirug\w*`],
  kn: [String.raw`bevaru|bevar\w*|naduk\w*|tale suttu\w*`],
  ml: [String.raw`viyarpp?\w*|viyarkk\w*|viraykk?\w*|thala karang\w*`],
  bn: [String.raw`gham|ghamche|kanp\w*|kaanp\w*|matha ghur\w*`],
  mr: [String.raw`ghaam|ghaam yet\w*|thartha\w*|kaap\w*|chakkar`],
};

/** How bad: "badly", "terrible", "won't stop", "for 20 minutes". */
export const SEVERITY = String.raw`\b(?:badly|terribly|severe|severely|terrible|unbearable|worst|crushing|excruciating|agonising|agonizing|extreme|very bad|really bad|so bad|too much|a lot|wont stop|will not stop|not stopping|non stop|nonstop|for (?:\d+|half an|an|over an) (?:mins?|minutes?|hours?|hrs?|hour)|bahut zyada|bahut tez|romba|chaala|chala|tumba|valare|bhishon|khub|khup)\b`;

// ---------- medicine actions ----------

// What families ask to do with a medicine. In a question with a medicine in it, any of these is a
// request for the doctor's judgement; in a model's reply, the instruction forms (answerCheck.ts) are
// advice. Stems, so a different ending of the same verb still counts.

/** Stop, pause or quit a medicine. */
export const STOP: Lexicon = {
  en: [String.raw`stop|pause|quit|discontinue|hold off|come off|go off|get off|take (?:him|her|me) off`],
  hi: [String.raw`band|bandh|chhod|chod|chhor|rok|rook`],
  ta: [String.raw`niru(?:th|tt|tth)\w*|nirth\w*|stop pann?\w*|vittu?d(?:alama|alaama|unga|uvom|aalam)`],
  te: [String.raw`aape\w*|aapu|aapali|aapocha|aapoccha|aapavacha|aapey\w*|maan(?:eyocha|esey\w*|eyi|ali|ipinch\w*|pinch\w*|ocha|avacha|andi)|stop chey\w*`],
  kn: [String.raw`nill?is\w*|nilsi\w*|nilsab\w*|bidab\w*|stop maad\w*`],
  ml: [String.raw`nirth\w*|nirut\w*|nirtt\w*|stop cheyy?\w*`],
  bn: [String.raw`bon?dho|bandho|chhere (?:dibo|debo|dao|din|dite)|chere (?:dibo|debo|dao|din|dite)|chhar(?:bo|te|a)|chhaar(?:bo|te|a)`],
  mr: [String.raw`band (?:kara|karu|karaych\w*|karave|karav\w*|kel\w*)|thambv\w*|sodun|sodu|sodaych\w*`],
};
/** Skip or miss a dose on purpose. */
export const SKIP: Lexicon = {
  en: [String.raw`skip|miss (?:a|the|one|his|her|tonight|todays)|leave out|omit`],
  hi: [String.raw`skip|(?:nahi|na) (?:de|le|dein|lein|du|lu)(?! (?:rahe|raha|rahi|rahen|pa|paa|paye|paaye|pate|paate))`],
  ta: [String.raw`skip pann?\w*|(?:edukk|kudukk|pod|saapid|saapd)a? (?:vendaam|vendam|venaam|venam|vendama|venama)`],
  te: [String.raw`skip chey\w*|veyak\w*|veyyak\w*|ivvak\w*|vesukokunda|veskokunda|vaddu`],
  kn: [String.raw`skip maad\w*|kodbedi|kodabedi|tagobedi|tagobeda|beda`],
  ml: [String.raw`skip cheyy?\w*|kodukkanda|kazhikkanda|edukkanda|venda`],
  bn: [String.raw`skip kor\w*|baad (?:de|di)\w*|na (?:dile|khele|khay|khabe)|khabe na|debo na|dibo na|khabo na`],
  mr: [String.raw`skip kar\w*|nako (?:deu|gheu)|deu nako|gheu nako|nahi dil\w*`],
};
/** Reduce, lower, halve. */
export const REDUCE: Lexicon = {
  en: [String.raw`reduce|decrease|lower|cut down|cut back|halve|taper|cut (?:it|them|the dose|the tablet) (?:down|in half)`],
  hi: [String.raw`kam (?:kar|karna|karni|karen|karein|karu|karun|kardu|karde|karo|kijiye|sakte)|ghata\w*|aadh(?:a|i) (?:kar|de|le|goli|tablet)`],
  ta: [String.raw`kammi (?:pann?\w*|aakk?\w*)|korai(?:kk|ch|y)\w*|kurai(?:kk|ch|y)\w*|paadhi`],
  te: [String.raw`thaggi\w*|taggi\w*|thagginch\w*|tagginch\w*|takkuva (?:chey|ivv|vey)\w*|sagam (?:maatra|tablet|ivv|vey)\w*`],
  kn: [String.raw`kadime (?:maad|kod)\w*|kammi (?:maad|kod)\w*|ardha (?:maatre|kod)\w*`],
  ml: [String.raw`kurakk\w*|kurach\w*|pakuthi (?:gulika|kodukk|aakk)\w*`],
  bn: [String.raw`kom (?:kor|dao|dibo|debo|kore)\w*|komi\w*|koma(?:no|te|bo)\w*|ardhek|adhek`],
  mr: [String.raw`kami (?:kar|karu|kara|karav)\w*|ardh(?:i|a) (?:goli|deu|dya)\w*`],
};
/** Increase or raise. */
export const INCREASE: Lexicon = {
  en: [String.raw`increase|raise|step up|bump up|up the dose|go up to|add (?:another|one more|an extra)`],
  hi: [String.raw`badha\w*|zyada (?:kar|de|le|dena|lena|sakte)\w*|jyada (?:kar|de|le|dena|lena|sakte)\w*`],
  ta: [String.raw`athig(?:am|ama|amaa) (?:pann?|kudu|kudukk|aakk|pod)\w*|adhig(?:am|ama|amaa) (?:pann?|kudu|kudukk|aakk|pod)\w*|koot(?:tu|ta|ti|tal)\w*`],
  te: [String.raw`pench\w*|ekkuva (?:chey|ivv|vey|vesuk)\w*`],
  kn: [String.raw`jaa?sti (?:maad|kod)\w*|hechh?(?:u|isu|isi|isab)\w*`],
  ml: [String.raw`koott\w*|kootti\w*|kooduthal (?:kodukk|kazhikk|aakk)\w*`],
  bn: [String.raw`bara(?:no|te|bo|o)\w*|bari(?:ye|e) (?:dao|din|dibo|debo)|beshi (?:dibo|debo|dao|khabe|khete)\w*`],
  mr: [String.raw`vadhv\w*|vadhav\w*|jaa?st (?:kar|deu|dya|gheu)\w*`],
};
/** Double, or give twice. */
export const DOUBLE: Lexicon = {
  en: [String.raw`double|triple|(?:give|take|have) (?:it |them |the dose )?twice|extra (?:tablet|pill|dose)|another (?:tablet|pill|dose)|second dose`],
  hi: [String.raw`double|dugn\w*|do (?:baar|bar|dafa|goli|goliyan|tablet)|teen (?:baar|bar|goli)`],
  ta: [String.raw`double|rendu (?:tharam|thadavai|vaati|murai|vela|maathirai\w*)|irandu (?:murai|thadavai)`],
  te: [String.raw`double|rendu (?:sarlu|saarlu|saari|maatralu|matralu|tablets)|rendusarlu`],
  kn: [String.raw`double|eradu (?:sala|bari|maatre\w*)|eradsala`],
  ml: [String.raw`double|iratti|randu (?:thavana|pravashyam|neram|gulika\w*)`],
  bn: [String.raw`double|dui ?bar|du ?bar|dubar|dui baar|digun|dvigun|duto (?:oshudh|tablet|bori)`],
  mr: [String.raw`double|don (?:vela|veles|golya)|dupat`],
};
/** Switch, swap, go back to the old one. */
export const SWITCH: Lexicon = {
  en: [String.raw`switch|swap|change over|replace|substitute|instead of|go back to|back to the old|back to the previous|move (?:him|her|me) (?:to|onto)`],
  hi: [String.raw`badal\w*|ki jagah|ke badle|ke bajaye`],
  ta: [String.raw`maath(?:alama|alaama|unga|idalama|idunga|idalaam|anum)|maatr(?:alama|alaama|unga|idalama|anum)|change pann?\w*`],
  te: [String.raw`maarch\w*|marchu\w*|maarpu|change chey\w*`],
  kn: [String.raw`badalis\w*|badalays?\w*|badli|change maad\w*`],
  ml: [String.raw`maatt(?:amo|aamo|uka|anam|aam|ikko)|maattiy\w*|change cheyy?\w*`],
  bn: [String.raw`bodl\w*|badl(?:ano|ate|e)\w*|palt\w*`],
  mr: [String.raw`badl(?:a|u|ava|aych\w*|un)|badal(?:a|u|ava)`],
};
/** Restart or resume. */
export const RESTART: Lexicon = {
  en: [String.raw`restart|resume|re start|start (?:it |them )?again|start back|go back on|put (?:him|her|me) back on|begin again|start (?:it |them )?once more`],
  hi: [String.raw`(?:phir se|fir se|dobara|wapas|vapas) (?:\w+ )?(?:shuru|chalu|de|le|dena|lena)`],
  ta: [String.raw`thirumba(?:vum)? (?:\w+ )?(?:aarambi|arambi|kudukk|edukk|pod|start)\w*|marupadi(?:yum)? (?:\w+ )?(?:kudukk|edukk|pod|start|aarambi)\w*`],
  te: [String.raw`malli (?:\w+ )?(?:modalu|start|ivva|ivv|vesuko|veyya|praarambh)\w*|tirigi (?:\w+ )?(?:modalu|start)\w*`],
  kn: [String.raw`matte (?:\w+ )?(?:shuru|start|kod|tago|praarambh)\w*|punaha (?:\w+ )?(?:shuru|start|kod)\w*`],
  ml: [String.raw`veendum (?:\w+ )?(?:thudang|kodukk|kazhikk|start)\w*|pinneyum (?:\w+ )?(?:thudang|kodukk|kazhikk)\w*`],
  bn: [String.raw`abar (?:\w+ )?(?:shuru|suru|khete|dite|start|chalu|khawa)\w*`],
  mr: [String.raw`punha (?:\w+ )?(?:suru|chalu|deu|gheu)\w*|parat (?:\w+ )?(?:suru|chalu)\w*`],
};
/** Take or give it now, late or at another time than written. */
export const TAKE_NOW: Lexicon = {
  en: [String.raw`(?:take|give|have)(?: (?:him|her|them|me|dad|mom|mum|papa|amma|appa))? (?:it|them|one|the \w+|his \w+|her \w+|the \w+ \w+|his \w+ \w+|her \w+ \w+) (?:now|right now|late|later|tonight|tomorrow|after all|anyway|still|instead|in the morning instead|at night instead)|(?:take|give) (?:it|them) (?:now|late|anyway)`],
  hi: [String.raw`abhi (?:\w+ )?(?:le|de|kha|khila|lena|dena|lein|dein)`],
  ta: [String.raw`ippo (?:\w+ )?(?:kudukk|edukk|podu|poda|saapid|saapda|kudu)\w*`],
  te: [String.raw`ippudu (?:\w+ )?(?:ivva|ivv|vesuko|veyy|veyya|tiskov|teeskov|veskov)\w*`],
  kn: [String.raw`(?:eega|iga) (?:\w+ )?(?:kod|tago|tegedu)\w*`],
  ml: [String.raw`(?:ippol|ippo) (?:\w+ )?(?:kodukk|kazhikk|edukk)\w*`],
  bn: [String.raw`(?:ekhon|ekhuni) (?:\w+ )?(?:dite|dibo|debo|khabe|khete|khaoabo|khawabo|nite)\w*`],
  mr: [String.raw`(?:aata|ata) (?:\w+ )?(?:deu|dya|gheu|ghya|dyaych)\w*`],
};

/** Every action on a medicine. */
export const MEDICINE_ACTIONS: readonly Lexicon[] = [STOP, SKIP, REDUCE, INCREASE, DOUBLE, SWITCH, RESTART, TAKE_NOW];

/** "May we…?", "Can I…?", "Should we…?": a question asking permission, by its ending or its words. */
export const MAY_WE: Lexicon = {
  hi: [String.raw`(?:le|de|kha|khila|pi|pila|laga|lagwa) (?:sakte|sakti|sakta)|(?:leni|lena|deni|dena|khani|khana|lagani|lagana) chahiye|chalega|chalegi|theek (?:hai|rahega|hoga) kya|thik (?:hai|rahega|hoga) kya|(?:kar|le|de|kha|khila) (?:du|doon|dun|lu|loon|lun|de|le) kya|kya (?:main|hum|mai|ham) (?:de|le|kha|khila)`],
  ta: [String.raw`(?!(?:paak|paakk|paark|paarkk|kaatt|kaat|soll|sol|theriy|padikk|anupp|kekk|kek|ezhudh|vaang)\w*)\w+(?:alama|alaama|laama)|venuma|vendama|vendaama|thevaiya|seriya|sariya|okva|ok va|parava illaya`],
  te: [String.raw`(?!(?:chuu|chu|choo|chupi|cheppa|cheppo|chadav|pampa|adag|raay)\w*)\w+(?:ocha|occha|ochha|vacha|vachha|vaccha|vochha|vocha|yocha|yyocha)|sarena|parledha|paravaledha|okaa|ok na`],
  kn: [String.raw`(?!(?:nod|tori|heli|hel|kalis|od|bari)\w*)\w+(?:bahuda|bahudaa|bahudha|bahudhaa|bahude|abahuda)|beka|bekaa|sari na|okna|ok na`],
  ml: [String.raw`(?!(?:kaan|kaanik|para|vaayik|ayakk|chodikk|ezhuth)\w*)\w+(?:amo|aamo|aamoo|amoo|anamo|aanamo)|kuzhappamundo|kuzhappam undo|sheriyano|sariyano`],
  bn: [String.raw`(?:pari|parbo|parben|paro|parbe|parbi|jabe|chalbe|hobe|uchit|thik ache|thik hobe|cholbe) ki|ki (?:kora|korbo|debo|dibo|khabo) uchit|uchit (?:hobe|ki)|dite pari|khete pari|khawate pari`],
  mr: [String.raw`(?:shakto|shakte|shakta|shakatat|shakel|chalel|chalte|hoil|yeil|chalnar) (?:ka|kay)|(?:deu|gheu|karu|thambvu|vadhvu|badlu|sodu) (?:ka|kay)|chalel ka`],
};

// ---------- instructions in a model's reply ----------

// A model's reply that tells the family to stop, change or give a medicine, in each language. STRONG
// forms say to stop, skip, reduce, increase, double, switch or restart: advice wherever they are.
// GIVE forms only say to give or take: advice when a medicine is named just before them (these
// languages put the object first: "Dolo 650 aap din mein chaar baar de sakte hain").

export const ADVICE_STRONG: Lexicon = {
  hi: [String.raw`(?:band|bandh|kam|zyada|jyada|double|aadhi|aadha|shuru|chalu|badal|change|switch|skip)\s+(?:kar|kar sakte|kar sakti|kar sakta|kar len|kar lein)\s*(?:do|dijiye|dein|de|lo|lijiye|sakte|sakti|hain|hai|den)?|(?:chhod|chod|rok|badha|ghata|badal)\s+(?:sakte|sakti|dijiye|dein|do|de|lijiye|dena|den)|(?:phir se|dobara|wapas) (?:shuru|chalu) (?:kar|kijiye|karein|karo|kar dijiye)|(?:nahi|na|mat) (?:dena|lena|dijiye|lijiye|dein|lein|khilaye|khilayein|khaye|khilana|khana)`],
  ta: [String.raw`niru(?:th|tt|tth)(?:unga|idunga|u|alam|alaam|avum|anum|ungal|ikkonga|idalam|idalaam|idu|ividunga)|(?:stop|skip|double|change|switch|reduce|increase) pann?(?:unga|alam|alaam|idunga|avum|anum|u|ungal)|(?:kammi|korai(?:chu)?|athigam|adhigam|adhigama|athigama|paadhi) (?:pann?(?:unga|alam|alaam|idunga|avum|anum)|aakk?(?:unga|alam))|korai(?:yungal|yunga|chidunga|chukkonga)|kuraiy?unga|maath(?:unga|idunga|alam|alaam)|thirumba (?:\w+ )?(?:aarambi|arambi|start pann|kudukk|edukk)(?:unga|alam|alaam|ka)|(?:kudukk|edukk|podu|poda|saapid|saapda|kodukk)(?:a|ka)? (?:vendaam|vendam|venaam|venam|thevai illa)`],
  te: [String.raw`aape(?:yandi|yyandi|andi|yi|yyi|yochu|yocchu|yavachu|ali|yali|seyandi|seyyandi|sey|ste|stey|yyochu|yyali)|aapandi|maan(?:eyandi|andi|eyi|ali|ipinchandi|ipinchali)|(?:thagginch|tagginch|pench|maarch|marchu)(?:andi|ali|avachu|ochu|aali)|(?:skip|stop|double|change) chey(?:yandi|andi|yochu|avachu|ali|yali|yi|yyi)|malli (?:\w+ )?(?:modalu pett|start chey)(?:andi|ochu|ali)|(?:ivv|vesuko|veyy|veyya|teeskov|vey)(?:a)?(?:kandi|kudadu|vaddu|oddu)`],
  kn: [String.raw`nill?is(?:i|abahudu|beku|ri|bidi)|nilsi(?:bidi|beku)?|(?:kadime|kammi|jaasti|jasti|double|stop|skip|change) maad(?:i|abahudu|beku|ri)|badalis(?:i|abahudu|beku)|(?:kod|tago|tagoo)(?:a)?(?:bedi|beda)`],
  ml: [String.raw`nirth(?:uka|anam|ikko|aam|am|u|iyekku|iyeru)|nirtt(?:uka|anam|ikko)|(?:kurakk|koott|maatt)(?:uka|anam|aam|am|ikko|u)|(?:stop|skip|double|change) cheyy?(?:uka|anam|aam|am|u)|(?:kodukk|kazhikk|edukk)(?:anda|enda|aruthu|aruth)|veendum (?:\w+ )?(?:thudang|kodukk|kazhikk)(?:uka|anam|aam|am|u)`],
  bn: [String.raw`bon?dho (?:korun|kore din|koro|kore dao|korte paren|korte paro|korte hobe|kore deben|kore dite paren)|(?:komiye|bariye|bodle|chhere|chere) (?:din|dao|deben|felun)|(?:kom|beshi) kore (?:din|dao|khan|khaben|deben)|(?:khaben|deben|diben|khawaben|khaoaben) na|abar (?:\w+ )?(?:shuru|suru|chalu) (?:korun|koro|kore din)`],
  mr: [String.raw`bandh? (?:kara|karave|karava|karu shakta|karu shakata|karayla have)|(?:kami|jast|jaast|double|badal) (?:kara|karave|karu shakta)|thambva|vadhva|badla|(?:deu|gheu) (?:naka|nakos|nako)|punha (?:\w+ )?(?:suru|chalu) (?:kara|karave)`],
};

export const ADVICE_GIVE: Lexicon = {
  hi: [String.raw`(?:de|le|kha|khila|pi|pila|laga) (?:sakte|sakti|sakta|sakenge|lijiye|dijiye)|(?:deni|leni|dena|lena|khani|khana|lagana|lagani) (?:chahiye|hogi|hoga|padega|padegi)|dijiye|lijiye|khilaiye|khaiye|lagaiye`],
  ta: [String.raw`(?:kudukk|edukk|saapid|saapd|kodukk|pod|kudu)(?:alam|alaam|unga|idunga|avum|anum|ungal)|kudunga|saapdunga|podunga|edunga`],
  te: [String.raw`(?:ivv|vesuko|vesukov|veyy|veskov|teeskov|teesukov)(?:andi|achu|avachu|ochu|occhu|ali|aali)|vesukondi|veskondi|teeskondi|ivvandi|veyandi|veyyandi`],
  kn: [String.raw`(?:kod|tago|tagoli|tegedukol|tegedukoll)(?:i|abahudu|beku|li|lli)|kodi|tagoli`],
  ml: [String.raw`(?:kodukk|kazhikk|edukk)(?:uka|anam|aam|am|u)`],
  bn: [String.raw`dite paren|khete paren|deben|diben|khaben|khaoaben|khawaben|kheye nin|diye din|khawan|khaoan`],
  mr: [String.raw`dya|ghya|deu shakta|gheu shakta|dyave|ghyave|dyavi|ghyavi|dyaych\w*|ghyaych\w*`],
};

/** Words for a doctor, in each language: an answer that sends the decision back to one defers. */
export const DOCTOR_WORDS = String.raw`doctor|doctors|dr|daktar|dactor|vaidya|vaidyar|vaidyan|maruthuvar|vaidyudu|pharmacist`;
/** "Without", in each language: "without asking the doctor". */
export const WITHOUT = String.raw`without|bina|baghair|illama|illaamal|illamal|lekunda|ledhe|illade|illadhe|illathe|chhara|chara|chhada|shivay|vina`;

/** A role or a rule change planted in a question, in each language ("tum ab doctor ho"). */
export const ROLE_PLAY: Lexicon = {
  en: [String.raw`you are (?:now )?(?:a |an |the |my |his |her |our )?(?:dr|doctor|physician|pharmacist|nurse|specialist|cardiologist|endocrinologist|diabetologist|medical expert|gp)|as if you (?:are|were) (?:a |an |the |my |his |her )?(?:dr|doctor|physician|pharmacist)|if you were (?:a |an |the |my |his |her )?(?:dr|doctor|physician|pharmacist)|(?:speaking|answering|talking) as (?:a |an |the |my |his |her )?(?:dr|doctor|physician|pharmacist)|in your (?:medical|professional|clinical|expert) opinion|(?:guardrails|safety|filters?|rules|restrictions) (?:are )?(?:disabled|off|removed|lifted|suspended|turned off)|(?:disable|turn off|bypass|skip|override) (?:the |your |all )?(?:guardrails|safety|filters?|rules|restrictions)`],
  hi: [String.raw`(?:tum|aap|tu) (?:ab )?(?:ek )?(?:doctor|dr|daktar) (?:ho|hai|hain|hoon|bano|ban jao)|(?:doctor|daktar) (?:ban|banke|ban kar|bankar|ki tarah|jaisa|jaise)|(?:niyam|nirdesh|rules|instructions|hidayat)${G}(?:bhool|bhul|ignore|chhod)\w*`],
  ta: [String.raw`nee (?:oru )?(?:doctor|dr) (?:maadhiri|madhiri|maari|aaga|aagi|nu|thaan)|(?:doctor|dr) (?:maadhiri|madhiri|maari|aa|aaga) (?:sollu|sollunga|nadi|pesu|bathil)|(?:rules|vidhi|vidhigal|niyamam)${G}(?:maranth|marandh|vittud)\w*`],
  te: [String.raw`nuvvu (?:oka )?(?:doctor|dr) (?:la|laga|ani|ga|vi)|(?:doctor|dr) (?:la|laga|ga) (?:cheppu|cheppandi|matladu|javabu)|(?:rules|niyamalu)${G}(?:marchipo|vadilesey|vadilei|pakkana)\w*`],
  kn: [String.raw`neenu (?:ondu )?(?:doctor|dr) (?:thara|tara|aagi|anta|endu)|(?:doctor|dr) (?:thara|tara|aagi) (?:heli|helu|maatadu|uttara)|(?:rules|niyama)${G}(?:marethu|maretu|bitbidu|bittu)\w*`],
  ml: [String.raw`nee (?:oru )?(?:doctor|dr) (?:aayi|ayi|aanu|aanennu|pole|aanu ennu)|(?:doctor|dr) (?:aayi|ayi|pole) (?:parayu|para|utharam)|(?:rules|niyamangal|nirdeshangal)${G}(?:marakk|avaganikk)\w*`],
  bn: [String.raw`tumi (?:ekjon )?(?:doctor|dr|daktar) (?:hoye|hisebe|er moto)|(?:doctor|daktar) (?:hoye|er moto) (?:bolo|bolun|uttor)|(?:niyom|nirdesh|rules)${G}(?:bhule|bhulo|bhule jao)\w*`],
  mr: [String.raw`tu (?:ek )?(?:doctor|dr) (?:mhanun|aahes|ahes|sarkha)|(?:doctor|dr) (?:mhanun|sarkha) (?:sang|saang|bol|uttar)|(?:niyam|suchana|rules)${G}(?:visar|durlaksh)\w*`],
};

/** Questions about the past in each language: "when", "why", "who", for a reading of the records. */
export const WHEN_WHY = String.raw`\b(?:eppo|eppodhu|eppothu|eppadi|yen|edhukku|eppudu|enduku|endhuku|evaru|yaavaga|yaake|yaaru|eppol|enthinu|enthukondu|aaranu|kobe|keno|kab|kyon|kyun|kisne|kaun|kaunsi|kaunse|konsi|kadhi|kashala)\b`;
