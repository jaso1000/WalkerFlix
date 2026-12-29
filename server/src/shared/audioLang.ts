// Does a file have sound in the language someone listens in?

// Files say 'eng' (or the older 'fre'), settings 'en' (src/lib/subtitlePrefs.ts has the same list).
const TWO: Record<string, string> = {
  eng: 'en', spa: 'es', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', ita: 'it', por: 'pt', dut: 'nl', nld: 'nl',
  jpn: 'ja', kor: 'ko', chi: 'zh', zho: 'zh', rus: 'ru', swe: 'sv', nor: 'no', nob: 'no', nb: 'no', dan: 'da', fin: 'fi',
  pol: 'pl', ara: 'ar', hin: 'hi', tur: 'tr', gre: 'el', ell: 'el', heb: 'he', mao: 'mi', mri: 'mi',
  cze: 'cs', ces: 'cs', hun: 'hu', ind: 'id', rum: 'ro', ron: 'ro', tha: 'th', ukr: 'uk', vie: 'vi',
};
const short = (code: string) => {
  const l = code.toLowerCase().split(/[-_]/)[0];
  return TWO[l] ?? l;
};
export const sameLang = (a: string, b: string) => short(a) === short(b);

/** 'en' -> 'English' */
export function langName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(short(code)) ?? code;
  } catch {
    return code;
  }
}

/** Only when every track says it's something else: one that doesn't say might well be the one wanted. */
export function lacksLang(audio: { language?: string; title?: string }[], want: string): boolean {
  if (!audio.length) return false;
  const name = langName(want).toLowerCase();
  return audio.every((a) => !!a.language && !['und', 'mul', 'mis', 'zxx', 'qaa'].includes(a.language.toLowerCase()) && !sameLang(a.language, want) && !a.title?.toLowerCase().includes(name));
}

/** The release name says it has this language: "Dual Audio", "English Dub"... */
export function saysLang(title: string, want: string): boolean {
  const n = title.replace(/[^a-z0-9]+/gi, ' ');
  return new RegExp(`\\b(${langName(want).replace(/[^a-z]+/gi, '.')}${short(want) === 'en' ? '|eng|dub|dubbed' : ''}|dual( audio)?)\\b`, 'i').test(n);
}
