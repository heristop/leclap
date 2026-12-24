// One spelling for the ways a transcript writes the same Japanese or Hindi sound, so the lexicon lists each once. Text
// in any other script comes back as it is. Pure.

const KANA = /[\u3041-\u30ff\uff66-\uff9f]/;
const DEVANAGARI = /[\u0900-\u097f]/;
const SMALL_VOWELS: Readonly<Record<string, string>> = { ぁ: 'あ', ぃ: 'い', ぅ: 'う', ぇ: 'え', ぉ: 'お' };

// Hiragana and katakana hold the same sounds, this far apart.
const KATAKANA_OFFSET = 0x60;

function hiragana(text: string): string {
  return text.replace(/[\u30a1-\u30f6]/g, (kana) => String.fromCodePoint((kana.codePointAt(0) ?? 0) - KATAKANA_OFFSET));
}

// "ｴｰﾄ", "エート" and "えーーと" are "えーと"; "あの〜" is "あのー"; "えぇと" is "ええと".
function plainKana(text: string): string {
  return hiragana(text.normalize('NFKC'))
    .replace(/[ぁぃぅぇぉ]/g, (small) => SMALL_VOWELS[small])
    .replace(/(?<=[\u3041-\u3096ー])[〜~‐–—―-]+/g, 'ー')
    .replace(/ー+/g, 'ー');
}

// No joiners, one nasal sign, no sign written twice, no silent mark at the end ("उम्" is "उम").
function plainDevanagari(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\u200b-\u200d]/g, '')
    .replaceAll('ँ', 'ं')
    .replace(/(\p{M})\1+/gu, '$1')
    .replace(/\u094d(?=[^\p{L}\p{M}]*$)/u, '');
}

export function plainScript(text: string): string {
  if (KANA.test(text)) return plainKana(text);

  return DEVANAGARI.test(text) ? plainDevanagari(text) : text;
}
