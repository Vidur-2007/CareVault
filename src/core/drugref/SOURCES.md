# Drug reference: sources

`table.json` holds 894 products with 267 ingredients. Every entry has a `source` key that points at one of the rows below. All sources were read on 2026-11-14, except `usv` and `abbott`, read on 2026-12-19, and `nlem`, `gsk-septran` and the second reading of `sun`, on 2026-12-22. Compositions are per dose unit (one tablet or capsule) and name the active part only: "pantoprazole 40 mg", not "pantoprazole sodium".

Product lists change. Before the demo, check any product you plan to scan against the pack in your hand.

| Key | Source | Entries |
| --- | --- | --- |
| `sun` | Sun Pharma, "India Product list" (brand, generic description, strength, form): https://sunpharma.com/wp-content/uploads/2021/04/INDIA-BUSINESS-product-List.pdf | 769: the 40 chosen first, then on 2026-12-22 every tablet and capsule row (1,092 rows in the list) in its cardiac, antidiabetic, gastrointestinal, pain, respiratory, anti-infective, blood, hormone, neuro/CNS and urology groups, where the generic description and the strength agree in number (see "How the Sun Pharma rows were read") |
| `sanofi` | Sanofi India, consumer healthcare product table (brand, generic name, strengths): https://www.sanofi.com/en/india/consumer-healthcare/consumer-healthcare-products/all-products | Combiflam Plus, Novalgin NU, Baralgan NU, Buscogast Plus, Allegra 120, Allegra 180, Allegra M |
| `sanofi-pi` | Sanofi India, Combiflam Tablets prescribing information, January 2026 ("Ibuprofen I.P. 400 mg, Paracetamol I.P. 325 mg"): https://www.sanofi.com/assets/countries/india/docs/consumer-healthcare/for-healthcare-professionals/products-information/Combiflam-Tablets-PI-Jan-2026.pdf | Combiflam |
| `alkem` | Alkem Laboratories, Rx products page (pack name and composition): https://www.alkemlabs.com/our-offerings/rx-products | Sumo, Enzoflam, New Sumo Cold, Clavam 625 |
| `alkem-pi` | Alkem Laboratories prescribing information: https://www.alkemlabs.com/pdf/adverse/PAN.pdf and https://www.alkemlabs.com/pdf/adverse/PAN%20D.pdf | Pan 40, Pan D |
| `crocin` | Haleon, Crocin product information leaflets ("Each uncoated tablet contains Paracetamol I.P. 500 mg" / "650 mg"): https://www.crocin.com/content/dam/cf-consumer-healthcare/panadol/en_in/adult/productshots/pdfs/Crocin-650-mg-Product-Info.pdf and https://www.crocin.com/content/dam/cf-consumer-healthcare/panadol/en_in/adult/productshots/pdfs/Crocin-advance-Product-Info.pdf | Crocin 500, Crocin 650, Crocin Advance 500 |
| `gsk` | GSK India, Calpol prescribing information ("Each uncoated tablet contains Paracetamol IP 500 mg" / "650 mg"): https://india-pharma.gsk.com/media/3g4mchgd/calpol-tablets-oral-suspension-and-paediatric-drops.pdf | Calpol 500, Calpol 650 |
| `glenmark` | Glenmark, therapy areas product table (Telma: telmisartan 20/40/80 mg; Telma H: telmisartan 40 mg + hydrochlorothiazide 12.5 mg): https://pqr.glenmarkpharma.com/formulations/therapy-areas | Telma 40, Telma H |
| `cipla` | Cipla, generic product list ("Okacet 10 mg", cetirizine hydrochloride IP 10 mg tablets): https://www.cipla.com/generic-product-list | Okacet 10 |
| `usv` | USV's own site (https://www.usvindia.com/) names Glycomet and Ecosprin as its brands but lists no compositions. The compositions are from pharmacy listings that name USV as the maker: Apollo Pharmacy (https://www.apollopharmacy.in/medicine/glycomet-500mg-tablet, https://www.apollopharmacy.in/medicine/glycomet-850mg-tablet, https://www.apollopharmacy.in/otc/glycomet-1gm-tablet: metformin 500, 850 and 1000 mg), Acme Global's Ecosprin leaflet (https://www.acmeglobal.com/wp-content/uploads/2022/08/Ecosprin-75-mg.pdf: aspirin 75 mg per enteric-coated tablet) and NetForHealth (https://www.netforhealth.com/product/ecosprin-150-mg-tablet-usv-ltd/: aspirin 150 mg) | Glycomet 500, Glycomet 850, Glycomet 1 g, Ecosprin 75, Ecosprin 150 |
| `abbott` | Abbott India names Thyronorm as its levothyroxine brand (https://www.abbott.in/voluntary-recall-of-thyronorm-tablets.html). The strengths are from pharmacy listings that name Abbott as the maker, for example https://pharmeasy.in/online-medicine-order/thyronorm-25mcg-tab-706, https://www.netmeds.com/product/thyronorm-50mcg-tablet-120s-lui7hx-8344582 and https://pharmeasy.in/online-medicine-order/thyronorm-100mcg-strip-of-10-tablets-189754 | Thyronorm 25, Thyronorm 50, Thyronorm 100 |
| `nlem` | Government of India, National List of Essential Medicines 2022 (medicine, dosage form and strength): https://qps.nhsrcindia.org/sites/default/files/2022-09/nlem2022.pdf (the same list is on CDSCO and ICMR). Only oral tablets and capsules, and the four insulins, at the strengths the list prints | 85 generic names, e.g. Warfarin 1/2/3/5 mg, Co-trimoxazole 400 mg + 80 mg and DS 800 mg + 160 mg, Insulin soluble 40 IU/mL, Insulin NPH 40 IU/mL, Insulin premix 30/70 40 IU/mL, Insulin glargine 100 IU/mL, Sulfasalazine 500 mg |
| `gsk-septran` | GSK India, Septran/Sepmax prescribing information ("Each uncoated tablet contains: Trimethoprim IP 80 mg, Sulphamethoxazole IP 400 mg"): https://india-pharma.gsk.com/media/og3lql3d/septran-and-sepmax.pdf | Septran, Septran Paediatric, Sepmax DS |
| `generic` | A generic name with its strength in the name ("Amlodipine 5 mg"). No brand, so nothing to look up. These are the generic lines of the sample case. | 7 |
| `spec` | The project's own spec (overview section 10 and core spec section 6 give Dolo 650 as paracetamol 650 mg). See "Please check" below. | Dolo 650 |

## Evidence levels

Every entry in `table.json` also has an `evidence` level. Reading v2 uses it: only `manufacturer` entries may flag a strength as disagreeing with the reference; the others add a softer warning, and no entry is ever used to correct a value.

| Level | Meaning | Entries |
| --- | --- | --- |
| `manufacturer` | The composition was read on the maker's own product list, label or prescribing information, or quoted from it and confirmed by a second page that was opened (see "Please check") | 790 |
| `secondary` | Seen only through search results quoting the maker's page, which could not be opened, or through pharmacy listings that name the maker; or a generic name at a strength the National List of Essential Medicines prints (a real strength, but no maker's pack) | Telma 40, Telma H, Okacet 10, the five Glycomet and Ecosprin entries, the three Thyronorm entries, the 85 `nlem` entries |
| `project` | Taken from this project's own spec or sample case, not from a maker | Dolo 650, and the seven generic names of the sample case (Amlodipine 5 mg, Amlodipine 10 mg, Telmisartan 40 mg, Atorvastatin 10 mg, Rosuvastatin 10 mg, Metformin 500 mg, Pantoprazole 40 mg) |

The generic names state their own composition, but no manufacturer source backs them, so they are `project` rather than `manufacturer`.

## Please check

How each source was read matters, so here is where the evidence is weaker.

- **Glycomet, Ecosprin, Thyronorm.** No maker label or leaflet could be opened; the strengths come from pharmacy listings and agree across them. Left out on purpose: Ecosprin AV (listings disagree on 10 or 20 mg atorvastatin), Glycomet GP and the SR forms (strengths not confirmed). Check each against a pack.

- **Dolo 650.** It is in the sample case, so it has to be in the table. Micro Labs' site names Dolo-650 as its paracetamol brand (https://www.microlabsltd.com/therapy/fever-pain-management) but the pages I could open do not print "650 mg". The strength comes from the project spec and the product name. Check it against a pack.
- **Telma 40, Telma H, Okacet 10.** The Glenmark and Cipla pages would not open for a direct read (connection errors). What is recorded comes from search results that quoted those pages, twice and consistently for Telma. Open the pages in a browser and confirm.
- **Crocin Advance 500, Combiflam (prescribing information), Pan 40 and Pan D (prescribing information).** The leaflets were quoted by search results, not opened directly. Each agrees with a second source that was opened: the Crocin 500/650 leaflet, Sanofi's product table and Alkem's product page.
- **Sumo.** Alkem's page gives nimesulide 100 mg + paracetamol 500 mg. Sun Pharma's similar product, Dolamide, has paracetamol 325 mg. Both are recorded as their makers state them.
- **The Sun Pharma list is from April 2021.** It is the company's own list, but products may have changed since.

## Unconfirmed, left out of the table

No manufacturer page, pack label or consistent pharmacy listing confirmed these, so they are not in `table.json`. Add them after checking a pack.

| Product | Maker | What was found |
| --- | --- | --- |
| Glycomet-GP 1, Glycomet SR | USV | Strengths not confirmed. Plain Glycomet 500, 850 and 1 g are now in the table at `secondary` level. |
| Ecosprin-AV | USV | Listings disagree on the atorvastatin strength (10 or 20 mg). Ecosprin 75 and 150 are now in the table at `secondary` level. |
| Amlong 5 | Micro Labs | Brand named, no composition. |
| Stamlo 5, Omez 20 | Dr. Reddy's | Only Russian-market pages and generic lists were found. |
| Telma-AM 40 | Glenmark | The Glenmark table lists only telmisartan 80 mg + amlodipine 5 mg under Telma AM. |
| Okacet Cold | Cipla | Two Cipla pages disagree on the ingredients. |
| Brufen 400 | Abbott | Abbott India lists Brufen as ibuprofen 200, 400 and 600 mg, seen only through a search result. |
| Saridon, Disprin, Vicks Action 500, Sinarest, Cheston Cold, Zerodol-P, D-Cold Total | various | Not searched to a manufacturer source. |
| Augmentin 625 Duo, Januvia, Janumet, Galvus, Concor, Met XL | various | Not searched to a manufacturer source. |

## How the Sun Pharma rows were read

The PDF's table was turned into text (`pdftotext -layout`) and each row split into its six columns. A row was kept when its form is a tablet or capsule (plain, SR, ER, XL, CR, DT, MD, OD), its strength is in mg or mcg, and the generic description names as many medicines as the strength has numbers ("SITAGLIPTIN + METFORMIN", "50/500 MG"). The product name is the brand and strength as printed, without the pack size ("ROSUVAS 10 MG TABLET 15" is "Rosuvas 10"). Salt words were removed from the ingredient names, as `normalize.ts` does when reading. A few spellings in the list were corrected to the standard name: hydroclorthiazide, fenofibrates, formoteral, desloratidine, mirtazepine, ivermectine, enzulatamide, methyl prednisolone, amoxycillin, chlorpheniramine, pentosan polysulphate. Left out: one row whose generic name could not be read (Univestin), and Sclerifuma (dimethyl fumarate), whose name the salt rule would cut to "dimethyl". The list is from April 2021: check a pack before relying on an entry.

## How the NLEM entries were made

Each entry is a generic name at one strength the list prints, for example "Warfarin 5 mg". The list is a regulator's, not a maker's, so these are `secondary`. Insulins are per mL. For the premixed insulin (30:70 regular to NPH, 40 IU/mL) the entry splits the 40 IU into 12 IU regular and 28 IU NPH; that split is worked out from the ratio, not printed.

## Not found, left out

- **Insulin brands (Lantus, Huminsulin, Human Mixtard).** Sanofi India's Lantus prescribing information link answered "not found" on 2026-12-22; the others were not searched. The NLEM insulins cover the duplicate and allergy checks by name.
- **Warfarin and acenocoumarol brands.** Not searched to a maker; acenocoumarol is not in NLEM 2022.
- **Augmentin 625 Duo.** GSK India's product page names Augmentin but prints no composition. The NLEM entry "Amoxicillin 500 mg + Clavulanic acid 125 mg" and Alkem's Clavam 625 have the same composition.

## Synonyms

The `synonyms` map in `table.json` holds 26 naming pairs, each an international nonproprietary name against its older British or United States name (acetaminophen and paracetamol, albuterol and salbutamol, frusemide and furosemide, and so on). These come from standard naming, not from a web source, and were not checked individually. Salt forms (hydrochloride, besylate, sodium) are handled in `src/core/rules/normalize.ts`.

## Medicine cautions

The cautions in `src/contract/medicineSafety.ts` come from these free sources, read on 2026-12-22:

- **2023 AGS Beers Criteria** (American Geriatrics Society, J Am Geriatr Soc 2023;71:2052–2081), the free author manuscript at https://pmc.ncbi.nlm.nih.gov/articles/PMC12478568/. Tables 2, 5 and 6 were read from the article's XML through NCBI's public E-utilities service. The wording in the app is a short paraphrase. The source's own limits (ages, creatinine clearance) are kept, and the eGFR stands in for creatinine clearance, as each caution says. Left out: the anticholinergic-burden and "three or more CNS-active medicines" rows of Table 5, warfarin and rivaroxaban as a first choice, and sliding-scale insulin.
- **US FDA labels on DailyMed**, read through the openFDA API (api.fda.gov): warfarin (section 7.3, drugs that increase bleeding risk), clopidogrel (7.2 and 7.4), sildenafil (4.1), simvastatin (4), methotrexate (7.1), spironolactone (7.1), metformin (2.3), and the opioid boxed warning on concomitant benzodiazepines (oxycodone label). Each caution links to the label it cites.
- **WHO ATC classification** (https://atcddd.fhi.no/atc_ddd_index/), for the classes in the same-kind check. Each class's members were checked against its ATC group (C10AA, A02BC, A02BA, C09AA, C09CA, C07A, C08CA, A10BB, A10BH, A10BK, M01A, N05BA, N06AB, N02A, B01AA/B01AF, C03CA). Antiplatelets and insulins are left out of that check, because two of them are often prescribed together on purpose.
