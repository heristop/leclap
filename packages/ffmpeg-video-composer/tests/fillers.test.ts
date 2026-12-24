import { describe, expect, it } from 'vitest';
import { FILLER_LANGUAGES, fillerLanguage } from '@/core/footage/filler-languages';
import { FILLER_TABLE, type LanguageFillers } from '@/core/footage/filler-lexicon';
import {
  FILLER_LEXICON,
  fillerPrompt,
  findFillers,
  isFiller,
  normalizeFiller,
  withoutFillers,
} from '@/core/footage/fillers';

function word(text: string, start: number, confidence?: number) {
  return { text, start, end: start + 0.3, ...(confidence === undefined ? {} : { confidence }) };
}

describe('normalizeFiller', () => {
  it('lowercases, straightens apostrophes and strips surrounding punctuation', () => {
    expect(normalizeFiller('Euh,')).toBe('euh');
    expect(normalizeFiller('(Hum…)')).toBe('hum');
    expect(normalizeFiller('¿Eh?')).toBe('eh');
    expect(normalizeFiller('l’Euh')).toBe("l'euh");
  });

  it('collapses stretched letters', () => {
    expect(normalizeFiller('Euuuh…')).toBe('euh');
    expect(normalizeFiller('Ähhhm')).toBe('ähm');
    expect(normalizeFiller('mmmh')).toBe('mh');
  });
});

describe('FILLER_LEXICON', () => {
  it('has its own list of languages, wider than the caption one', () => {
    expect(Object.keys(FILLER_LEXICON)).toEqual([...FILLER_LANGUAGES]);
    expect(FILLER_LANGUAGES).toEqual(expect.arrayContaining(['en', 'fr', 'es', 'de', 'it', 'pt', 'nl', 'pl', 'ru']));
  });

  it('reads the Norwegian code Whisper reports', () => {
    expect(fillerLanguage('no')).toBe('nb');
    expect(fillerLanguage('constructor')).toBeNull();
  });

  it('reads the regional tags of Japanese, Mandarin and Hindi, and leaves Cantonese out', () => {
    expect(['ja-JP', 'zh-CN', 'zh-TW', 'zh_Hant_TW', 'hi-IN'].map(fillerLanguage)).toEqual([
      'ja',
      'zh',
      'zh',
      'zh',
      'hi',
    ]);
    expect(fillerLanguage('yue')).toBeNull();
  });

  // Words of the language that sound like a hesitation of another one, or look like one once collapsed.
  it.each([
    ['de', ['er', 'eh', 'ah']],
    ['ca', ['em', 'eh']],
    ['es', ['eh']],
    ['pt', ['um', 'em', 'é', 'ah', 'hã', 'ahn']],
    ['nl', ['er', 'en', 'u']],
    ['pl', ['i', 'y', 'e', 'no']],
    ['sv', ['er', 'ö', 'en', 'äh']],
    ['da', ['er', 'ø', 'en']],
    ['nb', ['er', 'en', 'øy']],
    ['ro', ['a', 'e', 'o', 'îi']],
    ['cs', ['a', 'e', 'je']],
    ['tr', ['o', 'e', 'i']],
    ['ru', ['э', 'а', 'и', 'ах', 'эм']],
    ['uk', ['е', 'а', 'є', 'ах', 'ем']],
    ['it', ['eh', 'e', 'ah']],
    ['ja', ['あの', 'その', 'うん', 'ううん', 'ええ', 'えー', 'まあ', 'と', 'えとは', 'なんか']],
    ['zh', ['嗯', '嗯嗯', '额', '額', '那个', '這個', '那個', '这个', '好的', '啊']],
    ['hi', ['अं', 'हम', 'हम्', 'उम्र', 'मतलब', 'वो', 'जो', 'हूँ']],
  ])('holds no real %s word', (language, words) => {
    for (const text of words) expect(isFiller(text, language), text).toBe(false);
  });

  it('never lists one sound in two tiers', () => {
    for (const { sure, variants = [], apart, repeat } of Object.values<LanguageFillers>(FILLER_TABLE)) {
      const all = [...sure, ...variants, ...apart, ...repeat].map(normalizeFiller);

      expect(new Set(all).size).toBe(all.length);
    }
  });
});

describe('isFiller', () => {
  it.each([
    ['en', ['um', 'Uh,', 'uhm', 'erm', 'Hmm.', 'mm', 'ummm']],
    ['fr', ['euh', 'Heu', 'euhm', 'hum', 'hmm', 'mmh', 'Euuuh…']],
    ['es', ['em', 'mmm', 'emm']],
    ['de', ['äh', 'Ähm', 'öh', 'hm']],
    ['it', ['ehm', 'mmm']],
    ['pt', ['hum', 'ehm']],
    ['ru', ['э-э', 'эээ', 'Хм']],
    [
      'ja',
      [
        'えーと、',
        'えっと',
        'ええと',
        'えーっと',
        'ええっと',
        'えぇと',
        'えーーと…',
        'えっとー',
        'あのー',
        'あのう',
        'んーと',
      ],
    ],
    ['ja', ['あのお', 'そのお', 'エート', 'エーット', 'ｴｰﾄ', 'あの〜', 'あの～', 'あの~', 'アノー', 'Etto,', 'uh']],
    ['zh', ['呃，', '呃呃', '呃……', 'Uh，', 'um']],
    ['hi', ['उम,', 'उम्म', 'उम्म्', 'उम्\u200D', 'हम्म।', 'अम्म', 'Umm', 'hmm']],
  ])('knows the %s hesitations, stretched or not', (language, words) => {
    for (const text of words) expect(isFiller(text, language), text).toBe(true);
  });

  it('reads the primary subtag of a language tag', () => {
    expect(isFiller('euh', 'fr-FR')).toBe(true);
    expect(isFiller('euh', 'FR_ca')).toBe(true);
  });

  it('keeps each language to its own lexicon', () => {
    expect(isFiller('euh', 'en')).toBe(false);
    expect(isFiller('um', 'fr')).toBe(false);
  });

  it('never flags real words or discourse markers by default', () => {
    for (const text of ['bonjour', 'er', 'like', 'genre', 'bah', 'ben', 'du', 'coup', 'so', 'the', 'hum-drum']) {
      expect(isFiller(text, 'en') || isFiller(text, 'fr') || isFiller(text, 'de'), text).toBe(false);
    }
  });

  it('takes the letter M for an initial, and a held "mmm" for a hesitation', () => {
    for (const language of ['en', 'es', 'it']) {
      expect(isFiller('M', language)).toBe(false);
      expect(isFiller('M.', language)).toBe(false);
      expect(isFiller('Mmm,', language)).toBe(true);
    }

    expect(isFiller('Mm', 'en')).toBe(true);
    expect(isFiller('Hmmm', 'en')).toBe(true);
  });

  it('knows nothing without a supported language', () => {
    expect(isFiller('euh', undefined)).toBe(false);
    expect(isFiller('um', 'ko')).toBe(false);
    expect(isFiller('um', '')).toBe(false);
  });

  it('accepts extra single-word entries', () => {
    expect(isFiller('Genre,', 'fr', ['genre'])).toBe(true);
    expect(isFiller('genre', 'fr')).toBe(false);
  });
});

describe('fillerPrompt', () => {
  it.each(FILLER_LANGUAGES)('is a %s sentence that holds every hesitation of the language', (language) => {
    const prompt = fillerPrompt(language) as string;
    const tokens = prompt.split(/[\s、，。]+/).map(normalizeFiller);

    expect(prompt.length).toBeGreaterThan(15);
    for (const filler of FILLER_LEXICON[language]) expect(tokens, filler).toContain(normalizeFiller(filler));
  });

  it('takes a language tag, and has nothing for another language', () => {
    expect(fillerPrompt('fr-FR')).toBe(fillerPrompt('fr'));
    expect(fillerPrompt('ko')).toBeUndefined();
    expect(fillerPrompt(undefined)).toBeUndefined();
  });
});

describe('withoutFillers', () => {
  it.each([
    ['fr', 'euh,', null],
    ['fr', 'bonjour', 'bonjour'],
    ['hi', 'उम्म,', null],
    ['ja', 'えーと、', null],
    ['ja', '今日は、えーと、新しい話です。', '今日は、新しい話です。'],
    ['ja', '彼は、えーと、と言いました。', '彼は、えーと、と言いました。'],
    ['ja', '予算は、えー、3.5億円です。', '予算は、えー、3.5億円です。'],
    ['zh', '我们公司，呃，成立于三年前。', '我们公司，成立于三年前。'],
    ['zh', '这个功能﹑呃，非常有用。', '这个功能﹑非常有用。'],
    ['zh', '嗯，好的。', '嗯，好的。'],
    ['ko', '음, 네', '음, 네'],
    [undefined, 'um', 'um'],
  ])('leaves of the %s word "%s" what a caption shows', (language, text, expected) => {
    expect(withoutFillers(text, language)).toBe(expected);
  });
});

describe('findFillers', () => {
  const take = [
    word('Alors,', 0, 0.9),
    word('euh,', 0.4, 0.8),
    word('je', 0.8, 0.9),
    word('pense', 1.1, 0.95),
    word('du', 1.5, 0.9),
    word('coup', 1.7, 0.9),
    word('Euuuh…', 2.1, 0.2),
    word('oui.', 2.6, 0.9),
  ];

  it('lists the fillers in source seconds, and those under the confidence floor apart', () => {
    expect(findFillers(take, { language: 'fr' })).toEqual({
      fillers: [{ text: 'euh,', start: 0.4, end: 0.7, confidence: 0.8 }],
      skipped: [{ text: 'Euuuh…', start: 2.1, end: 2.4, confidence: 0.2 }],
    });
  });

  it('takes a custom confidence floor', () => {
    expect(findFillers(take, { language: 'fr', minConfidence: 0.1 }).fillers).toHaveLength(2);
  });

  it('cuts a word without a confidence score', () => {
    expect(findFillers([word('um', 1)], { language: 'en' }).fillers).toEqual([{ text: 'um', start: 1, end: 1.3 }]);
  });

  it('matches multi-word entries as consecutive words, never discourse markers by default', () => {
    expect(findFillers(take, { language: 'fr' }).fillers.map((filler) => filler.text)).not.toContain('du coup');

    const { fillers } = findFillers(take, { language: 'fr', words: ['Du coup'] });

    expect(fillers).toEqual([
      { text: 'euh,', start: 0.4, end: 0.7, confidence: 0.8 },
      { text: 'du coup', start: 1.5, end: 2, confidence: 0.9 },
    ]);
  });

  it('does not match a multi-word entry across other words', () => {
    const words = [word('du', 0, 0.9), word('tout', 0.3, 0.9), word('coup', 0.6, 0.9)];

    expect(findFillers(words, { language: 'fr', words: ['du coup'] }).fillers).toEqual([]);
  });

  it('finds nothing without a language or with one that has no lexicon', () => {
    expect(findFillers(take, {})).toEqual({ fillers: [], skipped: [] });
    expect(findFillers(take, { language: 'ko' })).toEqual({ fillers: [], skipped: [] });
  });
});

describe('findFillers on sounds that are also words', () => {
  function found(sentence: string, language = 'en'): string[] {
    const words = sentence.split(' ').map((text, index) => word(text, index * 0.5, 0.9));

    return findFillers(words, { language }).fillers.map((filler) => filler.text);
  }

  it.each([
    ['my shift from, ah, from my roots.', ['ah,']],
    ['we went to oh to the shop.', ['oh']],
    ['it was, er, quite good.', ['er,']],
    ['it was… ah… quite good.', []],
    ['it was– ah– quite good.', ['ah–']],
  ])('reads "%s"', (sentence, expected) => {
    expect(found(sentence)).toEqual(expected);
  });

  it.each([
    'Ah, I see what you mean.',
    'That is it. Ah, I see.',
    'Really? Oh, really.',
    'He said ah and left.',
    'So he said, oh, never mind.',
    'Are you there? Eh? Are you?',
    'That is good, eh?',
    'Ah',
  ])('keeps the reaction in "%s"', (sentence) => {
    expect(found(sentence)).toEqual([]);
  });

  it('keeps German "er", a pronoun, even between repeated words', () => {
    expect(found('dass, er, dass er kommt.', 'de')).toEqual([]);
  });

  it.each([
    ['es', 'Está bien, ¿eh? Vamos.'],
    ['es', '¿Eh? No te oigo.'],
    ['es', 'Está muy bien, eh, ¿no?', 'eh,'],
    ['pt', 'Hã? Não ouvi.'],
    ['pt', 'Você vem, hã? Vamos.'],
    ['pt', 'Eu acho que, ahn, vou.', 'ahn,'],
    ['ru', 'Буква эм стоит первой.'],
    ['ru', 'Я думаю, эм, что да.', 'эм,'],
    ['uk', 'Літера ем стоїть першою.'],
    ['uk', 'Я думаю, ем, що так.', 'ем,'],
  ])('reads %s "%s" by its context', (language, sentence, ...cut) => {
    expect(found(sentence, language)).toEqual(cut);
  });

  it('keeps a hesitation sound that is asked back', () => {
    expect(found('You did what? Hmm? Tell me.')).toEqual([]);
    expect(found('I think, hmm, yes.')).toEqual(['hmm,']);
  });

  it.each([
    ['हम सब साथ हैं। उम, मुझे लगता है।', ['उम,']],
    ['यह अच्छा है, अं, क्योंकि हाँ।', ['अं,']],
    ['यह अच्छा है, अँ, क्योंकि हाँ।', ['अँ,']],
    ['अं, पहला अक्षर है।', []],
    ['यह है। अं, वह है।', []],
    ['यह है॥ अं, वह है।', []],
    ['क्या हुआ? हम्म? बोलो।', []],
    ['मतलब, वो, जो, अच्छा है।', []],
    ['यह अच्छा है, हम, साथ हैं।', []],
  ])('reads the Hindi "%s", vowel signs and danda included', (sentence, expected) => {
    expect(found(sentence, 'hi')).toEqual(expected);
  });

  function clauses(sentence: string) {
    return sentence.split('|').map((text, index) => word(text, index * 0.5, 0.9));
  }

  it.each([
    ['ja', '今日は、|えーと、|新しい話です。', ['えーと、']],
    ['ja', '次に、|えっと、|いいと思います。', ['えっと、']],
    ['ja', '予算は、|えー、|百万円です。', ['えー、']],
    ['ja', '予算は、|あの、|百万円です。', ['あの、']],
    ['ja', '予算は、|その、|百万円です。', ['その、']],
    ['ja', 'あの、|すみません。', []],
    ['ja', 'わかりました。|えー、|そうです。', []],
    ['ja', '「好きですか？」|えー、|大好きです。', []],
    ['ja', '彼は、|えーと、|と言いました。', []],
    ['ja', '彼は、|えーと、|言いました。', []],
    ['ja', 'うん、|ええ、|そうです。', []],
    ['ja', '便利ですか？|うーん、|どうかな。', []],
    ['ja', 'あの、|えーと？', []],
    ['ja', 'あの人は、|私の先生です。', []],
    ['zh', '我们公司，|呃，|成立于三年前。', ['呃，']],
    ['zh', '价格，|额，|一百块。', ['额，']],
    ['zh', '價格，|額，|一百塊。', ['額，']],
    // Whisper writes the reply "嗯嗯" (yes) as "呃": it stays wherever a reply can stand.
    ['zh', '你同意吗？|呃，|呃，|当然同意。', []],
    ['zh', '你同意吗?|嗯，|呃，|当然同意。', []],
    ['zh', '你同意吗，|呃，|当然同意。', []],
    ['zh', '你同意嗎，|Uh，|當然同意。', []],
    ['zh', '你喜欢吧，|呃，|我很喜欢。', []],
    ['zh', '就是这样。|呃，|没问题。', []],
    ['zh', '呃，|大家好。', []],
    ['zh', '我们公司，|呃，|呃，|成立于三年前。', ['呃，', '呃，']],
    ['zh', '你喜欢吗，|嗯，|我很喜欢。', []],
    ['zh', '我们，|嗯，|我们走吧。', []],
    ['zh', '我要，|这个，|那个，|都要。', []],
    ['zh', '然後，|那個，|我們去吃飯。', []],
    ['zh', '嗯。', []],
    ['zh', '你说什么，|呃？', []],
  ])('reads the %s clauses "%s"', (language, sentence, expected) => {
    expect(findFillers(clauses(sentence), { language }).fillers.map((filler) => filler.text)).toEqual(expected);
  });

  it('cuts an ordinary word listed by the template, when it stands as a clause', () => {
    const { fillers } = findFillers(clauses('然后，|那个，|那个人来了。'), { language: 'zh', words: ['那个'] });

    expect(fillers.map((filler) => filler.text)).toEqual(['那个，']);
  });

  it('marks what only the context tells, with the word it interrupts', () => {
    const { fillers } = findFillers([word('from,', 0), word('ah,', 1), word('from', 2)], { language: 'en' });

    expect(fillers).toEqual([
      {
        text: 'ah,',
        start: 1,
        end: 1.3,
        context: true,
        repeated: [
          { start: 0, end: 0.3 },
          { start: 2, end: 2.3 },
        ],
      },
    ]);
    expect(findFillers([word('so', 0), word('um,', 1)], { language: 'en' }).fillers[0]).not.toHaveProperty('context');
  });
});
