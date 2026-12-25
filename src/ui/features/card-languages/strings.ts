// The fixed labels and sentences of the emergency card, in English and in eight Indian languages.
//
// These translations were written for this app. They have not been checked by a professional
// translator: each language should be reviewed by a native speaker before anyone relies on it.
//
// Only labels and fixed sentences are translated. Names, medicine names, allergies, conditions,
// instructions and phone numbers are never translated or transliterated: the card shows them
// exactly as recorded.
//
// Every language must have every key: the table's type makes a missing or extra key a compile
// error, and cardLanguages.test.tsx checks the same at run time.

export interface CardStrings {
  /** The language's own name, in its own script. */
  languageName: string;
  cardTitle: string;
  name: string;
  age: string;
  bloodGroup: string;
  allergies: string;
  /** Above a medicine that matches a recorded allergy (the shared rules' finding, as written). */
  allergyConflict: string;
  /** Before the number of the other safety findings, which the passport lists. */
  otherFindings: string;
  noKnownAllergies: string;
  notRecorded: string;
  conditions: string;
  medicinesNow: string;
  notConfirmed: string;
  noneRecorded: string;
  emergencyContact: string;
  notAdded: string;
  doctors: string;
  emergencyNumbers: string;
  /** Must keep the numbers 112 and 108. */
  callForHelp: string;
  madeByFamily: string;
}

export type CardStringKey = keyof CardStrings;

export const ENGLISH: CardStrings = {
  languageName: 'English',
  cardTitle: 'Emergency health card',
  name: 'Name',
  age: 'Age',
  bloodGroup: 'Blood group',
  allergies: 'Allergies',
  allergyConflict: 'Medicines and a recorded allergy',
  otherFindings: 'Other safety findings (listed on the passport)',
  noKnownAllergies: 'No known allergies',
  notRecorded: 'Not recorded',
  conditions: 'Conditions',
  medicinesNow: 'Medicines taken now',
  notConfirmed: 'Current use not confirmed',
  noneRecorded: 'None recorded',
  emergencyContact: 'Emergency contact',
  notAdded: 'Not added',
  doctors: 'Doctors',
  emergencyNumbers: 'Emergency numbers',
  callForHelp: 'Call 112 for emergency help, 108 for an ambulance',
  madeByFamily: "This card was made by the family. Check with the person's doctor.",
};

export type LanguageCode = 'hi' | 'ta' | 'te' | 'kn' | 'ml' | 'bn' | 'mr' | 'gu';

/** In the order the picker shows them. */
export const LANGUAGES: readonly { code: LanguageCode; english: string }[] = [
  { code: 'hi', english: 'Hindi' },
  { code: 'ta', english: 'Tamil' },
  { code: 'te', english: 'Telugu' },
  { code: 'kn', english: 'Kannada' },
  { code: 'ml', english: 'Malayalam' },
  { code: 'bn', english: 'Bengali' },
  { code: 'mr', english: 'Marathi' },
  { code: 'gu', english: 'Gujarati' },
];

export const STRINGS: Record<LanguageCode, CardStrings> = {
  hi: {
    languageName: 'हिन्दी',
    cardTitle: 'आपातकालीन स्वास्थ्य कार्ड',
    name: 'नाम',
    age: 'उम्र',
    bloodGroup: 'रक्त समूह',
    allergies: 'एलर्जी',
    allergyConflict: 'दवाएँ और दर्ज एलर्जी',
    otherFindings: 'अन्य सुरक्षा बातें (पासपोर्ट में सूचीबद्ध)',
    noKnownAllergies: 'कोई ज्ञात एलर्जी नहीं',
    notRecorded: 'दर्ज नहीं है',
    conditions: 'बीमारियाँ',
    medicinesNow: 'अभी ली जा रही दवाइयाँ',
    notConfirmed: 'अभी ली जा रही हैं या नहीं, पक्का नहीं',
    noneRecorded: 'कुछ दर्ज नहीं है',
    emergencyContact: 'आपातकालीन संपर्क',
    notAdded: 'नहीं जोड़ा गया',
    doctors: 'डॉक्टर',
    emergencyNumbers: 'आपातकालीन नंबर',
    callForHelp: 'आपातकालीन मदद के लिए 112 पर, एम्बुलेंस के लिए 108 पर कॉल करें',
    madeByFamily: 'यह कार्ड परिवार ने बनाया है। व्यक्ति के डॉक्टर से पुष्टि करें।',
  },
  ta: {
    languageName: 'தமிழ்',
    cardTitle: 'அவசர சுகாதார அட்டை',
    name: 'பெயர்',
    age: 'வயது',
    bloodGroup: 'இரத்த வகை',
    allergies: 'ஒவ்வாமைகள்',
    allergyConflict: 'மருந்துகளும் பதிவான ஒவ்வாமையும்',
    otherFindings: 'பிற பாதுகாப்புக் குறிப்புகள் (பாஸ்போர்ட்டில் உள்ளன)',
    noKnownAllergies: 'அறியப்பட்ட ஒவ்வாமை எதுவும் இல்லை',
    notRecorded: 'பதிவு செய்யப்படவில்லை',
    conditions: 'உடல்நலப் பிரச்சினைகள்',
    medicinesNow: 'தற்போது எடுத்துக்கொள்ளும் மருந்துகள்',
    notConfirmed: 'தற்போது எடுத்துக்கொள்கிறாரா என்பது உறுதி செய்யப்படவில்லை',
    noneRecorded: 'எதுவும் பதிவு செய்யப்படவில்லை',
    emergencyContact: 'அவசரத் தொடர்பு',
    notAdded: 'சேர்க்கப்படவில்லை',
    doctors: 'மருத்துவர்கள்',
    emergencyNumbers: 'அவசர எண்கள்',
    callForHelp: 'அவசர உதவிக்கு 112, ஆம்புலன்ஸுக்கு 108 என்ற எண்ணை அழைக்கவும்',
    madeByFamily: 'இந்த அட்டையைக் குடும்பத்தினர் தயாரித்தனர். அந்த நபரின் மருத்துவரிடம் சரிபார்க்கவும்.',
  },
  te: {
    languageName: 'తెలుగు',
    cardTitle: 'అత్యవసర ఆరోగ్య కార్డు',
    name: 'పేరు',
    age: 'వయస్సు',
    bloodGroup: 'రక్త వర్గం',
    allergies: 'అలెర్జీలు',
    allergyConflict: 'మందులు మరియు నమోదైన అలెర్జీ',
    otherFindings: 'ఇతర భద్రతా అంశాలు (పాస్‌పోర్ట్‌లో ఉన్నాయి)',
    noKnownAllergies: 'తెలిసిన అలెర్జీలు ఏవీ లేవు',
    notRecorded: 'నమోదు చేయలేదు',
    conditions: 'ఆరోగ్య సమస్యలు',
    medicinesNow: 'ప్రస్తుతం వాడుతున్న మందులు',
    notConfirmed: 'ప్రస్తుతం వాడుతున్నారో లేదో నిర్ధారించలేదు',
    noneRecorded: 'ఏవీ నమోదు చేయలేదు',
    emergencyContact: 'అత్యవసర సంప్రదింపు',
    notAdded: 'జోడించలేదు',
    doctors: 'వైద్యులు',
    emergencyNumbers: 'అత్యవసర నంబర్లు',
    callForHelp: 'అత్యవసర సహాయం కోసం 112కు, అంబులెన్స్ కోసం 108కు కాల్ చేయండి',
    madeByFamily: 'ఈ కార్డును కుటుంబ సభ్యులు తయారు చేశారు. ఆ వ్యక్తి వైద్యునితో సరిచూసుకోండి.',
  },
  kn: {
    languageName: 'ಕನ್ನಡ',
    cardTitle: 'ತುರ್ತು ಆರೋಗ್ಯ ಕಾರ್ಡ್',
    name: 'ಹೆಸರು',
    age: 'ವಯಸ್ಸು',
    bloodGroup: 'ರಕ್ತದ ಗುಂಪು',
    allergies: 'ಅಲರ್ಜಿಗಳು',
    allergyConflict: 'ಔಷಧಗಳು ಮತ್ತು ದಾಖಲಾದ ಅಲರ್ಜಿ',
    otherFindings: 'ಇತರ ಸುರಕ್ಷತಾ ಅಂಶಗಳು (ಪಾಸ್‌ಪೋರ್ಟ್‌ನಲ್ಲಿ ಪಟ್ಟಿ ಮಾಡಲಾಗಿದೆ)',
    noKnownAllergies: 'ತಿಳಿದಿರುವ ಯಾವುದೇ ಅಲರ್ಜಿ ಇಲ್ಲ',
    notRecorded: 'ದಾಖಲಿಸಿಲ್ಲ',
    conditions: 'ಆರೋಗ್ಯ ಸಮಸ್ಯೆಗಳು',
    medicinesNow: 'ಈಗ ತೆಗೆದುಕೊಳ್ಳುತ್ತಿರುವ ಔಷಧಿಗಳು',
    notConfirmed: 'ಈಗ ತೆಗೆದುಕೊಳ್ಳುತ್ತಿದ್ದಾರೆಯೇ ಎಂಬುದು ಖಚಿತವಾಗಿಲ್ಲ',
    noneRecorded: 'ಯಾವುದೂ ದಾಖಲಾಗಿಲ್ಲ',
    emergencyContact: 'ತುರ್ತು ಸಂಪರ್ಕ',
    notAdded: 'ಸೇರಿಸಿಲ್ಲ',
    doctors: 'ವೈದ್ಯರು',
    emergencyNumbers: 'ತುರ್ತು ಸಂಖ್ಯೆಗಳು',
    callForHelp: 'ತುರ್ತು ಸಹಾಯಕ್ಕಾಗಿ 112, ಆಂಬ್ಯುಲೆನ್ಸ್‌ಗಾಗಿ 108 ಸಂಖ್ಯೆಗೆ ಕರೆ ಮಾಡಿ',
    madeByFamily: 'ಈ ಕಾರ್ಡ್ ಅನ್ನು ಕುಟುಂಬದವರು ಮಾಡಿದ್ದಾರೆ. ಆ ವ್ಯಕ್ತಿಯ ವೈದ್ಯರೊಂದಿಗೆ ಖಚಿತಪಡಿಸಿಕೊಳ್ಳಿ.',
  },
  ml: {
    languageName: 'മലയാളം',
    cardTitle: 'അടിയന്തര ആരോഗ്യ കാർഡ്',
    name: 'പേര്',
    age: 'പ്രായം',
    bloodGroup: 'രക്തഗ്രൂപ്പ്',
    allergies: 'അലർജികൾ',
    allergyConflict: 'മരുന്നുകളും രേഖപ്പെടുത്തിയ അലർജിയും',
    otherFindings: 'മറ്റ് സുരക്ഷാ കണ്ടെത്തലുകൾ (പാസ്‌പോർട്ടിൽ ഉണ്ട്)',
    noKnownAllergies: 'അറിയപ്പെടുന്ന അലർജികളൊന്നുമില്ല',
    notRecorded: 'രേഖപ്പെടുത്തിയിട്ടില്ല',
    conditions: 'ആരോഗ്യപ്രശ്നങ്ങൾ',
    medicinesNow: 'ഇപ്പോൾ കഴിക്കുന്ന മരുന്നുകൾ',
    notConfirmed: 'ഇപ്പോൾ കഴിക്കുന്നുണ്ടോ എന്ന് ഉറപ്പാക്കിയിട്ടില്ല',
    noneRecorded: 'ഒന്നും രേഖപ്പെടുത്തിയിട്ടില്ല',
    emergencyContact: 'അടിയന്തര സാഹചര്യത്തിൽ ബന്ധപ്പെടേണ്ടയാൾ',
    notAdded: 'ചേർത്തിട്ടില്ല',
    doctors: 'ഡോക്ടർമാർ',
    emergencyNumbers: 'അടിയന്തര നമ്പറുകൾ',
    callForHelp: 'അടിയന്തര സഹായത്തിന് 112, ആംബുലൻസിന് 108 എന്ന നമ്പറിൽ വിളിക്കുക',
    madeByFamily: 'ഈ കാർഡ് തയ്യാറാക്കിയത് കുടുംബാംഗങ്ങളാണ്. ആ വ്യക്തിയുടെ ഡോക്ടറുമായി ഉറപ്പുവരുത്തുക.',
  },
  bn: {
    languageName: 'বাংলা',
    cardTitle: 'জরুরি স্বাস্থ্য কার্ড',
    name: 'নাম',
    age: 'বয়স',
    bloodGroup: 'রক্তের গ্রুপ',
    allergies: 'অ্যালার্জি',
    allergyConflict: 'ওষুধ এবং নথিভুক্ত অ্যালার্জি',
    otherFindings: 'অন্যান্য নিরাপত্তা বিষয় (পাসপোর্টে তালিকাভুক্ত)',
    noKnownAllergies: 'কোনো জানা অ্যালার্জি নেই',
    notRecorded: 'নথিভুক্ত করা হয়নি',
    conditions: 'স্বাস্থ্য সমস্যা',
    medicinesNow: 'এখন যে ওষুধগুলি খাচ্ছেন',
    notConfirmed: 'এখন খাচ্ছেন কি না, নিশ্চিত নয়',
    noneRecorded: 'কিছুই নথিভুক্ত করা হয়নি',
    emergencyContact: 'জরুরি যোগাযোগ',
    notAdded: 'যোগ করা হয়নি',
    doctors: 'ডাক্তার',
    emergencyNumbers: 'জরুরি নম্বর',
    callForHelp: 'জরুরি সাহায্যের জন্য 112, অ্যাম্বুলেন্সের জন্য 108 নম্বরে ফোন করুন',
    madeByFamily: 'এই কার্ডটি পরিবারের লোকেরা তৈরি করেছেন। ব্যক্তির ডাক্তারের সঙ্গে মিলিয়ে নিন।',
  },
  mr: {
    languageName: 'मराठी',
    cardTitle: 'आपत्कालीन आरोग्य कार्ड',
    name: 'नाव',
    age: 'वय',
    bloodGroup: 'रक्तगट',
    allergies: 'ॲलर्जी',
    allergyConflict: 'औषधे आणि नोंदवलेली ॲलर्जी',
    otherFindings: 'इतर सुरक्षा बाबी (पासपोर्टमध्ये नोंदवलेल्या)',
    noKnownAllergies: 'कोणतीही ज्ञात ॲलर्जी नाही',
    notRecorded: 'नोंद केलेली नाही',
    conditions: 'आजार',
    medicinesNow: 'सध्या घेत असलेली औषधे',
    notConfirmed: 'सध्या घेत आहेत की नाही, खात्री नाही',
    noneRecorded: 'काहीही नोंदवलेले नाही',
    emergencyContact: 'आपत्कालीन संपर्क',
    notAdded: 'जोडलेला नाही',
    doctors: 'डॉक्टर',
    emergencyNumbers: 'आपत्कालीन क्रमांक',
    callForHelp: 'आपत्कालीन मदतीसाठी 112 वर, रुग्णवाहिकेसाठी 108 वर कॉल करा',
    madeByFamily: 'हे कार्ड कुटुंबीयांनी बनवले आहे. त्या व्यक्तीच्या डॉक्टरांकडून खात्री करून घ्या.',
  },
  gu: {
    languageName: 'ગુજરાતી',
    cardTitle: 'કટોકટી આરોગ્ય કાર્ડ',
    name: 'નામ',
    age: 'ઉંમર',
    bloodGroup: 'રક્ત જૂથ',
    allergies: 'એલર્જી',
    allergyConflict: 'દવાઓ અને નોંધાયેલી એલર્જી',
    otherFindings: 'અન્ય સલામતી બાબતો (પાસપોર્ટમાં નોંધાયેલી)',
    noKnownAllergies: 'કોઈ જાણીતી એલર્જી નથી',
    notRecorded: 'નોંધાયેલું નથી',
    conditions: 'બીમારીઓ',
    medicinesNow: 'હાલમાં લેવાતી દવાઓ',
    notConfirmed: 'હાલમાં લે છે કે નહીં, તેની ખાતરી નથી',
    noneRecorded: 'કંઈ નોંધાયેલું નથી',
    emergencyContact: 'કટોકટી સંપર્ક',
    notAdded: 'ઉમેર્યું નથી',
    doctors: 'ડૉક્ટર',
    emergencyNumbers: 'કટોકટી નંબરો',
    callForHelp: 'કટોકટી મદદ માટે 112, એમ્બ્યુલન્સ માટે 108 પર ફોન કરો',
    madeByFamily: 'આ કાર્ડ પરિવારે બનાવ્યું છે. વ્યક્તિના ડૉક્ટર પાસે ખાતરી કરો.',
  },
};
