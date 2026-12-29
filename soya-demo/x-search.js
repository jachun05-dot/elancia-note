// 초성·오타 검색 도우미 — 화면 없음. 순수 함수만 둔다. 브라우저(window.EwSearch)와 Node(require) 양쪽에서 쓴다.
//   choseong('강화 주문서')        → 'ㄱㅎ ㅈㅁㅅ'
//   match('ㄱㅎ', '장비 강화')      → true   (초성)
//   match('강화주문서', '강화 주문서') → true   (띄어쓰기 무시)
//   match('rkdghk', '강화')        → true   (영문 자판으로 잘못 친 한글)
//   match('강호', '강화')          → true   (치는 도중의 마지막 글자)
// 검사: node tools/check-x-search.mjs
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EwSearch = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  const JUNG = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅘ', 'ㅙ', 'ㅚ', 'ㅛ', 'ㅜ', 'ㅝ', 'ㅞ', 'ㅟ', 'ㅠ', 'ㅡ', 'ㅢ', 'ㅣ'];
  const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  // 두벌식 자판
  const KEY = { q: 'ㅂ', w: 'ㅈ', e: 'ㄷ', r: 'ㄱ', t: 'ㅅ', y: 'ㅛ', u: 'ㅕ', i: 'ㅑ', o: 'ㅐ', p: 'ㅔ', a: 'ㅁ', s: 'ㄴ', d: 'ㅇ', f: 'ㄹ', g: 'ㅎ', h: 'ㅗ', j: 'ㅓ', k: 'ㅏ', l: 'ㅣ', z: 'ㅋ', x: 'ㅌ', c: 'ㅊ', v: 'ㅍ', b: 'ㅠ', n: 'ㅜ', m: 'ㅡ', Q: 'ㅃ', W: 'ㅉ', E: 'ㄸ', R: 'ㄲ', T: 'ㅆ', O: 'ㅒ', P: 'ㅖ' };
  const VV = { 'ㅗㅏ': 'ㅘ', 'ㅗㅐ': 'ㅙ', 'ㅗㅣ': 'ㅚ', 'ㅜㅓ': 'ㅝ', 'ㅜㅔ': 'ㅞ', 'ㅜㅣ': 'ㅟ', 'ㅡㅣ': 'ㅢ' };
  const TT = { 'ㄱㅅ': 'ㄳ', 'ㄴㅈ': 'ㄵ', 'ㄴㅎ': 'ㄶ', 'ㄹㄱ': 'ㄺ', 'ㄹㅁ': 'ㄻ', 'ㄹㅂ': 'ㄼ', 'ㄹㅅ': 'ㄽ', 'ㄹㅌ': 'ㄾ', 'ㄹㅍ': 'ㄿ', 'ㄹㅎ': 'ㅀ', 'ㅂㅅ': 'ㅄ' };
  const flip = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [v, k]));
  const VV_R = flip(VV);               // 'ㅘ' → 'ㅗㅏ'
  const TT_R = flip(TT);               // 'ㄳ' → 'ㄱㅅ'
  const KEY_R = flip(KEY);             // 'ㅂ' → 'q'
  const CHO_I = new Map(CHO.map((c, i) => [c, i]));
  const JUNG_I = new Map(JUNG.map((c, i) => [c, i]));
  const JONG_I = new Map(JONG.map((c, i) => [c, i]));
  const SBASE = 0xAC00;
  const SEND = 0xD7A3;
  const isSyl = (code) => code >= SBASE && code <= SEND;
  const syl = (l, v, t) => String.fromCharCode(SBASE + (l * 21 + v) * 28 + t);
  const parts = (code) => { const x = code - SBASE; return [Math.floor(x / 588), Math.floor((x % 588) / 28), x % 28]; };

  // 한글 낱자의 첫소리만 남긴다. 한글이 아닌 글자(띄어쓰기·숫자·영문)는 그대로 둔다.
  function choseong(str) {
    let out = '';
    for (const ch of String(str == null ? '' : str)) {
      const code = ch.charCodeAt(0);
      out += ch.length === 1 && isSyl(code) ? CHO[parts(code)[0]] : ch;
    }
    return out;
  }

  // 낱자모(ㄱ, ㅏ …)가 섞인 글자열을 두벌식 입력 순서대로 조립한다.
  function compose(jamo) {
    let out = '';
    let cur = null;                                        // { l, v, t } — 글자(자모) 그대로
    const flush = () => {
      if (!cur) return;
      if (cur.l && cur.v) out += syl(CHO_I.get(cur.l), JUNG_I.get(cur.v), JONG_I.get(cur.t || ''));
      else out += cur.l || cur.v || '';
      cur = null;
    };
    for (const ch of jamo) {
      if (CHO_I.has(ch) || TT_R[ch]) {                     // 닿소리
        if (cur && cur.l && cur.v && !cur.t && JONG_I.has(ch)) cur.t = ch;
        else if (cur && cur.t && TT[cur.t + ch]) cur.t = TT[cur.t + ch];
        else { flush(); cur = { l: ch, v: '', t: '' }; if (!CHO_I.has(ch)) flush(); }
      } else if (JUNG_I.has(ch)) {                         // 홀소리
        if (cur && cur.l && !cur.v) cur.v = ch;
        else if (cur && cur.v && !cur.t && VV[cur.v + ch]) cur.v = VV[cur.v + ch];
        else if (cur && cur.t) {                           // 받침이 다음 글자의 첫소리로 넘어간다
          const pair = TT_R[cur.t];
          const move = pair ? pair[1] : cur.t;
          cur.t = pair ? pair[0] : '';
          if (CHO_I.has(move)) { flush(); cur = { l: move, v: ch, t: '' }; }
          else { cur.t = pair ? TT[pair] : move; flush(); cur = { l: '', v: ch, t: '' }; }
        } else { flush(); cur = { l: '', v: ch, t: '' }; }
      } else { flush(); out += ch; }
    }
    flush();
    return out;
  }

  // 영문 자판 상태로 친 글자를 한글로. 'rkdghk' → '강화', 'Tkd' → '쌍'. 영문이 아닌 글자는 그대로.
  function engToKor(str) {
    let jamo = '';
    for (const ch of String(str == null ? '' : str)) jamo += KEY[ch] || KEY[ch.toLowerCase()] || ch;
    return compose(jamo);
  }
  // 반대로, 한글 자판 상태로 친 영문. 'ㅣㄷㅍ디' → 'level'.
  function korToEng(str) {
    let out = '';
    const key = (j) => { const s = VV_R[j] || TT_R[j] || j; let k = ''; for (const c of s) k += KEY_R[c] || c; return k; };
    for (const ch of String(str == null ? '' : str)) {
      const code = ch.charCodeAt(0);
      if (ch.length === 1 && isSyl(code)) { const [l, v, t] = parts(code); out += key(CHO[l]) + key(JUNG[v]) + (t ? key(JONG[t]) : ''); }
      else out += (CHO_I.has(ch) || JUNG_I.has(ch) || TT_R[ch]) ? key(ch) : ch;
    }
    return out;
  }

  // 비교용 모양: 띄어쓰기를 없애고 영문은 소문자로.
  function norm(text) {
    return String(text == null ? '' : text).normalize('NFC').replace(/\s+/g, '').toLowerCase();
  }

  // ── 찾는 말 → 글자별 조건 ───────────────────────────────────
  // 조건 하나는 [시작 코드, 끝 코드] 범위의 묶음이다. 본문의 글자 코드가 그중 하나에 들면 맞는다.
  const one = (code) => [[code, code]];
  function choRanges(l) {                                  // 첫소리 ㄱ → 'ㄱ' 자신과 가~깋
    const c = CHO[l].charCodeAt(0);
    return [[c, c], [SBASE + l * 588, SBASE + l * 588 + 587]];
  }
  function tailRanges(l, v, t) {                           // 치는 도중일 수 있는 마지막 글자
    const r = [];
    if (!t) {                                              // '호' → 호·홍·화·황·회 …
      const vs = [v];
      for (const [pair, full] of Object.entries(VV)) if (pair[0] === JUNG[v]) vs.push(JUNG_I.get(full));
      for (const x of vs) { const b = SBASE + (l * 21 + x) * 28; r.push([b, b + 27]); }
    } else {                                               // '갈' → 갈·갉·갊 …
      const ts = [t];
      for (const [pair, full] of Object.entries(TT)) if (pair[0] === JONG[t]) ts.push(JONG_I.get(full));
      for (const x of ts) { const c = SBASE + (l * 21 + v) * 28 + x; r.push([c, c]); }
    }
    return r;
  }
  // q 는 norm() 을 거친 글자열. 마지막 글자만 느슨하게 본다.
  function tokens(q) {
    const list = [];
    let exact = true;
    const chars = [];
    for (const ch of q) { if (TT_R[ch]) chars.push(...TT_R[ch]); else chars.push(ch); }      // ㄳ → ㄱㅅ
    chars.forEach((ch, i) => {
      const code = ch.charCodeAt(0);
      if (ch.length === 1 && CHO_I.has(ch)) { list.push(choRanges(CHO_I.get(ch))); exact = false; }
      else if (ch.length === 1 && isSyl(code) && i === chars.length - 1) { list.push(tailRanges(...parts(code))); exact = false; }
      else if (ch.length === 1) list.push(one(code));
      else { list.push(one(ch.charCodeAt(0))); list.push(one(ch.charCodeAt(1))); }            // 보조 평면 글자(이모지 등)
    });
    return { list, exact, text: chars.join('') };
  }
  // 찾는 말 하나에서 시도해 볼 모양들.
  function variants(raw) {
    const out = [];
    const seen = new Set();
    const add = (q) => { if (q && !seen.has(q)) { seen.add(q); out.push(tokens(q)); } };
    const withSplit = (q) => {
      add(q);
      const last = q.charCodeAt(q.length - 1);             // '갛' 은 '가' + 'ㅎ…'(다음 글자를 치는 중)일 수도 있다
      if (q.length && isSyl(last)) {
        const [l, v, t] = parts(last);
        if (t) {
          const pair = TT_R[JONG[t]];
          const keep = pair ? JONG_I.get(pair[0]) : 0;
          const move = pair ? pair[1] : JONG[t];
          if (CHO_I.has(move)) add(q.slice(0, -1) + syl(l, v, keep) + move);
        }
      }
    };
    const q = norm(raw);
    withSplit(q);
    if (/[a-z]/i.test(raw)) {                              // 영문 자판으로 친 한글
      const k = norm(engToKor(String(raw).replace(/\s+/g, '')));
      let ok = k !== q && k.length > 0;
      let onlyCho = true;
      for (const ch of k) {
        const code = ch.charCodeAt(0);
        if (isSyl(code)) onlyCho = false;
        else if (!CHO_I.has(ch)) { if (/[ㅏ-ㅣㄳㄵㄶㄺ-ㅀㅄa-z]/.test(ch)) ok = false; }   // 홀소리만 남거나 영문이 남으면 한글을 친 것이 아니다
      }
      if (ok && onlyCho && k.replace(/[^ㄱ-ㅎ]/g, '').length < 2) ok = false;                  // 닿소리 한 글자는 너무 많이 걸린다
      if (ok) withSplit(k);
    }
    if (/[ㄱ-ㅎㅏ-ㅣ가-힣]/.test(q)) {                      // 한글 자판으로 친 영문
      const e = norm(korToEng(q));
      if (e.length >= 2 && /^[\x21-\x7e]+$/.test(e)) { if (!seen.has(e)) { seen.add(e); out.push({ list: null, exact: true, text: e, eng: true }); } }
    }
    return out;
  }

  // 정규화된 본문 t 에서 조건열이 처음 맞는 자리(없으면 -1).
  function indexOfTokens(t, tk, from) {
    if (tk.exact) return t.indexOf(tk.text, from || 0);
    const list = tk.list;
    const m = list.length;
    const first = list[0];
    outer:
    for (let i = from || 0, end = t.length - m; i <= end; i++) {
      const c0 = t.charCodeAt(i);
      let hit = false;
      for (let k = 0; k < first.length; k++) if (c0 >= first[k][0] && c0 <= first[k][1]) { hit = true; break; }
      if (!hit) continue;
      for (let j = 1; j < m; j++) {
        const c = t.charCodeAt(i + j);
        const rs = list[j];
        let ok = false;
        for (let k = 0; k < rs.length; k++) if (c >= rs[k][0] && c <= rs[k][1]) { ok = true; break; }
        if (!ok) continue outer;
      }
      return i;
    }
    return -1;
  }

  // 같은 찾는 말로 여러 글을 훑을 때 쓴다. fn(text) → true/false, fn.norm(정규화해 둔 글) → true/false.
  function matcher(query) {
    const raw = String(query == null ? '' : query).trim();
    const phrase = variants(raw);
    const words = raw.split(/\s+/).filter(Boolean);
    const each = words.length > 1 ? words.map(variants) : null;
    const any = (vs, t) => { for (const v of vs) if (v.text.length && indexOfTokens(t, v, 0) >= 0) return true; return false; };
    const testNorm = (t) => {
      if (!raw) return true;                               // 빈 찾는 말은 모두 통과(거르지 않음)
      if (any(phrase, t)) return true;
      if (each) { for (const vs of each) if (!any(vs, t)) return false; return true; }       // 낱말이 순서 없이 모두 들어 있어도 맞는 것으로
      return false;
    };
    const fn = (text) => testNorm(norm(text));
    fn.norm = testNorm;
    fn.variants = phrase.map((v) => v.text);
    return fn;
  }

  let lastQ = null;
  let lastFn = null;
  // 찾는 말 query 가 글 text 에 들어 있는가. 초성·띄어쓰기·자판 오타를 너그럽게 본다.
  function match(query, text) {
    if (query !== lastQ) { lastFn = matcher(query); lastQ = query; }
    return lastFn(text);
  }

  // 원문에서 맞은 자리 { index, length }(원문 기준) 또는 null. 발췌·강조 표시에 쓴다. 낱말이 여럿이면 첫 낱말의 자리.
  function find(query, text) {
    const raw = String(query == null ? '' : query).trim();
    const src = String(text == null ? '' : text).normalize('NFC');
    if (!raw) return null;
    const map = [];                                        // 정규화된 글의 i 번째 글자가 원문의 몇 번째인지
    let t = '';
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (/\s/.test(ch)) continue;
      const low = ch.toLowerCase();
      for (let k = 0; k < low.length; k++) { t += low[k]; map.push(i); }
    }
    const tries = [variants(raw), ...raw.split(/\s+/).filter(Boolean).map(variants)];
    for (const vs of tries) {
      for (const v of vs) {
        if (!v.text.length) continue;
        const at = indexOfTokens(t, v, 0);
        if (at < 0) continue;
        const n = v.exact ? v.text.length : v.list.length;
        return { index: map[at], length: map[at + n - 1] - map[at] + 1 };
      }
    }
    return null;
  }

  return { choseong, match, matcher, find, norm, engToKor, korToEng };
});
