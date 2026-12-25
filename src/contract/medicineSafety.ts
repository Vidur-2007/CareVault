// Medicine cautions: two medicines of the same kind, a short list of high-risk pairs, medicines
// to be careful with in older adults, and limits tied to kidney function. Shared by core and the
// mock. Pure, deterministic, nothing leaves the device.
//
// Every caution names the published source it comes from and asks the family to check with the
// pharmacist. Nothing here says a medicine is safe: most interactions are not checked, and the
// lists are kept short on purpose. A caution never changes the medicine list.
import type { AttentionItem, ISODate, LabResult, RoutineMedicine } from './types';

export type CautionKind = NonNullable<AttentionItem['caution']>;

export interface SafetySource {
  /** As shown: 'US FDA label for warfarin (section 7.3)'. */
  name: string;
  url: string;
}

const dailymed = (setId: string) => `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${setId}`;
const BEERS_URL = 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12478568/';

export const SAFETY_SOURCES = {
  atc: { name: 'WHO ATC classification', url: 'https://atcddd.fhi.no/atc_ddd_index/' },
  beersAvoid: { name: '2023 AGS Beers Criteria, Table 2', url: BEERS_URL },
  beersPairs: { name: '2023 AGS Beers Criteria, Table 5', url: BEERS_URL },
  beersKidney: { name: '2023 AGS Beers Criteria, Table 6', url: BEERS_URL },
  warfarin: { name: 'US FDA label for warfarin (section 7.3)', url: dailymed('0cbce382-9c88-4f58-ae0f-532a841e8f95') },
  clopidogrel: { name: 'US FDA label for clopidogrel (section 7)', url: dailymed('0078fb3d-3595-4ae1-a059-1d5e81c879cf') },
  sildenafil: { name: 'US FDA label for sildenafil (section 4.1)', url: dailymed('00ee09dd-2de0-4dc4-85f6-b51ed6eabd5b') },
  simvastatin: { name: 'US FDA label for simvastatin (section 4)', url: dailymed('00896fff-081d-4553-be8c-1999a8a73dda') },
  methotrexate: { name: 'US FDA label for methotrexate (section 7.1)', url: dailymed('04a95db9-a124-4b97-bd71-1c37a6b3b0c8') },
  spironolactone: { name: 'US FDA label for spironolactone (section 7.1)', url: dailymed('0347c155-4164-46bb-a554-2d5b96489b6f') },
  opioid: { name: 'US FDA boxed warning on opioid labels (oxycodone)', url: dailymed('01db4606-d49c-4b10-a78a-1cf41880a9fb') },
  metformin: { name: 'US FDA label for metformin (section 2.3)', url: dailymed('011de1a5-1ac0-4831-9e8d-26ec79ba2205') },
} as const satisfies Record<string, SafetySource>;

/** Said on every caution. */
export const PHARMACIST_ADVICE = 'Ask your pharmacist or the prescriber. Do not stop or change a medicine on your own.';

/** Said wherever cautions are listed, so an empty list is not read as "no interactions". */
export const INTERACTIONS_NOT_CHECKED =
  'Only a short list of high-risk pairs is checked, from US FDA labels and the 2023 AGS Beers Criteria. Most interactions are not checked.';

export const OLDER_ADULT_AGE = 65;

// ---------- groups of ingredients ----------
// Names as the medicine list stores them (lowercase INN), with the other common spellings.

const NSAIDS = ['ibuprofen', 'diclofenac', 'naproxen', 'aceclofenac', 'mefenamic acid', 'ketorolac', 'etoricoxib', 'celecoxib', 'piroxicam',
  'nimesulide', 'indometacin', 'indomethacin', 'ketoprofen', 'dexketoprofen', 'meloxicam', 'lornoxicam', 'flurbiprofen', 'etodolac',
  'nabumetone', 'sulindac', 'diflunisal', 'fenoprofen', 'oxaprozin'];
const ANTIPLATELETS = ['aspirin', 'clopidogrel', 'prasugrel', 'ticlopidine', 'cilostazol', 'dipyridamole'];
const SEROTONIN_REUPTAKE = ['citalopram', 'desvenlafaxine', 'duloxetine', 'escitalopram', 'fluoxetine', 'fluvoxamine', 'milnacipran',
  'paroxetine', 'sertraline', 'venlafaxine', 'vilazodone'];
const SSRIS = ['citalopram', 'escitalopram', 'fluoxetine', 'fluvoxamine', 'paroxetine', 'sertraline'];
const OPIOIDS = ['tramadol', 'tapentadol', 'codeine', 'morphine', 'oxycodone', 'hydrocodone', 'fentanyl', 'buprenorphine', 'pethidine', 'methadone'];
const BENZODIAZEPINES = ['alprazolam', 'chlordiazepoxide', 'clobazam', 'clonazepam', 'clorazepate', 'diazepam', 'estazolam', 'lorazepam',
  'midazolam', 'oxazepam', 'temazepam', 'triazolam', 'nitrazepam', 'etizolam', 'bromazepam'];
const ACE_INHIBITORS = ['captopril', 'enalapril', 'lisinopril', 'perindopril', 'ramipril', 'quinapril', 'benazepril', 'fosinopril', 'trandolapril', 'imidapril'];
const ARBS = ['losartan', 'valsartan', 'irbesartan', 'candesartan', 'telmisartan', 'olmesartan', 'azilsartan', 'eprosartan', 'fimasartan'];
const RAS_INHIBITORS = [...ACE_INHIBITORS, ...ARBS, 'sacubitril', 'aliskiren'];
const POTASSIUM_SPARING = ['amiloride', 'triamterene'];
const LOOP_DIURETICS = ['furosemide', 'torasemide', 'bumetanide'];
const NITRATES = ['glyceryl trinitrate', 'nitroglycerin', 'isosorbide mononitrate', 'isosorbide dinitrate', 'isosorbide'];
const STRONG_CYP3A4_FOR_SIMVASTATIN = ['clarithromycin', 'erythromycin', 'itraconazole', 'ketoconazole', 'posaconazole', 'voriconazole'];
const MACROLIDES_NOT_AZITHROMYCIN = ['clarithromycin', 'erythromycin', 'roxithromycin'];
const COTRIMOXAZOLE = ['sulfamethoxazole', 'trimethoprim'];

// ---------- same kind of medicine ----------

interface DrugClass {
  label: string;
  atc: string;
  members: readonly string[];
}

/** Classes where two different ingredients together are rarely meant. Kept to common, clear cases. */
export const SAME_CLASS: readonly DrugClass[] = [
  { label: 'statins', atc: 'C10AA', members: ['atorvastatin', 'rosuvastatin', 'simvastatin', 'pravastatin', 'lovastatin', 'pitavastatin', 'fluvastatin'] },
  { label: 'proton-pump inhibitors', atc: 'A02BC', members: ['omeprazole', 'esomeprazole', 'pantoprazole', 'rabeprazole', 'lansoprazole', 'dexlansoprazole', 'dexrabeprazole', 'ilaprazole'] },
  { label: 'H2 blockers', atc: 'A02BA', members: ['cimetidine', 'ranitidine', 'famotidine', 'nizatidine', 'lafutidine'] },
  { label: 'ACE inhibitors', atc: 'C09AA', members: ACE_INHIBITORS },
  { label: 'angiotensin receptor blockers', atc: 'C09CA', members: ARBS },
  { label: 'beta blockers', atc: 'C07A', members: ['metoprolol', 'atenolol', 'bisoprolol', 'nebivolol', 'propranolol', 'carvedilol', 'labetalol', 'betaxolol'] },
  { label: 'dihydropyridine calcium channel blockers', atc: 'C08CA', members: ['amlodipine', 'levamlodipine', 'felodipine', 'nifedipine', 'cilnidipine', 'lercanidipine', 'benidipine', 'nicardipine', 'lacidipine', 'azelnidipine'] },
  { label: 'sulfonylureas', atc: 'A10BB', members: ['glibenclamide', 'glipizide', 'gliclazide', 'glimepiride', 'tolbutamide', 'chlorpropamide'] },
  { label: 'DPP-4 inhibitors', atc: 'A10BH', members: ['sitagliptin', 'vildagliptin', 'saxagliptin', 'alogliptin', 'linagliptin', 'teneligliptin', 'evogliptin', 'gemigliptin'] },
  { label: 'SGLT2 inhibitors', atc: 'A10BK', members: ['dapagliflozin', 'canagliflozin', 'empagliflozin', 'ertugliflozin'] },
  { label: 'NSAID pain relievers', atc: 'M01A', members: NSAIDS },
  { label: 'benzodiazepines', atc: 'N05BA, N05CD, N03AE', members: BENZODIAZEPINES },
  { label: 'SSRI antidepressants', atc: 'N06AB', members: SSRIS },
  { label: 'opioid pain relievers', atc: 'N02A', members: OPIOIDS },
  { label: 'oral anticoagulants', atc: 'B01AA, B01AE, B01AF', members: ['warfarin', 'acenocoumarol', 'apixaban', 'rivaroxaban', 'edoxaban', 'dabigatran'] },
  { label: 'loop diuretics', atc: 'C03CA', members: LOOP_DIURETICS },
];

// ---------- pairs ----------

interface Pair {
  id: string;
  a: { label: string; members: readonly string[] };
  b: { label: string; members: readonly string[] };
  /** What may happen, in plain words. */
  risk: string;
  /** What the source says to do, in plain words. */
  advice: string;
  source: SafetySource;
  /** Only for people 65 or older: the Beers Criteria are written for them. */
  olderAdults?: boolean;
  /** Only when kidney function is reduced (eGFR below this), or not known. */
  kidneyBelow?: number;
}

const one = (name: string) => ({ label: name, members: [name] });

export const PAIRS: readonly Pair[] = [
  { id: 'warfarin-nsaid', a: one('warfarin'), b: { label: 'an NSAID pain reliever', members: NSAIDS },
    risk: 'Taken together they raise the risk of bleeding.', advice: 'The label says to monitor closely when they are used together.', source: SAFETY_SOURCES.warfarin },
  { id: 'warfarin-antiplatelet', a: one('warfarin'), b: { label: 'an antiplatelet medicine', members: ANTIPLATELETS },
    risk: 'Taken together they raise the risk of bleeding.', advice: 'The label says to monitor closely when they are used together.', source: SAFETY_SOURCES.warfarin },
  { id: 'warfarin-serotonin', a: one('warfarin'), b: { label: 'an SSRI or SNRI antidepressant', members: SEROTONIN_REUPTAKE },
    risk: 'Taken together they raise the risk of bleeding.', advice: 'The label says to monitor closely when they are used together.', source: SAFETY_SOURCES.warfarin },
  { id: 'clopidogrel-ppi', a: one('clopidogrel'), b: { label: 'omeprazole or esomeprazole', members: ['omeprazole', 'esomeprazole'] },
    risk: 'Omeprazole and esomeprazole lower how well clopidogrel works.', advice: 'The label says to avoid using them together.', source: SAFETY_SOURCES.clopidogrel },
  { id: 'clopidogrel-nsaid', a: one('clopidogrel'), b: { label: 'an NSAID pain reliever', members: NSAIDS },
    risk: 'Taken together they raise the risk of bleeding.', advice: 'The label lists this as an interaction to watch.', source: SAFETY_SOURCES.clopidogrel },
  { id: 'pde5-nitrate', a: one('sildenafil'), b: { label: 'a nitrate', members: NITRATES },
    risk: 'Together they can make blood pressure fall dangerously.', advice: 'The label says sildenafil must not be used with nitrates.', source: SAFETY_SOURCES.sildenafil },
  { id: 'simvastatin-cyp3a4', a: one('simvastatin'), b: { label: 'clarithromycin, erythromycin or an azole antifungal', members: STRONG_CYP3A4_FOR_SIMVASTATIN },
    risk: 'Together they raise the risk of serious muscle damage.', advice: 'The label says simvastatin must not be used with them.', source: SAFETY_SOURCES.simvastatin },
  { id: 'simvastatin-gemfibrozil', a: one('simvastatin'), b: { label: 'gemfibrozil, ciclosporin or danazol', members: ['gemfibrozil', 'ciclosporin', 'cyclosporine', 'danazol'] },
    risk: 'Together they raise the risk of serious muscle damage.', advice: 'The label says simvastatin must not be used with them.', source: SAFETY_SOURCES.simvastatin },
  { id: 'opioid-benzodiazepine', a: { label: 'an opioid', members: OPIOIDS }, b: { label: 'a benzodiazepine', members: BENZODIAZEPINES },
    risk: 'Together they can cause deep sleepiness and slowed breathing.', advice: 'The boxed warning says to use them together only when other options are not enough.', source: SAFETY_SOURCES.opioid },
  { id: 'methotrexate-cotrimoxazole', a: one('methotrexate'), b: { label: 'co-trimoxazole', members: COTRIMOXAZOLE },
    risk: 'Co-trimoxazole can raise methotrexate levels and its serious side effects.', advice: 'The label says to monitor closely if they cannot be avoided together.', source: SAFETY_SOURCES.methotrexate },
  { id: 'spironolactone-potassium', a: one('spironolactone'), b: { label: 'potassium, an ACE inhibitor or an angiotensin receptor blocker', members: ['potassium chloride', 'potassium citrate', ...ACE_INHIBITORS, ...ARBS] },
    risk: 'Together they can raise potassium in the blood.', advice: 'The label says to check potassium levels.', source: SAFETY_SOURCES.spironolactone },
  // The Beers Criteria, for people 65 or older.
  { id: 'beers-ras-ras', a: { label: 'an ACE inhibitor or angiotensin receptor blocker', members: RAS_INHIBITORS }, b: { label: 'another one, or amiloride or triamterene', members: [...RAS_INHIBITORS, ...POTASSIUM_SPARING] },
    risk: 'Together they raise the risk of high potassium.', advice: 'For older adults with reduced kidney function, the Beers Criteria advise against using them together routinely.', source: SAFETY_SOURCES.beersPairs, olderAdults: true, kidneyBelow: 60 },
  { id: 'beers-opioid-gabapentinoid', a: { label: 'an opioid', members: OPIOIDS }, b: { label: 'gabapentin or pregabalin', members: ['gabapentin', 'pregabalin'] },
    risk: 'Together they raise the risk of severe sleepiness and slowed breathing.', advice: 'For older adults, the Beers Criteria advise avoiding this, apart from a planned switch between them.', source: SAFETY_SOURCES.beersPairs, olderAdults: true },
  { id: 'beers-lithium-ras', a: one('lithium'), b: { label: 'an ACE inhibitor or angiotensin receptor blocker', members: [...ACE_INHIBITORS, ...ARBS, 'sacubitril'] },
    risk: 'Together they raise the risk of lithium toxicity.', advice: 'For older adults, the Beers Criteria advise avoiding this and checking lithium levels.', source: SAFETY_SOURCES.beersPairs, olderAdults: true },
  { id: 'beers-lithium-loop', a: one('lithium'), b: { label: 'a loop diuretic', members: LOOP_DIURETICS },
    risk: 'Together they raise the risk of lithium toxicity.', advice: 'For older adults, the Beers Criteria advise avoiding this and checking lithium levels.', source: SAFETY_SOURCES.beersPairs, olderAdults: true },
  { id: 'beers-phenytoin-cotrimoxazole', a: one('phenytoin'), b: { label: 'co-trimoxazole', members: COTRIMOXAZOLE },
    risk: 'Together they raise the risk of phenytoin toxicity.', advice: 'For older adults, the Beers Criteria advise avoiding this.', source: SAFETY_SOURCES.beersPairs, olderAdults: true },
  { id: 'beers-theophylline', a: one('theophylline'), b: { label: 'ciprofloxacin or cimetidine', members: ['ciprofloxacin', 'cimetidine'] },
    risk: 'Together they raise the risk of theophylline toxicity.', advice: 'For older adults, the Beers Criteria advise avoiding this.', source: SAFETY_SOURCES.beersPairs, olderAdults: true },
  { id: 'beers-warfarin', a: one('warfarin'), b: { label: 'amiodarone, ciprofloxacin, a macrolide other than azithromycin, or co-trimoxazole', members: ['amiodarone', 'ciprofloxacin', ...MACROLIDES_NOT_AZITHROMYCIN, ...COTRIMOXAZOLE] },
    risk: 'Together they raise the risk of bleeding.', advice: 'For older adults, the Beers Criteria advise avoiding this when possible, and checking the INR closely if not.', source: SAFETY_SOURCES.beersPairs, olderAdults: true },
];

// ---------- older adults ----------

interface OlderAdultRule {
  id: string;
  label: string;
  members: readonly string[];
  /** Why, in plain words, from the source. */
  why: string;
  advice: string;
  /** Applies only above this daily amount of the ingredient, in mg. */
  overMgPerDay?: number;
  /** With overMgPerDay: also said, as a question, when the daily amount is not known. */
  askWhenDoseUnknown?: boolean;
  /** Applies only at or below this daily amount, in mg, when the dose is known. */
  upToMgPerDay?: number;
}

export const OLDER_ADULT_RULES: readonly OlderAdultRule[] = [
  { id: 'antihistamine', label: 'a first-generation antihistamine',
    members: ['brompheniramine', 'chlorphenamine', 'chlorpheniramine', 'cyproheptadine', 'dimenhydrinate', 'diphenhydramine', 'doxylamine', 'hydroxyzine', 'meclozine', 'meclizine', 'promethazine', 'triprolidine'],
    why: 'It can cause confusion, dry mouth and constipation, and raises the risk of falls.', advice: 'The Beers Criteria advise avoiding it.' },
  { id: 'antispasmodic', label: 'an antispasmodic with strong anticholinergic effects',
    members: ['atropine', 'clidinium', 'dicycloverine', 'dicyclomine', 'hyoscyamine', 'scopolamine'],
    why: 'It is strongly anticholinergic.', advice: 'The Beers Criteria advise avoiding it.' },
  { id: 'anticholinergic-antidepressant', label: 'an antidepressant with strong anticholinergic effects',
    members: ['amitriptyline', 'amoxapine', 'clomipramine', 'desipramine', 'doxepin', 'imipramine', 'nortriptyline', 'paroxetine'],
    why: 'It is strongly anticholinergic, sedating, and can make blood pressure fall on standing.', advice: 'The Beers Criteria advise avoiding it.' },
  { id: 'benzodiazepine', label: 'a benzodiazepine', members: BENZODIAZEPINES,
    why: 'It raises the risk of confusion, falls and fractures.', advice: 'The Beers Criteria advise avoiding it.' },
  { id: 'z-drug', label: 'a "Z-drug" sleeping tablet', members: ['eszopiclone', 'zaleplon', 'zolpidem'],
    why: 'It raises the risk of confusion, falls and fractures, for little gain in sleep.', advice: 'The Beers Criteria advise avoiding it.' },
  { id: 'sulfonylurea', label: 'a sulfonylurea', members: ['gliclazide', 'glimepiride', 'glipizide', 'glibenclamide'],
    why: 'It carries a higher risk of low blood sugar than other diabetes medicines.', advice: 'The Beers Criteria advise against it as a first or second choice; if one is used, a short-acting one is preferred.' },
  { id: 'ppi', label: 'a proton-pump inhibitor', members: ['dexlansoprazole', 'esomeprazole', 'lansoprazole', 'omeprazole', 'pantoprazole', 'rabeprazole'],
    why: 'Long use is linked to infections, bone loss and fractures.', advice: 'The Beers Criteria advise against regular use for more than 8 weeks unless there is a clear reason.' },
  { id: 'nsaid', label: 'an NSAID pain reliever',
    members: ['diclofenac', 'diflunisal', 'etodolac', 'flurbiprofen', 'ibuprofen', 'indometacin', 'indomethacin', 'ketorolac', 'meloxicam', 'nabumetone', 'naproxen', 'oxaprozin', 'piroxicam', 'sulindac'],
    why: 'It raises the risk of stomach bleeding, and can raise blood pressure and harm the kidneys.', advice: 'The Beers Criteria advise against long-term use, and against use with a blood thinner or a steroid.' },
  { id: 'aspirin-high', label: 'aspirin above 325 mg a day', members: ['aspirin'], overMgPerDay: 325,
    why: 'It raises the risk of stomach bleeding.', advice: 'The Beers Criteria advise against long-term use at this dose.' },
  { id: 'aspirin-prevention', label: 'aspirin', members: ['aspirin'], upToMgPerDay: 325,
    why: 'Taken only to prevent a first heart attack or stroke, the risk of bleeding can outweigh the benefit.', advice: 'The Beers Criteria advise against starting it for that reason alone. For someone who has had a heart attack or stroke it is usually right.' },
  { id: 'muscle-relaxant', label: 'a muscle relaxant', members: ['carisoprodol', 'chlorzoxazone', 'cyclobenzaprine', 'metaxalone', 'methocarbamol', 'orphenadrine'],
    why: 'It is poorly tolerated: sleepiness, anticholinergic effects and fractures.', advice: 'The Beers Criteria advise avoiding it.' },
  { id: 'digoxin', label: 'digoxin above 0.125 mg a day', members: ['digoxin'], overMgPerDay: 0.125, askWhenDoseUnknown: true,
    why: 'Higher doses add risk without more benefit.', advice: 'The Beers Criteria advise against more than 0.125 mg a day.' },
  { id: 'alpha-blocker', label: 'doxazosin, prazosin or terazosin', members: ['doxazosin', 'prazosin', 'terazosin'],
    why: 'It can make blood pressure fall on standing.', advice: 'The Beers Criteria advise against it as a blood pressure medicine.' },
  { id: 'metoclopramide', label: 'metoclopramide', members: ['metoclopramide'],
    why: 'It can cause movement problems that may not go away.', advice: 'The Beers Criteria advise avoiding it, apart from gastroparesis for up to 12 weeks.' },
  { id: 'nitrofurantoin', label: 'nitrofurantoin', members: ['nitrofurantoin'],
    why: 'Long use can harm the lungs, liver and nerves.', advice: 'The Beers Criteria advise against long-term use.' },
];

// ---------- kidney function ----------

interface KidneyRule {
  id: string;
  label: string;
  members: readonly string[];
  /** eGFR (or creatinine clearance) below which the source asks for action. */
  below: number;
  /** What the source says at that level. */
  advice: string;
  source: SafetySource;
  /** The Beers limits are written for people 65 or older. */
  olderAdults: boolean;
}

const beersKidney = (id: string, label: string, members: readonly string[], below: number, advice: string): KidneyRule =>
  ({ id, label, members, below, advice, source: SAFETY_SOURCES.beersKidney, olderAdults: true });

export const KIDNEY_RULES: readonly KidneyRule[] = [
  { id: 'metformin-30', label: 'metformin', members: ['metformin'], below: 30, advice: 'The label says not to use metformin below an eGFR of 30.', source: SAFETY_SOURCES.metformin, olderAdults: false },
  { id: 'metformin-45', label: 'metformin', members: ['metformin'], below: 45, advice: 'The label says to weigh the benefit and risk of continuing when the eGFR falls below 45.', source: SAFETY_SOURCES.metformin, olderAdults: false },
  beersKidney('ciprofloxacin', 'ciprofloxacin', ['ciprofloxacin'], 30, 'The usual dose typically needs to be lowered below 30.'),
  beersKidney('nitrofurantoin', 'nitrofurantoin', ['nitrofurantoin'], 30, 'Avoid below 30.'),
  beersKidney('cotrimoxazole', 'co-trimoxazole', COTRIMOXAZOLE, 30, 'Lower the dose between 15 and 29; avoid below 15.'),
  beersKidney('amiloride', 'amiloride', ['amiloride'], 30, 'Avoid below 30.'),
  beersKidney('dabigatran', 'dabigatran', ['dabigatran'], 30, 'Avoid below 30.'),
  beersKidney('dofetilide', 'dofetilide', ['dofetilide'], 60, 'Lower the dose between 20 and 59; avoid below 20.'),
  beersKidney('edoxaban', 'edoxaban', ['edoxaban'], 50, 'Lower the dose between 15 and 50; avoid below 15.'),
  beersKidney('enoxaparin', 'enoxaparin', ['enoxaparin'], 30, 'Lower the dose below 30.'),
  beersKidney('fondaparinux', 'fondaparinux', ['fondaparinux'], 30, 'Avoid below 30.'),
  beersKidney('rivaroxaban', 'rivaroxaban', ['rivaroxaban'], 50, 'Lower the dose between 15 and 50 as the maker advises; avoid below 15.'),
  beersKidney('spironolactone', 'spironolactone', ['spironolactone'], 30, 'Avoid below 30.'),
  beersKidney('triamterene', 'triamterene', ['triamterene'], 30, 'Avoid below 30.'),
  beersKidney('baclofen', 'baclofen', ['baclofen'], 60, 'Avoid below an eGFR of 60; if it cannot be avoided, use the lowest dose.'),
  beersKidney('duloxetine', 'duloxetine', ['duloxetine'], 30, 'Avoid below 30.'),
  beersKidney('gabapentin', 'gabapentin', ['gabapentin'], 60, 'Lower the dose below 60.'),
  beersKidney('levetiracetam', 'levetiracetam', ['levetiracetam'], 81, 'Lower the dose at 80 or below.'),
  beersKidney('nsaid', 'an NSAID pain reliever', NSAIDS, 30, 'Avoid below 30.'),
  beersKidney('pregabalin', 'pregabalin', ['pregabalin'], 60, 'Lower the dose below 60.'),
  beersKidney('tramadol', 'tramadol', ['tramadol'], 30, 'Lower the dose below 30; avoid the extended-release form.'),
  beersKidney('h2', 'an H2 blocker', ['cimetidine', 'famotidine', 'nizatidine'], 50, 'Lower the dose below 50.'),
  beersKidney('colchicine', 'colchicine', ['colchicine'], 30, 'Lower the dose below 30 and watch for side effects.'),
  beersKidney('probenecid', 'probenecid', ['probenecid'], 30, 'Avoid below 30.'),
];

// ---------- the check ----------

export interface SafetyInput {
  routine: readonly RoutineMedicine[];
  /** Years, or null when the birth year is not recorded. */
  age: number | null;
  labs: readonly LabResult[];
}

const norm = (name: string) => name.toLowerCase().replace(/\s+/g, ' ').trim();
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const byName = (a: RoutineMedicine, b: RoutineMedicine) => a.productName.localeCompare(b.productName) || a.id.localeCompare(b.id);
const mayBeTaken = (m: RoutineMedicine) => m.status === 'taking' || m.status === 'uncertain';

/** The age the profile's birth year gives on that day, or null. */
export const ageOn = (birthYear: number | null, today: ISODate) => (birthYear === null ? null : Number(today.slice(0, 4)) - birthYear);

/** The ingredient of the medicine that is in the group, if any. */
function memberIn(m: RoutineMedicine, members: readonly string[]): string | null {
  return m.ingredients.map((i) => norm(i.name)).find((n) => members.includes(n)) ?? null;
}

/** mg a day of one ingredient, when the strength and how often are both known. */
function mgPerDay(m: RoutineMedicine, ingredient: string): number | null {
  const i = m.ingredients.find((x) => norm(x.name) === ingredient);
  if (!i || !m.dosesPerDay || m.dosesPerDay <= 0) return null;
  const mg = i.unit === 'mg' ? i.strength : i.unit === 'mcg' ? i.strength / 1000 : i.unit === 'g' ? i.strength * 1000 : null;
  return mg === null ? null : mg * m.dosesPerDay;
}

const usable = (r: LabResult) => r.status !== 'read' && r.qualifier === null;
const latest = (labs: readonly LabResult[], key: string) =>
  [...labs].filter((r) => r.analyteKey === key && usable(r) && r.takenOn !== null)
    .sort((a, b) => b.takenOn!.localeCompare(a.takenOn!) || b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;

/** The kidney results the check uses: the latest checked eGFR, and the latest checked creatinine. */
export function kidneyResults(labs: readonly LabResult[]) {
  return { egfr: latest(labs, 'egfr'), creatinine: latest(labs, 'creatinine') };
}

const item = (id: string, caution: CautionKind, title: string, body: string, source: SafetySource, medicines: readonly RoutineMedicine[]): AttentionItem => ({
  id: `medicine_caution:${id}`,
  kind: 'medicine_caution',
  caution,
  title,
  body: `${body} ${PHARMACIST_ADVICE}`,
  source: { name: source.name, url: source.url },
  documentId: null,
  medicineIds: medicines.map((m) => m.id),
});

const idsOf = (medicines: readonly RoutineMedicine[]) => medicines.map((m) => m.id).sort().join('+');
const shortDate = (date: ISODate) => {
  const [y, m, d] = date.split('-').map(Number);
  return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`;
};

/**
 * Every caution for the medicines that may be taken, in a fixed order: same kind, pairs, older
 * adults, kidney. Each item's id comes from what causes it, so it stays the same while that lasts.
 */
export function safetyItems(input: SafetyInput): AttentionItem[] {
  const meds = input.routine.filter(mayBeTaken).sort(byName);
  const older = input.age !== null && input.age >= OLDER_ADULT_AGE;
  const { egfr, creatinine } = kidneyResults(input.labs);
  const out: AttentionItem[] = [];

  // Two different ingredients of the same kind, in different medicines. The same ingredient twice
  // is the duplicate check's, not this one's.
  for (const cls of SAME_CLASS) {
    const found = meds.map((m) => ({ m, name: memberIn(m, cls.members) })).filter((x): x is { m: RoutineMedicine; name: string } => x.name !== null);
    if (new Set(found.map((x) => x.name)).size < 2 || found.length < 2) continue;
    const list = found.map((x) => x.m);
    out.push(item(
      `same_class:${cls.atc}:${idsOf(list)}`, 'same_class',
      `${list.map((m) => m.productName).join(' and ')}: two ${cls.label}`,
      `${capitalize([...new Set(found.map((x) => x.name))].join(' and '))} are both ${cls.label} (WHO ATC ${cls.atc}). Two medicines of the same kind are rarely meant to be taken together; one may have replaced the other.`,
      SAFETY_SOURCES.atc, list,
    ));
  }

  for (const pair of PAIRS) {
    if (pair.olderAdults && !older) continue;
    if (pair.kidneyBelow !== undefined && egfr !== null && egfr.value >= pair.kidneyBelow) continue;
    const sideA = meds.filter((m) => memberIn(m, pair.a.members));
    const sideB = meds.filter((m) => memberIn(m, pair.b.members));
    // Two different medicines, one from each side. A combination product alone is not a pair here.
    const hits: [RoutineMedicine, RoutineMedicine][] = [];
    for (const a of sideA) for (const b of sideB) {
      if (a.id === b.id) continue;
      // The same ingredient twice is the duplicate check's.
      if (memberIn(a, pair.a.members) === memberIn(b, pair.b.members)) continue;
      if (hits.some(([x, y]) => (x.id === b.id && y.id === a.id))) continue;
      hits.push([a, b]);
    }
    for (const [a, b] of hits) {
      const kidney = pair.kidneyBelow !== undefined
        ? egfr ? ` The latest eGFR is ${egfr.value} (${shortDate(egfr.takenOn!)}).` : ' No eGFR result is recorded, so kidney function could not be taken into account.'
        : '';
      out.push(item(
        `interaction:${pair.id}:${idsOf([a, b])}`, 'interaction',
        `${a.productName} with ${b.productName}`,
        `${capitalize(memberIn(a, pair.a.members)!)} with ${memberIn(b, pair.b.members)} (${pair.b.label}). ${pair.risk} ${pair.advice}${kidney}`,
        pair.source, [a, b],
      ));
    }
  }

  if (older) {
    for (const m of meds) {
      for (const rule of OLDER_ADULT_RULES) {
        const name = memberIn(m, rule.members);
        if (!name) continue;
        const perDay = mgPerDay(m, name);
        if (rule.overMgPerDay !== undefined) {
          if (perDay !== null && perDay <= rule.overMgPerDay) continue;
          if (perDay === null && !rule.askWhenDoseUnknown) continue;
        }
        if (rule.upToMgPerDay !== undefined && perDay !== null && perDay > rule.upToMgPerDay) continue;
        const unknownDose = rule.overMgPerDay !== undefined && perDay === null ? ' How much is taken a day is not known here.' : '';
        out.push(item(
          `older_adult:${rule.id}:${m.id}`, 'older_adult',
          `${m.productName}: a caution for people over ${OLDER_ADULT_AGE}`,
          `${capitalize(name)} is ${rule.label}. ${rule.why} ${rule.advice}${unknownDose}`,
          SAFETY_SOURCES.beersAvoid, [m],
        ));
      }
    }
  }

  // Kidney limits: the eGFR on the latest checked report. A creatinine above its printed range,
  // with no eGFR, is said as such: the limit itself could not be checked.
  const highCreatinine = creatinine && creatinine.referenceHigh !== null && creatinine.value > creatinine.referenceHigh ? creatinine : null;
  for (const m of meds) {
    const rules = KIDNEY_RULES.filter((r) => (!r.olderAdults || older) && memberIn(m, r.members));
    if (rules.length === 0) continue;
    if (egfr) {
      // The strictest limit that applies.
      const rule = [...rules].filter((r) => egfr.value < r.below).sort((a, b) => a.below - b.below)[0];
      if (!rule) continue;
      const scale = rule.source === SAFETY_SOURCES.beersKidney
        ? ' The Beers Criteria give limits in creatinine clearance; the eGFR on the report is used here as an estimate.'
        : '';
      out.push(item(
        `kidney:${rule.id}:${m.id}`, 'kidney',
        `${m.productName} and kidney function`,
        `The latest eGFR is ${egfr.value} ${egfr.unit} (${shortDate(egfr.takenOn!)}). For ${rule.label}: ${rule.advice}${scale}`,
        rule.source, [m],
      ));
    } else if (highCreatinine) {
      const rule = rules[0];
      out.push(item(
        `kidney:creatinine:${m.id}`, 'kidney',
        `${m.productName} and kidney function`,
        `The latest creatinine, ${highCreatinine.value} ${highCreatinine.unit} (${shortDate(highCreatinine.takenOn!)}), is above the range printed on the report. The dose of ${rule.label} can depend on kidney function. No eGFR is recorded, so the limits could not be checked.`,
        rule.source, [m],
      ));
    }
  }
  return out;
}

/** The id a medicine not saved yet has while it is checked. */
const NOT_SAVED = 'medicine-not-saved-yet';

/**
 * Before a medicine is saved: the high-risk pairs (PAIRS) it would make with the medicines that
 * may be taken now, from the same fixed rules and sources as safetyItems. Only the pairs it adds;
 * medicineIds name the medicines already on the list. An empty list says only that none of the
 * short list of pairs applies (INTERACTIONS_NOT_CHECKED).
 */
export function interactionsOnAdding(
  candidate: Pick<RoutineMedicine, 'productName' | 'ingredients'> & { dosesPerDay?: number | null },
  input: SafetyInput,
): AttentionItem[] {
  const added: RoutineMedicine = {
    id: NOT_SAVED, profileId: '', productName: candidate.productName, ingredients: candidate.ingredients, form: 'tablet',
    dosesPerDay: candidate.dosesPerDay ?? null, instruction: '', status: 'taking', source: 'caregiver_reported', prescriberId: null,
    sourceDocumentId: null, replacedByMedicineId: null, lastConfirmedAt: null, legacyStatus: null, legacyReviewPending: false,
    createdAt: '', updatedAt: '',
  };
  return safetyItems({ ...input, routine: [...input.routine, added] })
    .filter((i) => i.caution === 'interaction' && i.medicineIds.includes(NOT_SAVED))
    .map((i) => ({ ...i, id: i.id.replace(NOT_SAVED, 'new'), medicineIds: i.medicineIds.filter((id) => id !== NOT_SAVED) }));
}
