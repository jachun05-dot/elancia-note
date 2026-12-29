// 일랜시아 모험 수첩 — 한 페이지 안에서 해시 주소로 화면을 바꾼다.
// 글에서 온 글자는 모두 esc() 또는 EwMd 를 거쳐서만 화면에 넣는다.
(function () {
  'use strict';
  const { render: md, inline: mdInline, esc } = window.EwMd;
  const app = document.getElementById('app');

  const CATS = [
    { id: 'basics', name: '시작 가이드', desc: '처음 할 일, 자주 묻는 것, 용어', icon: '<circle cx="16" cy="16" r="11"/><path d="M20.5 11.5l-2.6 6.4-6.4 2.6 2.6-6.4z"/>' },
    { id: 'ability-skill', name: '어빌리티·스킬', desc: '레벨 없이 어빌리티로 크는 법', icon: '<path d="M16 27V14"/><path d="M16 18c-5 0-8-3-8-8 5 0 8 3 8 8z"/><path d="M16 14c0-4 2.500-7 7-7 0 4-2.500 7-7 7z"/><path d="M10 27h12"/>' },
    { id: 'class', name: '직업·세팅', desc: '직업 설명과 추천 세팅', icon: '<path d="M16 4l10 3.500v7.500c0 6-4 10.500-10 13-6-2.500-10-7-10-13V7.500z"/><path d="M16 10v12M11.500 15h9"/>' },
    { id: 'coupon-daily', name: '쿠폰·오늘 할 일', desc: '쿠폰, 일일·주간 숙제, 이벤트', icon: '<path d="M4 11a2 2 0 0 1 2-2h20a2 2 0 0 1 2 2v2.500a2.500 2.500 0 0 0 0 5V21a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2.500a2.500 2.500 0 0 0 0-5z"/><path d="M19 9v14" stroke-dasharray="2 3"/><path d="M9 16h5"/>' },
    { id: 'quest', name: '퀘스트', desc: '퀘스트 공략', icon: '<path d="M9 6h14a3 3 0 0 1 3 3v2h-5"/><path d="M21 9v14a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-2h12v2a3 3 0 0 0 1 2.200"/><path d="M9 6a3 3 0 0 0-3 3v12"/><path d="M11 12h6M11 16h6"/>' },
    { id: 'world', name: '아이템·사냥터·던전', desc: '아이템, 사냥터, 던전, 생활', icon: '<path d="M4 8l8-3 8 3 8-3v19l-8 3-8-3-8 3z"/><path d="M12 5v19M20 8v19"/>' },
    { id: 'magazine', name: '매거진', desc: '읽는 재미로 정리한 연재 글', icon: '<path d="M7 5h18v22H7z"/><path d="M11 10h10M11 15h10M11 20h6"/>' },
    { id: 'future', name: '미래시', desc: '선행 서버에서 먼저 나온 것 (국내 미확정)', icon: '<circle cx="16" cy="16" r="10"/><path d="M16 9v7l5 3"/>' },
  ];
  const CAT = Object.fromEntries(CATS.map((c) => [c.id, c]));
  const GRADE = {
    official: { label: '공식 확인', hint: '공식 공지·가이드로 확인한 내용' },
    community: { label: '이용자 공략', hint: '이용자 공략·영상·게시글이 근거' },
    unverified: { label: '확인 안 됨', hint: '근거가 하나뿐이거나 서로 엇갈림' },
  };
  const COUPON_ID = 'coupon-daily/coupons';
  const DAILY_ID = 'coupon-daily/daily-checklist';

  let articles = [];
  let byId = new Map();
  let isSample = false;

  // ── 작은 도구들 ─────────────────────────────────────────────
  const catName = (id) => (CAT[id] ? CAT[id].name : id);
  const catClass = (id) => (CAT[id] ? `cat-${id}` : 'cat-etc');
  const icon = (id) => `<svg class="ico" viewBox="0 0 32 32" aria-hidden="true">${CAT[id] ? CAT[id].icon : '<circle cx="16" cy="16" r="10"/>'}</svg>`;
  const badge = (g) => `<span class="stamp stamp-${GRADE[g] ? g : 'unverified'}" title="${esc((GRADE[g] || GRADE.unverified).hint)}">${(GRADE[g] || GRADE.unverified).label}</span>`;
  const artHref = (a) => `#/a/${a.id.split('/').map(encodeURIComponent).join('/')}`;
  const kstNow = () => new Date(Date.now() + 9 * 3600e3);
  const kstDate = () => kstNow().toISOString().slice(0, 10);
  function kstWeek() {                      // 월요일 날짜를 주의 이름으로 쓴다
    const k = kstNow();
    const mon = new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() - ((k.getUTCDay() + 6) % 7)));
    return mon.toISOString().slice(0, 10);
  }
  // 게임의 하루는 05시(한국 시간)에 바뀐다. 체크 목록은 이 기준으로 비운다.
  const gameNow = () => new Date(kstNow().getTime() - 5 * 3600 * 1000);
  const gameDate = () => gameNow().toISOString().slice(0, 10);
  function gameWeek() {
    const k = gameNow();
    const mon = new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() - ((k.getUTCDay() + 6) % 7)));
    return mon.toISOString().slice(0, 10);
  }
  function hash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  const unesc = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[n]));
  const store = {
    get(key, fallback) { try { const v = JSON.parse(localStorage.getItem(key)); return v && typeof v === 'object' ? v : fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 저장이 막힌 브라우저에서는 그냥 넘어간다 */ } },
  };

  function articleRow(a, extra) {
    return `<li><a class="row ${catClass(a.category)}" href="${artHref(a)}">
      <span class="row-title">${esc(a.title)}</span>
      ${a.summary ? `<span class="row-sum">${esc(a.summary)}</span>` : ''}
      ${extra || ''}
      <span class="row-meta"><span class="chip">${esc(catName(a.category))}</span>${badge(a.verified)}${a.checked ? `<span class="date">${esc(a.checked)} 확인</span>` : ''}</span>
    </a></li>`;
  }
  const emptyNote = (text) => `<p class="empty">${text}</p>`;
  const crumb = (items) => `<nav class="crumb" aria-label="위치">${items.map(([label, href]) => (href ? `<a href="${href}">${esc(label)}</a>` : `<span>${esc(label)}</span>`)).join('<i aria-hidden="true">›</i>')}</nav>`;

  // ── 검색 ───────────────────────────────────────────────────
  function buildIndex() {
    for (const a of articles) {
      a._plain = a.body.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#*`>|]/g, ' ').replace(/\s+/g, ' ');
      a._t = a.title.toLowerCase();
      a._s = a.summary.toLowerCase();
      a._g = a.tags.join(' ').toLowerCase();
      a._b = a._plain.toLowerCase();
    }
  }
  function search(q) {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    const hits = [];
    for (const a of articles) {
      let score = 0;
      let ok = true;
      for (const t of terms) {
        let s = 0;
        if (a._t.includes(t)) s += 10;
        if (a._g.includes(t)) s += 6;
        if (a._s.includes(t)) s += 4;
        if (a._b.includes(t)) s += 1;
        if (!s) { ok = false; break; }
        score += s;
      }
      if (ok) hits.push({ a, score });
    }
    hits.sort((x, y) => y.score - x.score || x.a.title.localeCompare(y.a.title, 'ko'));
    return hits.map((h) => ({ a: h.a, terms }));
  }
  function mark(text, terms) {
    const re = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
    return text.split(re).map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join('');
  }
  function snippet(a, terms) {
    let at = -1;
    for (const t of terms) { at = a._b.indexOf(t); if (at >= 0) break; }
    if (at < 0) return '';
    const from = Math.max(0, at - 30);
    const piece = a._plain.slice(from, at + 60);
    return `<span class="row-snip">${from > 0 ? '…' : ''}${mark(piece, terms)}…</span>`;
  }
  function resultsHtml(q) {
    const found = search(q);
    if (!found.length) return `<h2 class="sec">찾은 글</h2>${emptyNote(`“${esc(q)}” 에 맞는 글이 아직 없습니다. 낱말을 줄여 보세요.`)}`;
    return `<h2 class="sec">찾은 글 <small>${found.length}개</small></h2><ul class="rows">${found.map(({ a, terms }) => articleRow(a, snippet(a, terms))).join('')}</ul>`;
  }

  // ── 첫 화면 · 검색 화면(검색창을 같이 쓴다) ─────────────────
  function homeBelow() {
    const count = (id) => articles.filter((a) => a.category === id).length;
    const classes = articles.filter((a) => a.category === 'class').sort((x, y) => x.title.localeCompare(y.title, 'ko'));
    const recent = articles.filter((a) => a.checked).sort((x, y) => y.checked.localeCompare(x.checked) || x.title.localeCompare(y.title, 'ko')).slice(0, 6);
    return `
      <h2 class="sec">갈피</h2>
      <ul class="cards">${CATS.map((c) => `<li><a class="card ${catClass(c.id)}" href="#/c/${c.id}">
        <span class="card-ico">${icon(c.id)}</span>
        <span class="card-name">${c.name}</span>
        <span class="card-desc">${c.desc}</span>
        <span class="card-count">${count(c.id)}쪽</span></a></li>`).join('')}</ul>
      <ul class="tools">
        <li><a class="tool" href="#/coupons"><b>쿠폰함</b><span>코드 복사, 쓴 것 표시</span></a></li>
        <li><a class="tool" href="#/daily"><b>오늘 할 일</b><span>날마다 새로 채우는 체크 목록</span></a></li>
        <li class="tool-wide"><a class="tool tool-calc" href="#/calc"><b>계산기</b><span>강화 · 소환 · 스킬북 제작, 공식 확률표로 셈하기</span></a></li>
      </ul>
      <h2 class="sec">직업별 바로가기</h2>
      ${classes.length ? `<ul class="jobs">${classes.map((a) => `<li><a href="${artHref(a)}">${esc(a.title)}</a></li>`).join('')}</ul>` : emptyNote('직업 글이 아직 없습니다.')}
      <h2 class="sec">최근 확인한 글</h2>
      ${recent.length ? `<ul class="rows">${recent.map((a) => articleRow(a)).join('')}</ul>` : emptyNote('아직 글이 없습니다.')}`;
  }

  function viewHome(q, focus) {
    let input = document.getElementById('q');
    if (!input) {
      app.innerHTML = `
        <section class="hero">
          <h1>무엇을 찾으세요?</h1>
          <form class="search" role="search" id="qform">
            <label class="sr" for="q">공략 검색</label>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5"/></svg>
            <input id="q" type="search" inputmode="search" enterkeyhint="search" autocomplete="off" placeholder="예: 쿠폰, 어빌리티, 퀘스트 이름">
          </form>
          <p class="hero-note">제목·요약·태그·본문에서 바로 찾습니다. 글 ${articles.length}쪽.</p>
        </section>
        <div id="below" aria-live="polite"></div>`;
      input = document.getElementById('q');
      input.addEventListener('input', () => {
        const v = input.value.trim();
        history.replaceState(null, '', v ? `#/search?q=${encodeURIComponent(v)}` : '#/');   // 화면을 다시 그리지 않고 주소만 맞춘다
        document.getElementById('below').innerHTML = v ? resultsHtml(v) : homeBelow();
        setNav(v ? 'search' : 'home');
      });
      document.getElementById('qform').addEventListener('submit', (e) => { e.preventDefault(); input.blur(); });
    }
    if (input.value.trim() !== q) input.value = q;
    document.getElementById('below').innerHTML = q ? resultsHtml(q) : homeBelow();
    if (focus) input.focus();
  }

  // ── 분류 화면 ───────────────────────────────────────────────
  function viewCategory(id) {
    const c = CAT[id];
    if (!c) return viewMissing();
    const list = articles.filter((a) => a.category === id).sort((x, y) => x.title.localeCompare(y.title, 'ko'));
    app.innerHTML = `
      ${crumb([['수첩', '#/'], [c.name]])}
      <header class="page-head ${catClass(id)}"><span class="card-ico">${icon(id)}</span><div><h1>${c.name}</h1><p>${c.desc}</p></div></header>
      ${id === 'coupon-daily' ? `<ul class="tools">
        <li><a class="tool" href="#/coupons"><b>쿠폰함</b><span>코드 복사, 쓴 것 표시</span></a></li>
        <li><a class="tool" href="#/daily"><b>오늘 할 일</b><span>날마다 새로 채우는 체크 목록</span></a></li></ul>` : ''}
      ${list.length ? `<ul class="rows">${list.map((a) => articleRow(a)).join('')}</ul>` : emptyNote('이 갈피에는 아직 글이 없습니다.')}`;
    document.title = `${c.name} — 일랜시아 모험 수첩`;
  }

  // ── 글 화면 ─────────────────────────────────────────────────
  function sourcesHtml(a) {
    const ok = (a.sources || []).filter((s) => s && /^https?:\/\//i.test(s.url));
    if (!ok.length) return '<section class="sources"><h2>출처</h2><p>적어 둔 출처가 없습니다.</p></section>';
    return `<section class="sources"><h2>출처</h2><ul>${ok.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title || s.url)}</a></li>`).join('')}</ul></section>`;
  }
  function articleHead(a, toolLink) {
    const g = GRADE[a.verified] || GRADE.unverified;
    return `
      ${crumb([['수첩', '#/'], [catName(a.category), CAT[a.category] ? `#/c/${a.category}` : ''], [a.title]])}
      <header class="art-head ${catClass(a.category)}">
        <h1>${esc(a.title)}</h1>
        ${a.summary ? `<p class="lead">${esc(a.summary)}</p>` : ''}
        <p class="art-meta">${badge(a.verified)}<span>${g.hint}</span>${a.checked ? `<span class="date">${esc(a.checked)} 확인</span>` : ''}</p>
        ${a.tags.length ? `<p class="tags">${a.tags.map((t) => `<a href="#/search?q=${encodeURIComponent(t)}">#${esc(t)}</a>`).join('')}</p>` : ''}
        ${toolLink || ''}
      </header>`;
  }
  function viewArticle(id) {
    const a = byId.get(id);
    if (!a) return viewMissing();
    const tool = id === COUPON_ID ? '<p><a class="btn" href="#/coupons">쿠폰함으로 보기</a></p>'
      : id === DAILY_ID ? '<p><a class="btn" href="#/daily">체크 목록으로 보기</a></p>' : '';
    app.innerHTML = `<article>${articleHead(a, tool)}<div class="prose">${md(a.body)}</div>${sourcesHtml(a)}</article>`;
    document.title = `${a.title} — 일랜시아 모험 수첩`;
  }

  // ── 쿠폰함 ──────────────────────────────────────────────────
  const USED_KEY = 'ew.coupons.used';
  function couponTable(head, rows) {
    if (!head) return undefined;
    const col = (word) => head.findIndex((h) => h.includes(word));
    const ci = col('코드');
    if (ci < 0) return undefined;                          // 쿠폰 표가 아니면 보통 표로
    const ri = col('보상'); const ei = col('만료'); const si = col('출처');
    const used = store.get(USED_KEY, {});
    const today = kstDate();
    const cards = rows.filter((r) => r[ci] && r[ci].replace(/[*`\s-]/g, '')).map((r) => {
      const codeEsc = r[ci].replace(/\*\*|`/g, '').trim();
      const code = unesc(codeEsc);
      const d = ei >= 0 && r[ei] ? r[ei].match(/(\d{4})[-./]\s?(\d{1,2})[-./]\s?(\d{1,2})/) : null;
      const expired = d ? `${d[1]}-${d[2].padStart(2, '0')}-${d[3].padStart(2, '0')}` < today : false;
      const rest = head.map((h, i) => ({ h, i })).filter(({ i }) => ![ci, ri, ei, si].includes(i) && r[i]);
      return `<li class="coupon${used[code] ? ' is-used' : ''}${expired ? ' is-expired' : ''}">
        <div class="coupon-main">
          <code class="coupon-code">${codeEsc}</code>
          ${ri >= 0 && r[ri] ? `<p class="coupon-reward">${mdInline(r[ri])}</p>` : ''}
          <p class="coupon-info">${ei >= 0 && r[ei] ? `<span>만료 ${mdInline(r[ei])}</span>` : ''}${expired ? '<span class="tag-expired">기한 지남</span>' : ''}${si >= 0 && r[si] ? `<span>출처 ${mdInline(r[si])}</span>` : ''}${rest.map(({ h, i }) => `<span>${h} ${mdInline(r[i])}</span>`).join('')}</p>
        </div>
        <div class="coupon-side">
          <button type="button" class="btn copy" data-code="${codeEsc}">복사</button>
          <label class="used"><input type="checkbox" data-used="${codeEsc}"${used[code] ? ' checked' : ''}><span>썼음</span></label>
        </div></li>`;
    });
    return cards.length ? `<ul class="coupons">${cards.join('')}</ul>` : undefined;
  }
  function viewCoupons() {
    const a = byId.get(COUPON_ID);
    document.title = '쿠폰함 — 일랜시아 모험 수첩';
    if (!a) {
      app.innerHTML = `${crumb([['수첩', '#/'], ['쿠폰함']])}<header class="page-head cat-coupon-daily"><span class="card-ico">${icon('coupon-daily')}</span><div><h1>쿠폰함</h1><p>코드를 복사하고, 쓴 것은 표시해 두세요.</p></div></header>${emptyNote('쿠폰 글이 아직 없습니다. 글이 올라오면 여기에 코드가 카드로 나옵니다.')}`;
      return;
    }
    app.innerHTML = `<article>${articleHead(a)}
      <p class="tool-note">“썼음” 표시는 이 기기에만 저장됩니다.</p>
      <div class="prose">${md(a.body, { table: couponTable })}</div>${sourcesHtml(a)}</article>`;
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* 아래 옛 방식으로 */ }
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.className = 'sr';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }

  // ── 오늘 할 일 ──────────────────────────────────────────────
  const DAILY_KEY = 'ew.daily';
  function dailyState() {
    const s = store.get(DAILY_KEY, {});
    const fresh = { date: gameDate(), week: gameWeek(), daily: s.daily || {}, weekly: s.weekly || {} };
    if (s.date !== fresh.date) fresh.daily = {};           // 한국 날짜가 바뀌면 일일 항목을 비운다
    if (s.week !== fresh.week) fresh.weekly = {};          // 월요일이 되면 주간 항목을 비운다
    if (s.date !== fresh.date || s.week !== fresh.week) store.set(DAILY_KEY, fresh);
    return fresh;
  }
  function dailyList(items, ordered, heading) {
    const scope = /주간|매주|주마다/.test(heading) ? 'weekly' : 'daily';
    const state = dailyState();
    return `<ul class="checks">${items.map((it) => {
      const text = it.text.replace(/^\[[ xX]?\]\s*/, '');
      const key = hash(text);
      return `<li${it.sub ? ' class="sub"' : ''}><label><input type="checkbox" data-scope="${scope}" data-check="${key}"${state[scope][key] ? ' checked' : ''}><span>${mdInline(text)}</span></label></li>`;
    }).join('')}</ul>`;
  }
  function updateProgress() {
    const el = document.getElementById('progress');
    if (!el) return;
    const boxes = [...app.querySelectorAll('input[data-check]')];
    const done = boxes.filter((b) => b.checked).length;
    el.textContent = boxes.length ? `${done} / ${boxes.length} 끝냄` : '';
    el.classList.toggle('all-done', boxes.length > 0 && done === boxes.length);
  }
  function viewDaily() {
    const a = byId.get(DAILY_ID);
    document.title = '오늘 할 일 — 일랜시아 모험 수첩';
    if (!a) {
      app.innerHTML = `${crumb([['수첩', '#/'], ['오늘 할 일']])}<header class="page-head cat-coupon-daily"><span class="card-ico">${icon('coupon-daily')}</span><div><h1>오늘 할 일</h1><p>날마다 새로 채우는 체크 목록.</p></div></header>${emptyNote('할 일 글이 아직 없습니다. 글이 올라오면 여기에 체크 목록이 나옵니다.')}`;
      return;
    }
    app.innerHTML = `<article>${articleHead(a)}
      <div class="daily-bar"><span><b>${esc(gameDate())}</b> (05시에 바뀜)</span><span id="progress"></span><button type="button" class="btn ghost" id="reset">모두 지우기</button></div>
      <p class="tool-note">체크는 이 기기에만 저장됩니다. 일일 항목은 매일 05시에, “주간” 제목 아래 항목은 월요일 05시에 비워집니다.</p>
      <div class="prose">${md(a.body, { list: dailyList })}</div>${sourcesHtml(a)}</article>`;
    updateProgress();
  }

  function viewMissing() {
    app.innerHTML = `${crumb([['수첩', '#/'], ['없는 쪽']])}<h1>이 쪽은 수첩에 없습니다</h1>${emptyNote('주소가 바뀌었거나 글이 아직 없습니다.')}<p><a class="btn" href="#/">첫 화면으로</a></p>`;
    document.title = '없는 쪽 — 일랜시아 모험 수첩';
  }

  // ── 화면 안 눌림 처리(한곳에서) ─────────────────────────────
  app.addEventListener('click', async (e) => {
    const copy = e.target.closest('button.copy');
    if (copy) {
      const ok = await copyText(copy.dataset.code);
      copy.textContent = ok ? '복사됨' : '복사 실패';
      setTimeout(() => { copy.textContent = '복사'; }, 1500);
      return;
    }
    if (e.target.closest('#reset')) {
      const s = dailyState(); s.daily = {}; s.weekly = {}; store.set(DAILY_KEY, s);
      app.querySelectorAll('input[data-check]').forEach((b) => { b.checked = false; });
      updateProgress();
    }
  });
  app.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('input[data-used]')) {
      const used = store.get(USED_KEY, {});
      if (t.checked) used[t.dataset.used] = true; else delete used[t.dataset.used];
      store.set(USED_KEY, used);
      t.closest('.coupon').classList.toggle('is-used', t.checked);
    } else if (t.matches('input[data-check]')) {
      const s = dailyState();
      const bag = s[t.dataset.scope === 'weekly' ? 'weekly' : 'daily'];
      if (t.checked) bag[t.dataset.check] = true; else delete bag[t.dataset.check];
      store.set(DAILY_KEY, s);
      updateProgress();
    }
  });

  // ── 주소 읽기 ───────────────────────────────────────────────
  function setNav(name) {
    document.querySelectorAll('.tabs a').forEach((a) => {
      if (a.dataset.nav === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  function decode(s) { try { return decodeURIComponent(s); } catch { return s; } }
  function route() {
    const raw = location.hash.replace(/^#/, '') || '/';
    const [pathPart, query = ''] = raw.split('?');
    const seg = pathPart.split('/').filter(Boolean).map(decode);
    const isHomeish = seg.length === 0 || seg[0] === 'search';
    const rebuilt = !isHomeish || !document.getElementById('q');
    if (!isHomeish) app.innerHTML = '';
    if (seg.length === 0) { viewHome('', false); setNav('home'); document.title = '일랜시아 모험 수첩'; }
    else if (seg[0] === 'search') {
      const q = (new URLSearchParams(query).get('q') || '').trim();
      viewHome(q, !q); setNav('search'); document.title = q ? `“${q}” 찾기 — 일랜시아 모험 수첩` : '찾기 — 일랜시아 모험 수첩';
    }
    else if (seg[0] === 'c' && seg.length === 2) { viewCategory(seg[1]); setNav(seg[1] === 'coupon-daily' ? '' : 'home'); }
    else if (seg[0] === 'a' && seg.length >= 3) { viewArticle(seg.slice(1).join('/')); setNav(''); }
    else if (seg[0] === 'coupons') { viewCoupons(); setNav('coupons'); }
    else if (seg[0] === 'daily') { viewDaily(); setNav('daily'); }
    else if (seg[0] === 'calc') { if (!window.EwCalcView.open(app, seg, crumb)) viewMissing(); setNav(''); }   // 계산기(calc-view.js)
    else { viewMissing(); setNav(''); }
    if (isSample && !document.getElementById('sample')) app.insertAdjacentHTML('afterbegin', '<p id="sample" class="sample">견본 자료로 만든 화면입니다. 실제 공략이 아닙니다.</p>');
    if (rebuilt) window.scrollTo(0, 0);
    if (!isHomeish) app.focus({ preventScroll: true });
  }

  // ── 시작 ───────────────────────────────────────────────────
  async function start() {
    try {
      const res = await fetch('data/articles.json', { credentials: 'same-origin', cache: 'no-cache' });
      if (res.status === 401) { location.reload(); return; }          // 입장 코드가 바뀐 경우 관문으로
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      const list = Array.isArray(data) ? data : data.articles;
      isSample = !Array.isArray(data) && data.sample === true;
      articles = (Array.isArray(list) ? list : []).filter((a) => a && typeof a.id === 'string' && typeof a.title === 'string').map((a) => ({
        id: a.id, category: String(a.category || a.id.split('/')[0]), title: a.title, summary: String(a.summary || ''),
        tags: Array.isArray(a.tags) ? a.tags.map(String) : [], verified: String(a.verified || 'unverified'),
        checked: /^\d{4}-\d{2}-\d{2}$/.test(a.checked) ? a.checked : '', sources: Array.isArray(a.sources) ? a.sources : [], body: String(a.body || ''),
      }));
      byId = new Map(articles.map((a) => [a.id, a]));
      buildIndex();
    } catch {
      app.innerHTML = '<h1>수첩을 펼치지 못했습니다</h1><p class="empty">글 자료(data/articles.json)를 읽지 못했습니다. 잠시 뒤 새로 고쳐 보세요. 관리자는 <code>node build.mjs</code> 를 돌렸는지 확인하세요.</p>';
      return;
    }
    window.addEventListener('hashchange', route);
    route();
  }
  start();
})();
