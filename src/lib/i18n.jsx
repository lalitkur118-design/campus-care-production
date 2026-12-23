import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const KEY = 'campus_care_lang';

/**
 * Hindi / English. Anything without a Hindi entry falls back to English, so a missing translation never shows a blank or a key.
 * Covered: navigation, status and priority names, the complaint form, the conversation / private-note panel, merge and duplicate hints.
 */
export const MESSAGES = {
  en: {},
  hi: {
    'home.title': 'कैंपस की समस्याएँ, हल होने तक पीछा किया जाएगा।', 'home.lead': 'पानी, भोजन, बिजली या रखरखाव की समस्या एक मिनट में दर्ज करें। देखें कि कौन देख रहा है और हर चरण पर संदेश पाएँ।', 'home.register': 'नए छात्र? पंजीकरण करें', 'home.toDashboard': 'डैशबोर्ड पर जाएँ', 'home.note': 'पंजीकरण के लिए कॉलेज ईमेल और रोल नंबर चाहिए।', 'home.reportAbout': 'आप किस बारे में शिकायत करना चाहते हैं?',
    'lang.switch': 'भाषा बदलें', 'lang.short': 'EN',
    'nav.home': 'होम', 'nav.about': 'हमारे बारे में', 'nav.water': 'पानी', 'nav.food': 'भोजन', 'nav.electricity': 'बिजली', 'nav.maintenance': 'रखरखाव',
    'nav.register': 'पंजीकरण', 'nav.login': 'लॉगिन', 'nav.logout': 'लॉगआउट',
    'nav.dashboard': 'डैशबोर्ड', 'nav.new': 'नई शिकायत', 'nav.complaints': 'मेरी शिकायतें', 'nav.notifications': 'सूचनाएँ', 'nav.profile': 'प्रोफ़ाइल',
    'nav.complaints.admin': 'शिकायतें', 'nav.dashboard.admin': 'अवलोकन', 'nav.assignments': 'मुझे सौंपी गई शिकायतें', 'nav.registrations': 'पंजीकरण', 'nav.users': 'उपयोगकर्ता', 'nav.staff': 'स्टाफ़', 'nav.departments': 'विभाग',
    'nav.announcements': 'सूचनाएँ व घोषणाएँ', 'nav.analytics': 'विश्लेषण', 'nav.reports': 'रिपोर्ट', 'nav.audit': 'ऑडिट लॉग', 'nav.deliveries': 'संदेश स्थिति',
    'status.SUBMITTED': 'दर्ज की गई', 'status.UNDER_REVIEW': 'समीक्षा में', 'status.ASSIGNED': 'सौंपी गई', 'status.ACCEPTED': 'स्वीकार की गई', 'status.IN_PROGRESS': 'काम जारी है',
    'status.ON_HOLD': 'रोकी गई', 'status.RESOLVED': 'हल हो गई', 'status.REOPENED': 'फिर से खोली गई', 'status.REJECTED': 'अस्वीकृत', 'status.CLOSED': 'बंद',
    'priority.low': 'कम', 'priority.medium': 'मध्यम', 'priority.high': 'ज़रूरी',
    'form.title': 'नई शिकायत', 'form.subtitle': 'बताइए क्या समस्या है और कहाँ है। हर चरण पर आपको सूचना मिलेगी।',
    'form.complaintTitle': 'शिकायत का शीर्षक', 'form.titlePlaceholder': 'समस्या संक्षेप में लिखें', 'form.category': 'श्रेणी', 'form.select': 'चुनें…',
    'form.department': 'विभाग', 'form.anyDepartment': 'पता नहीं / कोई भी', 'form.location': 'स्थान', 'form.locationPlaceholder': 'ब्लॉक, कमरा या जगह',
    'form.priority': 'प्राथमिकता', 'form.priorityHigh': 'ज़रूरी (सुरक्षा या आपात)', 'form.description': 'विवरण', 'form.descriptionPlaceholder': 'क्या हुआ, कब से, और आप पर क्या असर पड़ रहा है',
    'form.submit': 'शिकायत दर्ज करें', 'form.submitting': 'दर्ज हो रही है…',
    'form.anonymous': 'गुमनाम शिकायत (नाम स्टाफ़ से छिपा रहेगा)',
    'form.anonymousHelp': 'आपकी पहचान स्टाफ़ और अन्य लोगों को नहीं दिखेगी। प्रशासक (एडमिन) शिकायत के दुरुपयोग से बचाव के लिए पहचान देख सकता है। रोज़ सीमित गुमनाम शिकायतें ही दी जा सकती हैं। शिकायत के विवरण या फ़ोटो में अपना नाम न लिखें।',
    'form.similarTitle': 'इसी जगह की ऐसी ही शिकायत पहले से खुली है', 'form.similarHelp': 'अगर यह वही समस्या है तो नई शिकायत की ज़रूरत नहीं हो सकती। फिर भी चाहें तो दर्ज कर सकते हैं।',
    'chat.title': 'बातचीत', 'chat.empty': 'अभी कोई संदेश नहीं।', 'chat.placeholder': 'संदेश लिखें…', 'chat.send': 'भेजें', 'chat.attach': 'फ़ोटो जोड़ें',
    'chat.infoRequest': 'छात्र से और जानकारी / फ़ोटो माँगें', 'chat.infoBadge': 'जानकारी माँगी गई', 'chat.internal': 'निजी नोट (छात्र को नहीं दिखेगा)', 'chat.internalBadge': 'निजी नोट',
    'chat.internalHint': 'यह नोट केवल एडमिन और सौंपे गए स्टाफ़ को दिखेगा।', 'chat.closed': 'यह शिकायत बंद है। बातचीत जारी रखने के लिए इसे फिर से खोलें।',
    'merge.title': 'डुप्लिकेट शिकायत मिलाएँ', 'merge.help': 'इस शिकायत को उस शिकायत में मिला दें जिस पर पहले से काम चल रहा है। शिकायतकर्ता को अपडेट मिलते रहेंगे।',
    'merge.button': 'मिलाएँ', 'merge.pick': 'मुख्य शिकायत चुनें…', 'merge.duplicates': 'इसमें मिलाई गई शिकायतें', 'merge.mergedInto': 'इसमें मिलाई गई',
    'detail.anonymous': 'गुमनाम', 'detail.overdue': 'देरी', 'detail.timeline': 'ट्रैकिंग टाइमलाइन', 'detail.attachments': 'संलग्न चित्र',
    'reports.title': 'रिपोर्ट', 'reports.subtitle': 'विभाग और श्रेणी के अनुसार शिकायतें और औसत समाधान समय', 'reports.print': 'PDF / प्रिंट', 'reports.csv': 'CSV डाउनलोड',
    'reports.department': 'विभाग के अनुसार', 'reports.category': 'श्रेणी के अनुसार'
  }
};

const Ctx = createContext({ lang: 'en', setLang: () => {}, t: (key, fallback) => fallback ?? MESSAGES.en[key] ?? key });

function initialLang() { try { const v = localStorage.getItem(KEY); return v === 'hi' ? 'hi' : 'en'; } catch { return 'en'; } }

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(initialLang);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const setLang = useCallback(next => { setLangState(next); try { localStorage.setItem(KEY, next); } catch { /* storage unavailable */ } }, []);
  const t = useCallback((key, fallback) => MESSAGES[lang]?.[key] ?? fallback ?? MESSAGES.en[key] ?? key, [lang]);
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useT = () => useContext(Ctx);

export function LanguageToggle({ className = 'text-ink-600 hover:bg-ink-100' }) {
  const { lang, setLang } = useT();
  return <button type="button" onClick={() => setLang(lang === 'hi' ? 'en' : 'hi')} aria-label={lang === 'hi' ? 'Switch to English' : 'भाषा हिन्दी में बदलें'} className={`rounded-lg px-2.5 py-2 text-sm font-semibold ${className}`}>{lang === 'hi' ? 'EN' : 'हिन्दी'}</button>;
}
