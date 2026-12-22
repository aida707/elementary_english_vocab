window.VocabApp = window.VocabApp || {};

(function () {
  // 앞의 네 가지는 단어만 보는 기본 유형, 뒤의 두 가지는 예문 유형(예문이 있는 단어만).
  const BASIC_TYPES = ["meaning_choice", "word_choice", "spelling_choice", "spelling_type"];
  const SENTENCE_TYPES = ["sentence_choice", "sentence_build"];
  const QUESTION_TYPES = [...BASIC_TYPES, ...SENTENCE_TYPES];
  const SENTENCES = window.VocabApp.SENTENCES || new Map();

  // 직접 추가한 단어처럼 예문이 없는 단어는 기본 유형만 낸다.
  const typesFor = (word) => (SENTENCES.has(word.id) ? QUESTION_TYPES : BASIC_TYPES);

  function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // "많은, 다수의" → ["많은", "다수의"]. 뜻을 쉼표로 나눈 조각 하나라도 같으면 뜻이 겹치는 단어로 본다.
  // "~을 닫다"와 "닫다"는 같은 뜻이므로 앞의 "~을/~를"은 떼고 비교한다.
  const meaningPartsCache = new Map();
  function meaningParts(ko) {
    if (!meaningPartsCache.has(ko)) {
      const parts = ko.split(",").map((p) => p.replace(/^\s*~[을를]\s*/, "").replace(/\s+/g, " ").trim());
      meaningPartsCache.set(ko, parts.filter(Boolean));
    }
    return meaningPartsCache.get(ko);
  }

  function sharesMeaning(a, b) {
    if (a.id === b.id) return false;
    const parts = new Set(meaningParts(a.ko));
    return meaningParts(b.ko).some((p) => parts.has(p));
  }

  // 오답 보기에는 정답과 뜻이 겹치는 단어를 넣지 않는다("많은"에 much와 many가 함께 나오지 않게).
  function sampleDistractors(pool, exclude, key, count) {
    const seen = new Set([exclude[key]]);
    const candidates = shuffle(pool).filter((w) => {
      if (seen.has(w[key]) || sharesMeaning(exclude, w)) return false;
      seen.add(w[key]);
      return true;
    });
    return candidates.slice(0, count);
  }

  const ALPHABET = "abcdefghijklmnopqrstuvwxyz";

  function buildMeaningChoice(word, pool) {
    const distractors = sampleDistractors(pool, word, "ko", 3);
    const options = shuffle([word, ...distractors].map((w) => w.ko));
    return { type: "meaning_choice", word, prompt: word.en, options, answer: word.ko };
  }

  function buildWordChoice(word, pool) {
    const distractors = sampleDistractors(pool, word, "en", 3);
    const options = shuffle([word, ...distractors].map((w) => w.en));
    return { type: "word_choice", word, prompt: word.ko, hint: word.hint, options, answer: word.en };
  }

  function buildSpellingChoice(word) {
    const en = word.en;
    const letterIdxs = [...en].map((c, i) => (/[a-z]/i.test(c) ? i : -1)).filter((i) => i >= 0);
    const blankIdx = letterIdxs[Math.floor(Math.random() * letterIdxs.length)];
    const correctLetter = en[blankIdx].toLowerCase();
    const masked = en.slice(0, blankIdx) + "_" + en.slice(blankIdx + 1);
    const others = shuffle(ALPHABET.split("").filter((c) => c !== correctLetter)).slice(0, 3);
    const options = shuffle([correctLetter, ...others]);
    return { type: "spelling_choice", word, prompt: word.ko, hint: word.hint, masked, options, answer: correctLetter };
  }

  function buildSpellingType(word) {
    return { type: "spelling_type", word, prompt: word.ko, hint: word.hint, answer: word.en.toLowerCase() };
  }

  const normalizeTyped = (text) => String(text || "").trim().toLowerCase().replace(/\s+/g, " ");
  // e-book처럼 하이픈·띄어쓰기를 넣어도 빼도 맞는 단어(words.js의 FLEXIBLE_JOIN)는 둘 다 지우고 비교하고,
  // alright = all right처럼 따로 적어 둔 다른 철자(altSpellings)도 정답으로 받는다.
  const withoutJoins = (text) => text.replace(/[-\s]/g, "");

  function isCorrectSpelling(question, typed) {
    const spellings = [question.answer, ...(question.word.altSpellings || [])];
    const same = question.word.flexibleJoin ? (a, b) => withoutJoins(a) === withoutJoins(b) : (a, b) => a === b;
    return spellings.some((s) => same(typed, s));
  }

  // 예문에서 단어가 들어 있는 자리를 찾는다(대소문자 무시, "ice cream"처럼 띄어 쓴 단어도).
  function findInSentence(sentence, wordEn) {
    const pattern = wordEn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
    const m = new RegExp(`(^|\\s)(${pattern})(?=$|\\s|[.,!?])`, "i").exec(sentence);
    if (!m) return null;
    const start = m.index + m[1].length;
    return { start, end: start + m[2].length };
  }

  // 1) 예문 빈칸 고르기: 한글 뜻과 단어 자리가 빈칸인 영어 예문을 보고 알맞은 단어를 고른다.
  // 오답 보기는 다른 객관식과 같이 정답과 뜻이 겹치는 단어를 빼고 고른다.
  function buildSentenceChoice(word, pool) {
    const { en, ko } = SENTENCES.get(word.id).choice;
    const pos = findInSentence(en, word.en);
    const distractors = sampleDistractors(pool, word, "en", 3);
    return {
      type: "sentence_choice",
      word,
      prompt: ko,
      before: en.slice(0, pos.start),
      blankText: en.slice(pos.start, pos.end),
      after: en.slice(pos.end),
      sentence: en,
      options: shuffle([word, ...distractors].map((w) => w.en)),
      answer: word.en,
    };
  }

  // 예문을 카드 단위로 나눈다. 단어 뒤 쉼표·물음표 등은 카드에서 떼어 빈칸 뒤에 고정으로 보여 주고,
  // 문장 끝 마침표만 떼어서 "Mr." 같은 단어의 점은 남긴다. "ice cream"처럼 띄어 쓴 단어는 카드 한 장.
  function splitIntoSlots(sentence, wordEn) {
    const pos = findInSentence(sentence, wordEn);
    const pieces = [];
    const pushWords = (text) => text.split(/\s+/).filter(Boolean).forEach((t) => pieces.push(t));
    pushWords(sentence.slice(0, pos.start));
    const rest = sentence.slice(pos.end);
    const glued = rest.match(/^[.,!?]*/)[0];
    pieces.push(sentence.slice(pos.start, pos.end) + glued);
    pushWords(rest.slice(glued.length));
    return pieces.map((piece, i) => {
      const isLast = i === pieces.length - 1;
      const m = piece.match(isLast ? /^(.*?)([.,!?]*)$/ : /^(.*?)([,!?]*)$/);
      return { text: m[1], punct: m[2] };
    });
  }

  // 카드 오답으로 쓰면 다른 문장이 되기 쉬운 짧은 기능어는 빼고, 3글자 이상인 단어에서 고른다.
  const CARD_STOPWORDS = new Set(["a", "an", "the", "is", "am", "are", "was", "be", "to", "of", "in", "on", "at",
    "and", "but", "or", "it", "this", "that", "my", "your", "he", "she", "we", "they", "you", "i", "me", "do", "not",
    "too", "so", "very", "can", "will", "for", "with", "his", "her", "its", "our", "their", "all", "some", "any", "no",
    "him", "them", "us", "mine", "yours", "hers", "ours", "theirs", "myself", "yourself", "yourselves", "himself",
    "herself", "itself", "ourselves", "themselves"]);

  // 철자가 비슷한 단어(앞 두 글자가 같은 단어) 하나와 무작위 단어 둘을 섞는다.
  // 정답 단어나 예문 속 다른 단어와 뜻이 겹치는 단어, 예문에 이미 있는 단어는 넣지 않는다.
  function pickCardDistractors(word, slots, pool, count) {
    const inSentence = new Set(slots.map((s) => s.text.toLowerCase()));
    const sentenceWords = slots.map((s) => pool.find((w) => w.id === s.text.toLowerCase())).filter(Boolean);
    const ok = (w) =>
      w.en.length >= 3 &&
      !/\s/.test(w.en) &&
      !CARD_STOPWORDS.has(w.id) &&
      !inSentence.has(w.id) &&
      !sharesMeaning(word, w) &&
      !sentenceWords.some((s) => sharesMeaning(s, w));
    const candidates = shuffle(pool).filter(ok);
    const prefix = word.id.slice(0, 2);
    const similar = candidates.find((w) => w.id !== word.id && w.id.startsWith(prefix));
    const picked = similar ? [similar] : [];
    for (const w of candidates) {
      if (picked.length >= count) break;
      if (!picked.includes(w)) picked.push(w);
    }
    return picked;
  }

  // always·often·sometimes 같은 빈도 부사는 자리를 헷갈리기 쉬워서, 문장에 있으면 자리 힌트를 보여 준다.
  const FREQUENCY_ADVERBS = ["always", "usually", "often", "sometimes", "never"];
  const FREQUENCY_TIP =
    "always·usually·often·sometimes·never 같은 말은 보통 동사 앞에 와요. am·is·are나 can·will이 있으면 그 뒤에 와요.";

  // 2) 단어 카드로 문장 만들기: 한글 뜻을 보고, 영어 문장의 모든 빈칸을 카드로 순서대로 채운다.
  // "It snows here sometimes."처럼 예문 데이터에 적어 둔 다른 순서도 정답으로 인정한다.
  function buildSentenceBuild(word, pool) {
    const { en, ko, alts = [] } = SENTENCES.get(word.id).build;
    const slots = splitIntoSlots(en, word.en);
    const distractors = pickCardDistractors(word, slots, pool, 3);
    const answer = slots.map((s) => s.text);
    const hasFrequencyAdverb = answer.some((t) => FREQUENCY_ADVERBS.includes(t.toLowerCase()));
    return {
      type: "sentence_build",
      word,
      prompt: ko,
      tip: hasFrequencyAdverb ? FREQUENCY_TIP : "",
      slots,
      sentence: en,
      cards: shuffle([...answer, ...distractors.map((w) => w.en)]),
      answer,
      acceptedAnswers: [answer, ...alts.map((alt) => splitIntoSlots(alt, word.en).map((s) => s.text))],
    };
  }

  function buildQuestion(word, pool, forceType) {
    const types = typesFor(word);
    const type = forceType && types.includes(forceType) ? forceType : types[Math.floor(Math.random() * types.length)];
    if (type === "meaning_choice") return buildMeaningChoice(word, pool);
    if (type === "word_choice") return buildWordChoice(word, pool);
    if (type === "spelling_choice") return buildSpellingChoice(word);
    if (type === "sentence_choice") return buildSentenceChoice(word, pool);
    if (type === "sentence_build") return buildSentenceBuild(word, pool);
    return buildSpellingType(word);
  }

  function checkAnswer(question, userAnswer) {
    if (question.type === "spelling_type") {
      return isCorrectSpelling(question, normalizeTyped(userAnswer));
    }
    if (question.type === "sentence_build") {
      if (!Array.isArray(userAnswer)) return false;
      const given = userAnswer.join(" ");
      return question.acceptedAnswers.some((order) => order.join(" ") === given);
    }
    return userAnswer === question.answer;
  }

  // 쓰기 문제에서 정답은 아니지만 뜻이 같은 다른 단어(much 자리에 many 등)를 썼으면 그 단어를 돌려준다.
  // 학습 단어 목록뿐 아니라, 문제로는 나오지 않는 인정 단어 목록(huge 등)에서도 찾는다.
  // 이런 답은 틀림으로 치지 않고 다시 쓰게 한다.
  function findSameMeaningWord(question, userAnswer, pool) {
    if (question.type !== "spelling_type") return null;
    const typed = normalizeTyped(userAnswer);
    if (!typed || isCorrectSpelling(question, typed)) return null;
    const candidates = [...pool, ...(window.VocabApp.ACCEPTED_WORDS || [])].filter((w) => w.id === typed);
    return candidates.find((w) => sharesMeaning(question.word, w)) || null;
  }

  // 한국어로 설정된 휴대폰은 lang만 "en-US"로 주면 무시하고 기본 한국어 목소리로 읽는 경우가 많아서
  // (tie → "티에"), 기기에 있는 영어 목소리를 직접 골라 쓴다. 목소리 목록은 늦게 채워질 수 있다.
  let englishVoice = null;

  function pickEnglishVoice() {
    const voices = window.speechSynthesis.getVoices();
    const english = voices.filter((v) => /^en([-_]|$)/i.test(v.lang));
    const us = english.filter((v) => /^en[-_]US/i.test(v.lang));
    englishVoice =
      us.find((v) => v.localService) ||
      us[0] ||
      english.find((v) => /^en[-_]GB/i.test(v.lang)) ||
      english[0] ||
      null;
  }

  if ("speechSynthesis" in window) {
    pickEnglishVoice();
    window.speechSynthesis.addEventListener("voiceschanged", pickEnglishVoice);
  }

  function speak(text) {
    if (!("speechSynthesis" in window)) return;
    if (!englishVoice) pickEnglishVoice();
    const utter = new SpeechSynthesisUtterance(text);
    if (englishVoice) utter.voice = englishVoice;
    utter.lang = englishVoice ? englishVoice.lang : "en-US";
    utter.rate = 0.85;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
  }

  window.VocabApp.quiz = {
    shuffle,
    buildQuestion,
    checkAnswer,
    findSameMeaningWord,
    speak,
    typesFor,
    QUESTION_TYPES,
    BASIC_TYPES,
  };
})();
