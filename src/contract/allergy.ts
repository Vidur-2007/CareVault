// A medicine against the allergies on record: "Sulfa drugs: rash" and a medicine containing
// sulfamethoxazole. Shared by core and the mock. Pure, deterministic, nothing leaves the device.
//
// It only says that an ingredient belongs to a group the person is recorded as allergic to, or is
// the substance named. It never says the medicine is safe when nothing matches: the ingredients of a
// medicine may not be known, and cross-reactions between groups are the prescriber's to judge.
import type { AttentionItem, HealthEntry, Ingredient, RoutineMedicine } from './types';

export interface AllergyGroup {
  /** As shown: 'sulfa medicines'. */
  label: string;
  /** Words in an allergy's text that name the group. */
  names: readonly string[];
  /** Ingredients in the group, lowercase, as the medicine list stores them. */
  ingredients: readonly string[];
}

// Groups by shared chemical class, as listed in standard drug references. Kept short and common.
export const ALLERGY_GROUPS: readonly AllergyGroup[] = [
  {
    label: 'sulfa medicines',
    names: ['sulfa', 'sulpha', 'sulfonamide', 'sulphonamide', 'sulfonamides', 'sulphonamides', 'sulfa drugs', 'co-trimoxazole', 'cotrimoxazole', 'septran', 'bactrim'],
    ingredients: ['sulfamethoxazole', 'sulphamethoxazole', 'sulfadiazine', 'silver sulfadiazine', 'sulfasalazine', 'sulphasalazine', 'sulfacetamide', 'sulfadoxine', 'sulfisoxazole'],
  },
  {
    label: 'penicillins',
    names: ['penicillin', 'penicillins', 'amoxicillin', 'amoxycillin', 'augmentin'],
    ingredients: ['penicillin', 'benzylpenicillin', 'phenoxymethylpenicillin', 'benzathine penicillin', 'amoxicillin', 'amoxycillin', 'ampicillin',
      'cloxacillin', 'dicloxacillin', 'flucloxacillin', 'piperacillin', 'oxacillin', 'nafcillin'],
  },
  {
    label: 'cephalosporins',
    names: ['cephalosporin', 'cephalosporins'],
    ingredients: ['cefixime', 'cefuroxime', 'ceftriaxone', 'cephalexin', 'cefalexin', 'cefpodoxime', 'cefadroxil', 'cefdinir', 'cefotaxime',
      'ceftazidime', 'cefazolin', 'cefoperazone', 'cefepime', 'cefaclor', 'cefprozil'],
  },
  {
    label: 'NSAID pain relievers',
    names: ['nsaid', 'nsaids', 'aspirin', 'anti-inflammatory', 'anti inflammatory', 'painkillers', 'ibuprofen'],
    ingredients: ['aspirin', 'acetylsalicylic acid', 'ibuprofen', 'diclofenac', 'naproxen', 'aceclofenac', 'mefenamic acid', 'ketorolac',
      'etoricoxib', 'celecoxib', 'piroxicam', 'nimesulide', 'indomethacin', 'ketoprofen', 'meloxicam', 'lornoxicam', 'flurbiprofen'],
  },
  {
    label: 'fluoroquinolones',
    names: ['quinolone', 'quinolones', 'fluoroquinolone', 'fluoroquinolones'],
    ingredients: ['ciprofloxacin', 'levofloxacin', 'ofloxacin', 'moxifloxacin', 'norfloxacin', 'gatifloxacin', 'prulifloxacin'],
  },
  {
    label: 'macrolides',
    names: ['macrolide', 'macrolides'],
    ingredients: ['azithromycin', 'clarithromycin', 'erythromycin', 'roxithromycin'],
  },
  {
    label: 'tetracyclines',
    names: ['tetracycline', 'tetracyclines'],
    ingredients: ['tetracycline', 'doxycycline', 'minocycline'],
  },
  {
    label: 'opioids',
    names: ['opioid', 'opioids', 'opiate', 'opiates', 'codeine', 'morphine'],
    ingredients: ['codeine', 'morphine', 'tramadol', 'tapentadol', 'oxycodone', 'hydrocodone', 'fentanyl', 'pethidine', 'buprenorphine'],
  },
  {
    label: 'statins',
    names: ['statin', 'statins'],
    ingredients: ['atorvastatin', 'rosuvastatin', 'simvastatin', 'pravastatin', 'lovastatin', 'pitavastatin', 'fluvastatin'],
  },
  {
    label: 'ACE inhibitors',
    names: ['ace inhibitor', 'ace inhibitors', 'ace-inhibitor'],
    ingredients: ['enalapril', 'ramipril', 'lisinopril', 'perindopril', 'captopril', 'fosinopril', 'trandolapril'],
  },
];

export interface AllergyMatch {
  /** The allergy as recorded: 'Sulfa drugs: rash'. */
  allergy: string;
  /** The ingredient, or the product name when its ingredients are not known. */
  ingredient: string;
  /** The group that links them, or null when the allergy names the ingredient itself. */
  group: string | null;
}

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const has = (text: string, word: string) => ` ${text} `.includes(` ${norm(word)} `);

/** The allergies on record, not the "No known allergies" entry. */
export const recordedAllergies = (health: readonly Pick<HealthEntry, 'kind' | 'text' | 'noneKnown'>[]) =>
  health.filter((h) => h.kind === 'allergy' && !h.noneKnown && h.text.trim()).map((h) => h.text.trim());

/**
 * Each recorded allergy that the medicine may fall under: an ingredient (or the product's own
 * name) that is the substance named, or belongs to a group the allergy names.
 */
export function allergyMatches(
  medicine: { productName: string; ingredients: readonly Pick<Ingredient, 'name'>[] },
  allergies: readonly string[],
): AllergyMatch[] {
  const names = medicine.ingredients.map((i) => norm(i.name)).filter(Boolean);
  const product = norm(medicine.productName);
  const out: AllergyMatch[] = [];
  for (const allergy of allergies) {
    // "Penicillin: rash": what the person reacts to, then what happened.
    const substance = norm(allergy.split(/:|\(|\s[-–]\s/)[0] || allergy);
    const whole = norm(allergy);
    if (!substance) continue;
    const found = new Map<string, string | null>();
    for (const name of names) {
      if (has(substance, name) || has(name, substance)) found.set(name, null);
    }
    if (found.size === 0 && names.length === 0 && (has(product, substance) || has(substance, product.split(' ')[0] ?? ''))) {
      found.set(medicine.productName.trim(), null);
    }
    for (const group of ALLERGY_GROUPS) {
      if (!group.names.some((n) => has(whole, n)) && !group.ingredients.some((n) => has(substance, n))) continue;
      for (const name of names) if (group.ingredients.includes(name) && !found.has(name)) found.set(name, group.label);
      // A product whose ingredients are not known, but whose name says it: "Septran", "Amoxicillin 500".
      if (names.length === 0) {
        const hit = [...group.ingredients, ...group.names].find((n) => has(product, n));
        if (hit && !found.size) found.set(medicine.productName.trim(), group.label);
      }
    }
    for (const [ingredient, group] of found) out.push({ allergy, ingredient, group });
  }
  return out;
}

/** 'Septran DS contains sulfamethoxazole, one of the sulfa medicines. Recorded allergy: Sulfa drugs: rash.' */
export function allergyWarning(productName: string, match: AllergyMatch): string {
  const what = match.ingredient === productName.trim()
    ? `${productName.trim()} may be`
    : `${productName.trim()} contains ${match.ingredient},`;
  const link = match.group ? ` one of the ${match.group}.` : ' the substance named in the allergy.';
  return `${what}${link} Recorded allergy: ${match.allergy}.`;
}

export const ALLERGY_ADVICE = 'Check with the prescriber or a pharmacist before it is taken.';

/** Home's items: each medicine that may be taken and falls under a recorded allergy, one per medicine. */
export function allergyItems(
  routine: readonly RoutineMedicine[],
  health: readonly Pick<HealthEntry, 'kind' | 'text' | 'noneKnown'>[],
): AttentionItem[] {
  const allergies = recordedAllergies(health);
  if (allergies.length === 0) return [];
  return routine
    .filter((m) => m.status === 'taking' || m.status === 'uncertain')
    .sort((a, b) => a.productName.localeCompare(b.productName) || a.id.localeCompare(b.id))
    .flatMap((m) => {
      const matches = allergyMatches(m, allergies);
      if (matches.length === 0) return [];
      return [{
        id: `allergy_match:${m.id}:${[...new Set(matches.map((x) => x.allergy))].sort().join('+')}`,
        kind: 'allergy_match' as const,
        title: `${m.productName} and a recorded allergy`,
        body: `${matches.map((x) => allergyWarning(m.productName, x)).join(' ')} ${ALLERGY_ADVICE}`,
        documentId: m.sourceDocumentId,
        medicineIds: [m.id],
      }];
    });
}
