import '../../test/configureTesting';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AMBULANCE_NUMBER, EMERGENCY_NUMBER } from '../../../contract/askSafety';
import { IDS } from '../../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../../contract/services';
import { App } from '../../app/App';
import { routes } from '../../app/routes';
import { createMockServicesV2 } from '../../mock/v2/createMockServicesV2';
import { setFeatureOn } from '../flags';
import { DEFAULT_LANGUAGE, forgetLanguage, LANGUAGE_KEY } from './language';
import type { CardStringKey, CardStrings, LanguageCode } from './strings';
import { ENGLISH, LANGUAGES, STRINGS } from './strings';

const make = () => createMockServicesV2({ delayMs: 0, fail: () => null });
const PATH = '/passport/emergency/languages';

function renderAt(path: string, services: CareVaultServices) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return router;
}
const card = (language: string, name = 'Ramesh Iyer') => screen.findByRole('article', { name: `Emergency card for ${name} in ${language} and English` });
const row = (article: HTMLElement, key: string) => article.querySelector<HTMLElement>(`[data-row="${key}"]`)!;
const term = (article: HTMLElement, key: string) => within(row(article, key)).getByRole('term');
const definition = (article: HTMLElement, key: string) => within(row(article, key)).getByRole('definition');

// Each language's own script, by Unicode block.
const SCRIPT: Record<LanguageCode, RegExp> = {
  hi: /[ऀ-ॿ]/, mr: /[ऀ-ॿ]/, bn: /[ঀ-৿]/, gu: /[઀-૿]/,
  ta: /[஀-௿]/, te: /[ఀ-౿]/, kn: /[ಀ-೿]/, ml: /[ഀ-ൿ]/,
};

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the strings table', () => {
  it('has every key, and nothing else, in every language (also enforced by its type)', () => {
    // Compile-time: a language missing a key, or with an extra one, does not type-check.
    const complete: Record<LanguageCode, Record<CardStringKey, string>> = STRINGS;
    // @ts-expect-error a language without every key is not a CardStrings
    const missing: CardStrings = { languageName: 'x' };
    void missing;

    const keys = Object.keys(ENGLISH).sort();
    expect(Object.keys(complete).sort()).toEqual(LANGUAGES.map((l) => l.code).sort());
    expect(LANGUAGES.map((l) => l.english)).toEqual(['Hindi', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Bengali', 'Marathi', 'Gujarati']);
    for (const { code } of LANGUAGES) {
      const table = STRINGS[code];
      expect(Object.keys(table).sort(), code).toEqual(keys);
      for (const key of keys as CardStringKey[]) {
        const text = table[key];
        expect(typeof text === 'string' && text.trim().length > 0 && text === text.trim(), `${code}.${key}`).toBe(true);
        expect(text, `${code}.${key} is in its own script`).toMatch(SCRIPT[code]);
        expect(text, `${code}.${key} has no Latin letters`).not.toMatch(/[A-Za-z]/);
      }
      expect(table.callForHelp, `${code}.callForHelp`).toContain(EMERGENCY_NUMBER);
      expect(table.callForHelp, `${code}.callForHelp`).toContain(AMBULANCE_NUMBER);
    }
    expect(ENGLISH.callForHelp).toBe(`Call ${EMERGENCY_NUMBER} for emergency help, ${AMBULANCE_NUMBER} for an ambulance`);
  });
});

describe('Emergency card in other languages', () => {
  it('is linked from Home under More', async () => {
    const router = renderAt('/', make());
    const more = await screen.findByRole('region', { name: 'More' });
    await userEvent.click(within(more).getByRole('link', { name: /Emergency card in Hindi, Tamil…/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe(PATH));
    expect(await screen.findByRole('heading', { level: 1, name: 'Emergency card in other languages' })).toBeInTheDocument();
    expect(document.title).toBe('Emergency card in other languages · CareVault');
  });

  it('shows the person’s details as recorded, with each label in Hindi over the English, and makes no request', async () => {
    const fetchMock = vi.fn(async () => { throw new Error('no network'); });
    vi.stubGlobal('fetch', fetchMock);
    renderAt(PATH, make());
    const article = await card('Hindi');
    expect(screen.getByText('Translation of labels only; medical details are as recorded.', { selector: 'p' })).toBeVisible();
    expect(screen.getByRole('radio', { name: /Hindi/ })).toBeChecked();

    expect(term(article, 'name')).toHaveTextContent('नामName');
    expect(definition(article, 'name')).toHaveTextContent('Ramesh Iyer');
    expect(term(article, 'age')).toHaveTextContent('उम्रAge');
    expect(definition(article, 'age')).toHaveTextContent('71');
    expect(term(article, 'bloodGroup')).toHaveTextContent('रक्त समूहBlood group');
    expect(definition(article, 'bloodGroup')).toHaveTextContent(/^B\+$/);
    expect(term(article, 'allergies')).toHaveTextContent('एलर्जीAllergies');
    expect(definition(article, 'allergies')).toHaveTextContent(/^Sulfa drugs: rash$/);
    expect(term(article, 'emergencyContact')).toHaveTextContent('आपातकालीन संपर्कEmergency contact');
    expect(definition(article, 'emergencyContact')).toHaveTextContent(/^Anjali Iyer, \+91 90000 00000$/);
    expect(term(article, 'medicinesNow')).toHaveTextContent('अभी ली जा रही दवाइयाँMedicines taken now');
    expect(definition(article, 'medicinesNow')).toHaveTextContent('Amlodipine 10 mg: 1 tablet, morning');
    expect(definition(article, 'medicinesNow')).toHaveTextContent('Dolo 650');
    expect(definition(article, 'notConfirmed')).toHaveTextContent('Atorvastatin 10 mg');
    expect(definition(article, 'conditions')).toHaveTextContent('High blood pressure');
    expect(definition(article, 'doctors')).toHaveTextContent(/^Dr\. Kavita Rao, CardiologyDr\. Suresh Menon, Diabetology$/);

    // Recorded details carry no Indic script: nothing was translated or transliterated.
    for (const key of ['name', 'age', 'bloodGroup', 'allergies', 'emergencyContact', 'medicinesNow', 'notConfirmed', 'conditions', 'doctors']) {
      expect(definition(article, key).textContent, key).not.toMatch(/[ऀ-෿]/);
    }
    // Translated text is marked with its language, in a font stack that has the script.
    const hindi = within(term(article, 'bloodGroup')).getByText('रक्त समूह');
    expect(hindi).toHaveAttribute('lang', 'hi');
    expect(hindi.style.fontFamily).toContain('Noto Sans Devanagari');
    expect(article).toHaveAttribute('translate', 'no');

    const numbers = row(article, 'emergencyNumbers');
    expect(numbers).toHaveTextContent('आपातकालीन मदद के लिए 112 पर, एम्बुलेंस के लिए 108 पर कॉल करें');
    expect(numbers).toHaveTextContent('Call 112 for emergency help, 108 for an ambulance');
    expect(within(within(numbers).getByRole('list', { name: 'Emergency numbers' })).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['tel:112', 'tel:108', 'tel:911']);
    expect(article).toHaveTextContent('यह कार्ड परिवार ने बनाया है। व्यक्ति के डॉक्टर से पुष्टि करें।');
    expect(article).toHaveTextContent("This card was made by the family. Check with the person's doctor.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('remembers the chosen language in this browser', async () => {
    renderAt(PATH, make());
    await card('Hindi');
    await userEvent.click(screen.getByRole('radio', { name: /Tamil/ }));
    const article = await card('Tamil');
    expect(term(article, 'bloodGroup')).toHaveTextContent('இரத்த வகைBlood group');
    expect(definition(article, 'bloodGroup')).toHaveTextContent(/^B\+$/);
    expect(localStorage.getItem(LANGUAGE_KEY)).toBe('ta');

    cleanup();
    renderAt(PATH, make());
    expect(await card('Tamil')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Tamil/ })).toBeChecked();
    expect(screen.getAllByRole('radio')).toHaveLength(8);

    // Every language renders its card.
    for (const { code, english } of LANGUAGES) {
      await userEvent.click(screen.getByRole('radio', { name: new RegExp(english) }));
      expect(term(await card(english), 'allergies')).toHaveTextContent(`${STRINGS[code].allergies}Allergies`);
    }

    // Erasing the device forgets it; deleting one profile does not.
    forgetLanguage('some-profile');
    expect(localStorage.getItem(LANGUAGE_KEY)).toBe('gu');
    forgetLanguage(null);
    expect(localStorage.getItem(LANGUAGE_KEY)).toBeNull();
  });

  it('a stored value that is not a language falls back to Hindi', async () => {
    localStorage.setItem(LANGUAGE_KEY, 'xx');
    renderAt(PATH, make());
    expect(DEFAULT_LANGUAGE).toBe('hi');
    expect(await card('Hindi')).toBeInTheDocument();
  });

  it('the print button prints the card', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderAt(PATH, make());
    await card('Hindi');
    await userEvent.click(screen.getByRole('button', { name: 'Print the card' }));
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('says "No known allergies" in both languages', async () => {
    localStorage.setItem('cv.profileId', IDS.lakshmi);
    localStorage.setItem(LANGUAGE_KEY, 'bn');
    renderAt(PATH, make());
    const article = await card('Bengali', 'Lakshmi Iyer');
    expect(definition(article, 'allergies')).toHaveTextContent('কোনো জানা অ্যালার্জি নেইNo known allergies');
    expect(definition(article, 'bloodGroup')).toHaveTextContent('নথিভুক্ত করা হয়নিNot recorded');
  });

  it('says "Not recorded" when nothing about allergies was entered', async () => {
    const s = make();
    await s.profiles.create({ name: 'Meera Nair', relation: 'Myself', birthYear: null, caregiverName: '', caregiverRelation: '', emergencyContact: null });
    localStorage.setItem('cv.profileId', (await s.profiles.list()).at(-1)!.id);
    renderAt(PATH, s);
    const article = await card('Hindi', 'Meera Nair');
    expect(definition(article, 'allergies')).toHaveTextContent('दर्ज नहीं हैNot recorded');
    expect(definition(article, 'age')).toHaveTextContent('दर्ज नहीं हैNot recorded');
    expect(definition(article, 'emergencyContact')).toHaveTextContent('नहीं जोड़ा गयाNot added');
    expect(definition(article, 'medicinesNow')).toHaveTextContent('कुछ दर्ज नहीं हैNone recorded');
    expect(article.querySelector('[data-row="notConfirmed"]')).toBeNull();
  });

  it('turned off: the page says so and Home has no link', async () => {
    setFeatureOn('card-languages', false);
    renderAt(PATH, make());
    expect(await screen.findByRole('heading', { level: 1, name: 'Emergency card in other languages is turned off' })).toBeInTheDocument();
    expect(screen.queryByRole('article')).toBeNull();
    cleanup();
    renderAt('/', make());
    const more = await screen.findByRole('region', { name: 'More' });
    expect(within(more).queryByRole('link', { name: /Emergency card in Hindi/ })).toBeNull();
  });
});
