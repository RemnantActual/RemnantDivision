/* Word normalizer used to score agreement between KJV, ASV and WEB.
 * Shared by build.js (Node) and usable in the browser (window.BibleNormalize)
 * so the page can highlight the same "core" words the build computed.
 *
 *   BibleNormalize.words(text)   -> array of normalized content words (in order, may repeat)
 *   BibleNormalize.norm(token)   -> normalized form of one raw token, or "" if it is a stopword
 */
(function (root) {
  // Archaic / variant forms mapped to one modern form before stemming.
  var MAP = {
    thee: 'you', thou: 'you', ye: 'you', you: 'you',
    thy: 'your', thine: 'your', your: 'your', yours: 'your',
    hath: 'has', doth: 'does', saith: 'says', unto: 'to', art: 'are',
    shalt: 'shall', wilt: 'will', hast: 'have', dost: 'do', didst: 'did',
    canst: 'can', couldest: 'could', wouldest: 'would', shouldest: 'should',
    mayest: 'may', mightest: 'might', wast: 'was', wert: 'were',
    spake: 'spoke', brake: 'broke', bare: 'bore', gat: 'got', sware: 'swore',
    // Divine name: KJV "LORD", ASV "Jehovah", WEB "Yahweh" render the same Hebrew word.
    jehovah: 'lord', yahweh: 'lord',
    // Common spelling variants
    shew: 'show', shewed: 'showed', sheweth: 'shows', shewn: 'shown',
    whosoever: 'whoever', whatsoever: 'whatever', whomsoever: 'whoever'
  };

  // Psalm 119 stanza headings as spelled by KJV, ASV and WEB (e.g. "א ALEPH.", "BET.").
  var ACROSTIC = /^\s*(?:[\u05d0-\u05ea]\s+)?(?:ALEPH|BETH?|GIMEL|DALETH|DALED|HEY?|VAU|VAV|WAW|ZAIN|ZAYIN|H?HETH|CHETH?|TETH?|JOD|YODH|YUD|CAPH|KAPH|KAF|LAMEDH?|MEM|NUN|SAMECH|SAMEKH|AIN|AYIN|PEY?|TZADDI|TSADHE|TZADI|KOPH|QOPH|KUF|RESH|SCHIN|SHIN|TAU|TAV)\.\s+/;

  var STOP = {};
  ('a an the and or nor but if then than so as of to in into on onto upon at by for from with without within ' +
   'about against among unto toward towards through throughout over under before after between out up down off ' +
   'is am are was were be been being has have had having do does did done shall will should would may might must can could ' +
   'that this these those it its which who whom whose what when where whither whence why how there here ' +
   'i me my mine myself we us our ours ourselves you your yourself yourselves he him his himself she her hers herself ' +
   'they them their theirs themselves one ones also even not no yea yes o oh lo all any every each some such ' +
   'very too only own same other another again further once more most both either neither ' +
   'let thereof therein thereto wherefore therefore because while until till ' +
    'said say says saying cannot').split(/\s+/).forEach(function (w) { if (w) STOP[w] = 1; });

  // British -our spellings (KJV/ASV) -> American (WEB)
  var OUR = /^(neighb|hon|dishon|lab|col|fav|sav|savi|behavi|rum|vap|harb|arm|od|val|hum|clam|splend|ard|endeav|rig)our(s|ed|ing|able|ably|est|eth)?$/;

  function stem(w) {
    if (OUR.test(w)) w = w.replace('our', 'or');
    if (w.length >= 6 && /eth$/.test(w)) {
      w = w.slice(0, -3);
      if (/([b-df-hj-km-np-tv-z])\1$/.test(w) && !/(ll|ss)$/.test(w)) w = w.slice(0, -1);
    } else if (w.length >= 7 && /est$/.test(w)) {
      w = w.slice(0, -3);
      if (/([b-df-hj-km-np-tv-z])\1$/.test(w) && !/(ll|ss)$/.test(w)) w = w.slice(0, -1);
    } else if (w.length > 4 && /ies$/.test(w)) {
      w = w.slice(0, -3) + 'y';
    } else if (w.length > 3 && /s$/.test(w) && !/(ss|us|is)$/.test(w)) {
      w = w.slice(0, -1);
    }
    if (w.length > 3 && /e$/.test(w)) w = w.slice(0, -1);
    return w;
  }

  function norm(tok) {
    var w = String(tok).toLowerCase()
      .replace(/[\u2018\u2019\u02bc]/g, "'")
      .replace(/[^a-z']/g, '')
      .replace(/^'+|'+$/g, '');           // quotes; fathers' -> fathers
    if (/n't$/.test(w)) return '';        // don't, doesn't, won't: negation (stopword "not")
    w = w.replace(/'(ll|re|ve|m|d|s)$/, '') // we'll -> we, you're -> you, God's -> god
      .replace(/[^a-z]/g, '');
    if (!w) return '';
    if (MAP[w]) w = MAP[w];
    if (STOP[w]) return '';
    w = stem(w);
    if (STOP[w] || !w) return '';
    return w;
  }

  // Tokenize on whitespace, hyphens and dashes ("dwelling-place" -> dwelling, place, matching
  // WEB "dwelling place"). "for ever" is joined to "forever" (WEB spelling).
  function tokens(text) {
    return String(text)
      .replace(ACROSTIC, ' ')
      .replace(/\bfor ever\b/gi, 'forever')
      .split(/[\s\u2013\u2014\-\/]+/);
  }

  function words(text) {
    var out = [], t = tokens(text);
    for (var i = 0; i < t.length; i++) { var n = norm(t[i]); if (n) out.push(n); }
    return out;
  }

  var api = { norm: norm, words: words, tokens: tokens, ACROSTIC: ACROSTIC, MAP: MAP, STOP: STOP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BibleNormalize = api;
})(this);
