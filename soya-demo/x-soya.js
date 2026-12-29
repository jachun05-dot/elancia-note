// 소야 가게 명부 (#/x/soya) — 게임 안 개인 상점(소야)의 자리와 물건 값을 우리가 적어 두고 찾는다.
//   #/x/soya                 물건 찾기 · 요즘 올라온 물건 · 가게가 있는 지도
//   #/x/soya/find/<글자>      이름에 그 글자가 든 물건 모두(값이 싼 순)
//   #/x/soya/item/<도감 id | ~이름>  그 물건을 파는(사는) 가게 + 시세 흐름
//   #/x/soya/map/<지도 번호>   그 지도의 가게
//   #/x/soya/shop/<번호>      가게 상세(물건 · 확인 시각 · 고친 기록)
//   #/x/soya/new[/<지도>] · #/x/soya/edit/<번호> · #/x/soya/log   등록 · 고치기 · 최근 고친 기록(수첩에서만)
// 같은 파일을 공개 조회 화면(soya.html + soya-public.js)도 쓴다. 거기서는 write:false 라 등록·수정 단추가 없다.
// 앞쪽은 순수 함수(P) — node 에서 require 해 tools/check-soya.mjs 가 검사한다. 뒤쪽은 화면.
// 저장소에서 온 글자(닉네임·메모·물건 이름)는 남이 적은 것이라 전부 esc() 를 거친다. 꾸밈은 x-soya.css 의 클래스로만.
(function (root) {
  'use strict';

  // ══════════ 순수 함수 ══════════
  const P = {};
  P.STALE_DAYS = 3;      // 이보다 오래 확인되지 않은 가게는 흐리게
  P.OLD_DAYS = 30;       // 이보다 오래되면 "없어졌을 수 있음" — 소야는 한번 세우면 한 달쯤 그 자리에 있다
  P.LIMIT = { nick: 20, memo: 80, server: 12, name: 40, price: 99999999999, qty: 99999 };

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
  P.esc = esc;
  P.key = (s) => String(s == null ? '' : s).normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  const int = (v) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : 0);

  P.price = (n) => int(n).toLocaleString('ko-KR');
  // 1억 2,000만 500 처럼 읽는 법(1만 미만은 빈 글자).
  P.priceKo = (n) => {
    n = int(n);
    if (n < 10000) return '';
    const eok = Math.floor(n / 1e8), man = Math.floor((n % 1e8) / 1e4), rest = n % 1e4;
    return [eok ? `${eok.toLocaleString('ko-KR')}억` : '', man ? `${man.toLocaleString('ko-KR')}만` : '', rest ? rest.toLocaleString('ko-KR') : ''].filter(Boolean).join(' ');
  };
  // "1,200" · "300만" · "1.5억" · "1억 2000만" → 정수. 못 읽으면 null.
  P.parsePrice = (t) => {
    const s = String(t == null ? '' : t).replace(/[,\s_]/g, '');
    if (!s) return null;
    let sum = 0;
    if (/^\d+$/.test(s)) sum = Number(s);
    else {
      const re = /(\d+(?:\.\d+)?)(억|만|천)?/y;
      let at = 0, plain = false, m;
      while (at < s.length) {
        re.lastIndex = at;
        m = re.exec(s);
        if (!m || plain) return null;
        if (!m[2]) plain = true;
        sum += Number(m[1]) * (m[2] === '억' ? 1e8 : m[2] === '만' ? 1e4 : m[2] === '천' ? 1e3 : 1);
        at = re.lastIndex;
      }
      sum = Math.round(sum);
    }
    return Number.isSafeInteger(sum) && sum >= 1 && sum <= P.LIMIT.price ? sum : null;
  };
  P.parseQty = (t) => {
    const s = String(t == null ? '' : t).replace(/[,\s]/g, '');
    if (!s) return null;                                   // 비우면 "수량 모름"
    if (!/^\d+$/.test(s)) return NaN;
    const n = Number(s);
    return n >= 1 && n <= P.LIMIT.qty ? n : NaN;
  };

  // 시각은 유닉스 초.
  P.ago = (sec, now) => {
    const d = Math.max(0, now - sec);
    if (d < 90) return '방금';
    if (d < 3600) return `${Math.floor(d / 60)}분 전`;
    if (d < 86400) return `${Math.floor(d / 3600)}시간 전`;
    if (d < 30 * 86400) return `${Math.floor(d / 86400)}일 전`;
    if (d < 365 * 86400) return `${Math.floor(d / (30 * 86400))}달 전`;
    return `${Math.floor(d / (365 * 86400))}년 전`;
  };
  // 0 = 요즘 확인됨, 1 = 며칠 지남(흐리게), 2 = 한 달 넘음(없어졌을 수 있음)
  P.fresh = (seen, now) => { const days = (now - seen) / 86400; return days >= P.OLD_DAYS ? 2 : days >= P.STALE_DAYS ? 1 : 0; };
  // 받은 순서(값이 싼 순)를 지키되, 한 달 넘게 확인 안 된 가게의 물건은 뒤로 보낸다.
  P.order = (list, now) => list.map((r, i) => [r, i]).sort((a, b) => (P.fresh(a[0].shop.seen, now) === 2) - (P.fresh(b[0].shop.seen, now) === 2) || a[1] - b[1]).map((p) => p[0]);
  P.day = (sec) => { const d = new Date(sec * 1000 + 9 * 3600e3); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };       // 한국 날짜
  P.dayTime = (sec) => { const d = new Date(sec * 1000 + 9 * 3600e3); const p = (n) => String(n).padStart(2, '0'); return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`; };

  // 자리: 지도 그림의 왼쪽·위에서 0~10000(만분율).
  P.toPos = (px, size) => Math.min(10000, Math.max(0, Math.round(px / size * 10000)));
  P.fromPos = (pos, size) => pos / 10000 * size;
  P.posText = (x, y) => `왼쪽에서 ${Math.round(x / 100)}% · 위에서 ${Math.round(y / 100)}%`;

  // 보는 자리(지도 끌기·확대): { cx, cy } = 화면 한가운데의 그림 좌표, s = 그림 1px 이 화면에서 몇 px 인지.
  const mid = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  P.fit = (w, h, cw, ch, pad) => ({ cx: w / 2, cy: h / 2, s: Math.max(1e-6, Math.min((cw - 2 * pad) / w, (ch - 2 * pad) / h)) });
  P.box = (v, cw, ch) => [v.cx - cw / (2 * v.s), v.cy - ch / (2 * v.s), cw / v.s, ch / v.s];
  P.toScreen = (v, cw, ch, x, y) => [(x - v.cx) * v.s + cw / 2, (y - v.cy) * v.s + ch / 2];
  P.toMap = (v, cw, ch, px, py) => [(px - cw / 2) / v.s + v.cx, (py - ch / 2) / v.s + v.cy];
  P.clamp = (v, w, h, smin, smax) => ({ s: mid(v.s, smin, smax), cx: mid(v.cx, 0, w), cy: mid(v.cy, 0, h) });
  P.zoomAt = (v, f, px, py, cw, ch, w, h, smin, smax) => {
    const s = mid(v.s * f, smin, smax);
    const [mx, my] = P.toMap(v, cw, ch, px, py);
    return P.clamp({ s, cx: mx - (px - cw / 2) / s, cy: my - (py - ch / 2) / s }, w, h, smin, smax);
  };
  P.pan = (v, dx, dy, w, h) => ({ s: v.s, cx: mid(v.cx - dx / v.s, 0, w), cy: mid(v.cy - dy / v.s, 0, h) });

  // 시세 흐름 그림의 점 자리. pts = [{ at, price, kind }…](시간순). 2건 미만이면 null.
  P.chart = (pts, W, H) => {
    if (!pts || pts.length < 2) return null;
    const L = 8, R = 8, T = 10, B = 10;
    const t0 = pts[0].at, t1 = pts[pts.length - 1].at;
    let lo = Infinity, hi = -Infinity;
    for (const p of pts) { lo = Math.min(lo, p.price); hi = Math.max(hi, p.price); }
    const r1 = (v) => Math.round(v * 10) / 10;
    return {
      lo, hi, t0, t1,
      pts: pts.map((p, i) => ({
        ...p,
        x: r1(t1 === t0 ? L + i / (pts.length - 1) * (W - L - R) : L + (p.at - t0) / (t1 - t0) * (W - L - R)),
        y: r1(hi === lo ? H / 2 : T + (hi - p.price) / (hi - lo) * (H - T - B)),
      })),
    };
  };

  // 물건 이름 자동 완성. items = [[id, 이름, 분류, 검색용 글자]…]. 앞에서 맞는 것 → 가운데 맞는 것 → 초성·오타(fuzzy).
  P.suggest = (items, q, fuzzy, n) => {
    const k = P.key(q);
    if (!k) return [];
    const hit = [];
    for (const it of items) {
      const name = it[3] || P.key(it[1]);
      let score = name.startsWith(k) ? 0 : name.includes(k) ? 1 : -1;
      if (score < 0 && fuzzy) { try { if (fuzzy(it[1])) score = 2; } catch { /* 글자 그대로만 */ } }
      if (score >= 0) hit.push([score, name.length, it]);
    }
    return hit.sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2][1] < b[2][1] ? -1 : 1)).slice(0, n).map((h) => h[2]);
  };

  const KIND = { sell: '팝니다', buy: '삽니다' };
  P.kindName = (k) => KIND[k] || '';
  // 고친 기록 한 줄을 글자로(이스케이프 전). h = { action, before, after }
  P.historyText = (h) => {
    const b = h.before || null, a = h.after || null, g = a || b || {};
    const price = (v) => P.price(v);
    const goods = `${P.kindName(g.kind)} ${g.name || ''}`.trim();
    if (h.action === 'shop.add') return '가게 등록';
    if (h.action === 'shop.del') return '가게 지움';
    if (h.action === 'shop.edit' && a && b) {
      const what = [];
      if (a.owner !== b.owner) what.push(`주인 ${b.owner} → ${a.owner}`);
      if (a.server !== b.server) what.push(`서버 ${b.server} → ${a.server}`);
      if (a.map !== b.map) what.push('지도 바꿈');
      if (a.map === b.map && (a.x !== b.x || a.y !== b.y)) what.push('자리 옮김');
      if (a.memo !== b.memo) what.push(`메모 “${b.memo}” → “${a.memo}”`);
      return `가게 고침 — ${what.join(', ') || '바뀐 것 없음'}`;
    }
    if (h.action === 'goods.add' && a) return `물건 추가 — ${goods} ${price(a.price)}`;
    if (h.action === 'goods.del') return `물건 지움 — ${goods}`;
    if (h.action === 'goods.edit' && a && b) {
      const what = [];
      if (a.price !== b.price) what.push(`값 ${price(b.price)} → ${price(a.price)}`);
      if (a.qty !== b.qty) what.push(`수량 ${b.qty == null ? '모름' : b.qty} → ${a.qty == null ? '모름' : a.qty}`);
      return `${goods} — ${what.join(', ') || '바뀐 것 없음'}`;
    }
    if (h.action === 'undo' && a && b) {
      const who = h.goods != null || g.name ? goods : '가게';
      if (a.deleted && !b.deleted) return `되돌림 — ${who}: 지운 상태로`;
      if (!a.deleted && b.deleted) return `되돌림 — ${who}: 다시 살림`;
      if (a.price !== b.price) return `되돌림 — ${who}: 값 ${price(b.price)} → ${price(a.price)}`;
      return `되돌림 — ${who}`;
    }
    return '고침';
  };

  // ── 화면 조각(글자를 받아 HTML 글자를 돌려준다. 저장소에서 온 것은 전부 esc) ──
  // ctx = { base: 주소 앞머리, now: 지금(초), mapName(id), write: 고칠 수 있는지 }
  const H = {};
  P.html = H;
  const href = (ctx, path) => `${ctx.base}${path}`;
  const itemRef = (g) => (g.item ? g.item : `~${g.name}`);
  P.itemHref = (ctx, g) => href(ctx, `/item/${encodeURIComponent(itemRef(g))}`);
  H.seen = (sec, now) => { const f = P.fresh(sec, now); return `<span class="soya-seen soya-f${f}">${esc(P.ago(sec, now))} 확인${f === 2 ? ' · 없어졌을 수 있음' : ''}</span>`; };
  H.kind = (k) => `<span class="chip soya-chip-${k === 'buy' ? 'buy' : 'sell'}">${esc(P.kindName(k))}</span>`;
  // 찾기 결과 한 줄(물건 + 그 가게). no = 지도 핀과 맞춘 번호.
  H.row = (r, no, ctx) => {
    const s = r.shop, f = P.fresh(s.seen, ctx.now);
    return `<li class="soya-row soya-f${f}"><a class="soya-row-main" href="${href(ctx, `/shop/${int(s.id)}`)}">
<span class="soya-no" aria-hidden="true">${int(no)}</span>
<span class="soya-row-body"><span class="soya-row-top"><b class="soya-price">${P.price(r.price)}</b>${r.qty != null ? `<span class="soya-qty">${int(r.qty)}개</span>` : ''}${H.kind(r.kind)}</span>
<span class="soya-row-name">${esc(r.name)}</span>
<span class="soya-row-where">${esc(s.owner)} · ${esc(ctx.mapName(s.map))}${s.memo ? ` · ${esc(s.memo)}` : ''}</span></span></a>
<span class="soya-row-foot">${H.seen(s.seen, ctx.now)}<a href="${P.itemHref(ctx, r)}">이 물건 시세</a></span></li>`;
  };
  // 가게 한 줄(지도별 목록).
  H.shop = (s, no, ctx) => `<li class="soya-row soya-f${P.fresh(s.seen, ctx.now)}"><a class="soya-row-main" href="${href(ctx, `/shop/${int(s.id)}`)}">
<span class="soya-no" aria-hidden="true">${int(no)}</span>
<span class="soya-row-body"><span class="soya-row-name">${esc(s.owner)}의 가게</span>
<span class="soya-row-where">${ctx.showMap ? `${esc(ctx.mapName(s.map))} · ` : ''}${s.memo ? `${esc(s.memo)} · ` : ''}물건 ${int(s.n)}가지</span></span></a>
<span class="soya-row-foot">${H.seen(s.seen, ctx.now)}</span></li>`;
  // 가게 상세의 물건 한 줄.
  H.goods = (g, ctx) => `<li class="soya-g" data-goods="${int(g.id)}"><span class="soya-g-main"><a href="${P.itemHref(ctx, g)}">${esc(g.name)}</a>
<span class="soya-g-sub">${g.qty != null ? `${int(g.qty)}개 · ` : ''}${esc(P.ago(g.at, ctx.now))} 적음</span></span>
<b class="soya-price">${P.price(g.price)}</b>${P.priceKo(g.price) ? `<small class="soya-ko">${esc(P.priceKo(g.price))}</small>` : ''}
${ctx.write ? `<span class="soya-g-acts"><button type="button" class="pick" data-act="g-edit" data-id="${int(g.id)}">값 고치기</button><button type="button" class="pick" data-act="g-del" data-id="${int(g.id)}">지우기</button></span>` : ''}</li>`;
  // 고친 기록 한 줄(수첩에서만).
  H.history = (h, ctx) => `<li class="soya-h${h.undone ? ' soya-h-undone' : ''}"><span class="soya-h-what">${esc(P.historyText(h))}</span>
<span class="soya-h-who">${ctx.showShop ? `<a href="${href(ctx, `/shop/${int(h.shop)}`)}">${esc(h.owner)}의 가게</a> · ` : ''}${esc(h.by)} · ${esc(P.dayTime(h.at))}${h.undone ? ' · 되돌려짐' : ''}</span>
${h.last && ctx.write ? `<button type="button" class="pick" data-act="undo" data-id="${int(h.id)}">이 기록 되돌리기</button>` : ''}</li>`;
  // 지도 핀(SVG). x, y = 그림 좌표. label 은 남이 적은 글자일 수 있다.
  H.pin = (p, i, x, y) => `<g class="soya-s soya-pin${p.cls ? ` ${esc(p.cls)}` : ''}" data-i="${int(i)}" data-x="${Number(x) || 0}" data-y="${Number(y) || 0}"><path d="M0 0C-6-8-9-12-9-17a9 9 0 0 1 18 0c0 5-3 9-9 17z"/>${p.no != null ? `<text class="soya-pin-no" y="-13">${esc(p.no)}</text>` : '<circle class="soya-pin-dot" cy="-17" r="3"/>'}${p.label ? `<text class="soya-pin-lb" x="12" y="-14">${esc(String(p.label).slice(0, 14))}</text>` : ''}</g>`;
  // 시세 흐름(작은 꺾은선). list = [{ at, price, kind }…]
  H.chart = (list) => {
    const W = 320, Hh = 120;
    const c = P.chart(list, W, Hh);
    if (!c) return '';
    const line = (kind) => { const pts = c.pts.filter((p) => p.kind === kind); return pts.length >= 2 ? `<polyline class="soya-line soya-line-${kind}" points="${pts.map((p) => `${p.x},${p.y}`).join(' ')}"/>` : ''; };
    const dots = c.pts.map((p) => `<circle class="soya-dot soya-dot-${p.kind === 'buy' ? 'buy' : 'sell'}" cx="${p.x}" cy="${p.y}" r="3"><title>${esc(`${P.dayTime(p.at)} ${P.kindName(p.kind)} ${P.price(p.price)}`)}</title></circle>`).join('');
    return `<figure class="soya-chart"><svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="시세 흐름. 가장 낮은 값 ${P.price(c.lo)}, 가장 높은 값 ${P.price(c.hi)}"><path class="soya-axis" d="M8 10H312M8 110H312"/>${line('sell')}${line('buy')}${dots}</svg>
<figcaption><span>높은 값 <b>${P.price(c.hi)}</b></span><span>낮은 값 <b>${P.price(c.lo)}</b></span><span>${esc(P.day(c.t0))} ~ ${esc(P.day(c.t1))} · ${c.pts.length}건</span></figcaption></figure>`;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = P;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // ══════════ 화면 ══════════
  const IMG = 'data/codex/img/game/maps/';
  const API = 'api/soya/';                      // 체험판: 하위 경로에서도 돌게 상대 경로(demo-api.js 가 받아 처리)
  const KEY = 'ew.soya.demo.ui.';
  const ICON = '<path d="M5 13l2-7h18l2 7"/><path d="M5 13a3.7 3.7 0 0 0 7.3 0a3.7 3.7 0 0 0 7.4 0a3.7 3.7 0 0 0 7.3 0"/><path d="M7 16.5V27h18V16.5"/><path d="M13 27v-6h6v6"/>';
  const store = {
    get(k, d) { try { const v = localStorage.getItem(KEY + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch { /* 저장 못 해도 화면은 그대로 */ } },
  };
  const S = { cat: null, conf: null, write: false, base: '#/x/soya', nb: true, flash: null, kind: 'all' };
  const nowSec = () => Math.floor(Date.now() / 1000);
  const ctxOf = (more) => ({ base: S.base, now: nowSec(), write: S.write, mapName, ...more });
  const home = () => (S.base === '#' ? '#/' : S.base);
  const link = (path) => `${S.base}${path}`;
  const go = (path) => { location.hash = path ? link(path) : home(); };
  function mapName(id) { const m = S.cat && S.cat.maps.get(Number(id)); return m ? m.n : `지도 ${int(id)}`; }

  class ApiError extends Error { constructor(status, message, data) { super(message); this.status = status; this.data = data || {}; } }
  async function api(path, body) {
    const init = { credentials: 'same-origin', cache: S.write ? 'no-store' : 'default' };
    if (body !== undefined) { init.method = 'POST'; init.headers = { 'Content-Type': 'application/json' }; init.body = JSON.stringify(body); init.cache = 'no-store'; }
    let res;
    try { res = await fetch(API + path, init); } catch { throw new ApiError(0, '서버에 닿지 못했습니다. 연결을 확인해 주세요'); }
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) throw new ApiError(res.status, (data && data.error) || (res.status === 401 ? '입장 코드가 필요합니다' : '요청을 처리하지 못했습니다'), data);
    return data || {};
  }

  let cssReady = null;
  function ensureCss() {
    if (cssReady) return cssReady;
    cssReady = new Promise((done) => {
      if (document.querySelector('link[href$="x-soya.css"]')) { done(); return; }
      const l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = 'x-soya.css';
      l.addEventListener('load', done); l.addEventListener('error', done);
      setTimeout(done, 2500);
      document.head.appendChild(l);
    });
    return cssReady;
  }
  let catLoading = null;
  function loadCat() {
    if (S.cat) return Promise.resolve(S.cat);
    if (!catLoading) {
      catLoading = fetch('data/codex/x-soya.json', { credentials: 'same-origin' }).then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      }).then((d) => {
        const items = new Map(), byKey = new Map(), twice = new Set(), list = [];
        for (const [id, n, c] of d.I) {
          const k = P.key(n);
          items.set(id, { n, c });
          list.push([id, n, c, k]);
          if (byKey.has(k)) twice.add(k); else byKey.set(k, id);
        }
        for (const k of twice) byKey.delete(k);
        const maps = new Map(d.M.map(([id, n, r]) => [id, { n, r }]));
        S.cat = { items, byKey, list, cats: d.C || [], maps };
        return S.cat;
      }).finally(() => { catLoading = null; });
    }
    return catLoading;
  }
  async function loadConf() {
    if (!S.conf) S.conf = await api('config');
    return S.conf;
  }
  const curServer = () => { const s = store.get('server', ''); return S.conf && S.conf.servers.includes(s) ? s : (S.conf ? S.conf.server : ''); };
  const srv = () => `server=${encodeURIComponent(curServer())}`;

  // ── 공통 조각 ──────────────────────────────────────────────
  function crumb(items) {
    const all = [...(S.nb ? [['수첩', '#/']] : []), ...items];
    return `<nav class="crumb" aria-label="위치">${all.map(([label, to]) => (to ? `<a href="${to}">${esc(label)}</a>` : `<span>${esc(label)}</span>`)).join('<i aria-hidden="true">›</i>')}</nav>`;
  }
  const head = (title, sub) => `<header class="page-head cat-world"><span class="card-ico"><svg class="ico" viewBox="0 0 32 32" aria-hidden="true">${ICON}</svg></span><div><h1>${title}</h1><p>${sub}</p></div></header>`;
  const flashBox = () => {
    const f = S.flash; S.flash = null;
    return `<div id="soya-flash" class="soya-flash${f && f.err ? ' soya-flash-err' : ''}" role="status" aria-live="polite"${f ? '' : ' hidden'}>${f ? flashInner(f) : ''}</div>`;
  };
  const flashInner = (f) => `<span>${esc(f.text)}</span>${f.undo != null && S.write ? `<button type="button" class="pick" data-act="undo" data-id="${int(f.undo)}">되돌리기</button>` : ''}`;
  function flash(el, f) {
    const box = el.querySelector('#soya-flash');
    if (!box) { S.flash = f; return; }
    box.hidden = false; box.classList.toggle('soya-flash-err', Boolean(f.err)); box.innerHTML = flashInner(f);
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  const failText = (e) => (e && e.status === 401 ? '입장 코드가 만료되었습니다. 화면을 새로 고쳐 다시 들어와 주세요.' : (e && e.message) || '처리하지 못했습니다.');
  const NOTE = `<div class="calc-note"><p>가게 명부에 대해</p><ul>
<li>게임에는 소야(개인 상점) 물건을 찾는 기능이 없어, 우리가 본 것을 손으로 적어 둔 명부입니다. 게임에서 자동으로 가져온 것이 아닙니다.</li>
<li>값과 물건은 적은 때의 것입니다. “확인” 시각이 오래된 가게는 물건이 팔렸거나 가게가 없어졌을 수 있습니다(${P.STALE_DAYS}일 넘으면 흐리게, ${P.OLD_DAYS}일 넘으면 맨 뒤로).</li>
<li>가게 자리는 지도 그림 위에 손으로 찍은 것이라 조금 어긋날 수 있습니다. 메모를 함께 보세요.</li>
</ul></div>`;
  const nickField = () => `<div class="field soya-me"><label for="soya-nick">내 게임 닉네임 <small>고친 사람으로 남습니다</small></label><input class="big" id="soya-nick" maxlength="${P.LIMIT.nick}" autocomplete="off" value="${esc(store.get('nick', ''))}" placeholder="내 닉네임"></div>`;
  function getNick(el) {
    const input = el.querySelector('#soya-nick');
    const nick = (input ? input.value : store.get('nick', '')).trim();
    if (!nick) { flash(el, { text: '내 게임 닉네임을 먼저 적어 주세요.', err: true }); if (input) input.focus(); return null; }
    store.set('nick', nick);
    return nick;
  }
  const kindSeg = () => `<div class="seg-row soya-kinds" role="radiogroup" aria-label="종류">${[['all', '전체'], ['sell', '팝니다'], ['buy', '삽니다']].map(([v, n]) => `<label><input type="radio" name="soya-kind" value="${v}"${S.kind === v ? ' checked' : ''}><span>${n}</span></label>`).join('')}</div>`;
  const serverLine = () => {
    const list = S.conf.servers, cur = curServer();
    return list.length > 1
      ? `<div class="field soya-server"><label for="soya-server">서버</label><select class="big" id="soya-server">${list.map((s) => `<option value="${esc(s)}"${s === cur ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></div>`
      : `<p class="hint soya-server">서버: <b>${esc(cur)}</b></p>`;
  };

  // 물건 이름 자동 완성 목록 채우기. mode 'go' = 누르면 그 물건 화면으로, 'fill' = 입력 칸에 채움.
  function fillSug(ul, q, mode) {
    const text = q.trim();
    if (!text) { ul.hidden = true; ul.innerHTML = ''; return; }
    let fuzzy = null;
    if (window.EwSearch && window.EwSearch.matcher) { try { fuzzy = window.EwSearch.matcher(text); } catch { fuzzy = null; } }
    const hits = P.suggest(S.cat.list, text, fuzzy, 8);
    const cat = (c) => (S.cat.cats[c] ? `<small>${esc(S.cat.cats[c])}</small>` : '');
    let html = '';
    if (mode === 'go') {
      html = hits.map((it) => `<li><a href="${link(`/item/${encodeURIComponent(it[0])}`)}">${esc(it[1])}${cat(it[2])}</a></li>`).join('')
        + `<li><a href="${link(`/find/${encodeURIComponent(text)}`)}">“${esc(text)}” 이(가) 들어간 물건 모두 찾기</a></li>`;
    } else {
      html = hits.map((it) => `<li><button type="button" data-sug="${esc(it[0])}">${esc(it[1])}${cat(it[2])}</button></li>`).join('')
        + (hits.length ? '' : '<li><span>도감에 없는 이름입니다. 적은 그대로 올라갑니다.</span></li>');
    }
    ul.innerHTML = html; ul.hidden = false;
  }
  // 물건 한 줄 입력 칸(등록 화면 · 가게 상세의 "물건 추가").
  const goodsRowHtml = (n) => `<fieldset class="soya-grow" data-row><legend class="sr">물건 ${n}</legend>
<select class="big soya-g-kind" aria-label="종류"><option value="sell">팝니다</option><option value="buy">삽니다</option></select>
<div class="soya-g-item"><input class="big soya-g-name" maxlength="${P.LIMIT.name}" autocomplete="off" placeholder="물건 이름 (초성도 됩니다)" aria-label="물건 이름"><ul class="soya-sug" hidden></ul></div>
<input class="big soya-g-price" inputmode="numeric" autocomplete="off" placeholder="값" aria-label="값" maxlength="20">
<input class="big soya-g-qty" inputmode="numeric" autocomplete="off" placeholder="수량(몰라도 됨)" aria-label="수량" maxlength="6">
<button type="button" class="pick soya-g-rm" data-act="row-del">이 줄 빼기</button>
<p class="hint soya-g-read" aria-live="polite"></p></fieldset>`;
  // 입력 칸 한 줄 → 서버에 보낼 모양. 비어 있는 줄은 null, 잘못된 줄은 Error.
  function readRow(row, needName) {
    const nameInput = row.querySelector('.soya-g-name');
    const priceText = row.querySelector('.soya-g-price').value;
    const qtyText = row.querySelector('.soya-g-qty').value;
    const name = nameInput ? nameInput.value.trim() : '';
    if (needName && !name && !priceText.trim()) return null;
    if (needName && !name) throw new Error('물건 이름이 빈 줄이 있습니다.');
    const price = P.parsePrice(priceText);
    if (price == null) throw new Error(`${name || '물건'}: 값을 숫자로 넣어 주세요(예: 12000, 300만, 1.5억).`);
    const qty = P.parseQty(qtyText);
    if (Number.isNaN(qty)) throw new Error(`${name || '물건'}: 수량은 1~${P.LIMIT.qty} 사이의 숫자이거나 빈칸이어야 합니다.`);
    const out = { price, qty };
    if (needName) {
      out.kind = row.querySelector('.soya-g-kind').value === 'buy' ? 'buy' : 'sell';
      const picked = nameInput.dataset.item;
      const id = picked && S.cat.items.has(picked) && S.cat.items.get(picked).n === name ? picked : S.cat.byKey.get(P.key(name));
      if (id) out.item = id; else out.name = name;
    }
    return out;
  }
  // 입력 칸에 딸린 일(자동 완성 · 값 읽어 주기)을 화면 전체에 한 번 건다.
  function wireInputs(el) {
    el.addEventListener('input', (e) => {
      const t = e.target;
      if (t.classList.contains('soya-g-name')) { delete t.dataset.item; fillSug(t.parentNode.querySelector('.soya-sug'), t.value, 'fill'); }
      else if (t.classList.contains('soya-g-price')) {
        const read = t.closest('[data-row]').querySelector('.soya-g-read');
        const n = P.parsePrice(t.value);
        read.textContent = !t.value.trim() ? '' : n == null ? '값을 숫자로 넣어 주세요 (예: 12000, 300만, 1.5억)' : `${P.price(n)}${P.priceKo(n) ? ` = ${P.priceKo(n)}` : ''}`;
      } else if (t.id === 'soya-nick') store.set('nick', t.value.trim());
    });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-sug]');
      if (!b || !el.contains(b)) return;
      const wrap = b.closest('.soya-g-item');
      const input = wrap.querySelector('.soya-g-name');
      const it = S.cat.items.get(b.dataset.sug);
      if (it) { input.value = it.n; input.dataset.item = b.dataset.sug; }
      const ul = wrap.querySelector('.soya-sug'); ul.hidden = true; ul.innerHTML = '';
      const next = wrap.parentNode.querySelector('.soya-g-price'); if (next) next.focus();
    });
  }

  // ── 지도 그림 위 핀 · 끌기 · 확대 · 눌러 찍기 ────────────────
  // pins = [{ x, y(0~10000), no, label, cls, id }], opt = { pick: {x,y}|true, onPick(x,y), onPin(pin), focus: 핀 번호, label }
  function mapBox(host, mapId, pins, opt) {
    opt = opt || {};
    const id = int(mapId);
    const src = `${IMG}preview/${id}.webp`;
    host.innerHTML = '<p class="loading soya-map-wait">지도 그림을 받는 중…</p>';
    const img = new Image();
    img.addEventListener('error', () => { if (host.isConnected) host.innerHTML = '<p class="empty">지도 그림을 받지 못했습니다. 가게 자리는 메모를 봐 주세요.</p>'; });
    img.addEventListener('load', () => { if (host.isConnected) build(img.naturalWidth || 100, img.naturalHeight || 100); });
    img.src = src;

    function build(w, h) {
      const picking = Boolean(opt.pick);
      host.innerHTML = `<div class="soya-map${picking ? ' soya-map-pick' : ''}">
<svg class="soya-svg" tabindex="0" role="img" aria-label="${esc(opt.label || mapName(id))} 지도. 끌어서 옮기고 + − 키로 확대합니다.${picking ? ' 가게 자리를 눌러 찍습니다. 키보드로는 화살표로 옮긴 뒤 Enter 를 누르면 화면 가운데에 찍힙니다.' : ''}">
<image href="${src}" width="${w}" height="${h}" preserveAspectRatio="none"/><rect class="soya-edge" width="${w}" height="${h}" vector-effect="non-scaling-stroke"/>
<g class="soya-pins"></g></svg>
${picking ? '<svg class="soya-aim" viewBox="-12 -12 24 24" aria-hidden="true"><path d="M-10 0H-3M3 0H10M0-10V-3M0 3V10"/></svg>' : ''}
<div class="soya-ctl"><button type="button" data-zoom="in" aria-label="확대">＋</button><button type="button" data-zoom="out" aria-label="축소">－</button><button type="button" data-zoom="fit" aria-label="전체 보기">전체</button></div></div>`;
      const svg = host.querySelector('.soya-svg');
      const layer = host.querySelector('.soya-pins');
      let cw = 328, ch = 300, base = 0.1, smin = 0.05, smax = 8, view = null, raf = 0, scaled = [];
      let mark = opt.pick && typeof opt.pick === 'object' ? { x: opt.pick.x, y: opt.pick.y } : null;
      const xy = (p) => [P.fromPos(p.x, w), P.fromPos(p.y, h)];
      function measure() {
        const r = svg.getBoundingClientRect();
        if (r.width > 10 && r.height > 10) { cw = r.width; ch = r.height; }
        base = P.fit(w, h, cw, ch, 6).s;
        smin = base * 0.8; smax = Math.max(base * 14, 6);
      }
      function drawPins() {
        let html = pins.map((p, i) => { const [x, y] = xy(p); return H.pin(p, i, x, y); }).join('');
        if (mark) { const [x, y] = xy(mark); html += H.pin({ cls: 'soya-pin-mark' }, -1, x, y); }
        layer.innerHTML = html;
        scaled = Array.from(layer.querySelectorAll('.soya-s'), (g) => ({ g, x: g.dataset.x, y: g.dataset.y }));
        draw();
      }
      function apply() {
        raf = 0;
        svg.setAttribute('viewBox', P.box(view, cw, ch).map((v) => Math.round(v * 100) / 100).join(' '));
        const k = Math.round(1e5 / view.s) / 1e5;
        for (const it of scaled) it.g.setAttribute('transform', `translate(${it.x} ${it.y}) scale(${k})`);
      }
      function draw() { if (!raf) raf = requestAnimationFrame(apply); }
      const zoom = (f, px, py) => { view = P.zoomAt(view, f, px == null ? cw / 2 : px, py == null ? ch / 2 : py, cw, ch, w, h, smin, smax); draw(); };
      function pickAt(mx, my) {
        if (mx < 0 || my < 0 || mx > w || my > h) return;
        mark = { x: P.toPos(mx, w), y: P.toPos(my, h) };
        drawPins();
        if (opt.onPick) opt.onPick(mark.x, mark.y);
      }
      function tap(px, py) {
        let best = null, bd = 28;
        pins.forEach((p) => {
          const [x, y] = xy(p);
          const [qx, qy] = P.toScreen(view, cw, ch, x, y);
          const d = Math.hypot(qx - px, qy - 12 - py);              // 핀 머리 쪽을 누르는 일이 많다
          if (d < bd) { bd = d; best = p; }
        });
        if (best && opt.onPin) { opt.onPin(best); return; }
        if (picking) { const [mx, my] = P.toMap(view, cw, ch, px, py); pickAt(mx, my); }
      }
      const pts = new Map();
      let gesture = null;
      const local = (e) => { const r = svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      svg.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        try { svg.setPointerCapture(e.pointerId); } catch { /* 잡지 못해도 끌기는 된다 */ }
        const [x, y] = local(e);
        pts.set(e.pointerId, { x, y });
        if (pts.size === 1) gesture = { x0: x, y0: y, moved: false, t: Date.now() };
        else if (gesture) gesture.moved = true;
      });
      svg.addEventListener('pointermove', (e) => {
        const p = pts.get(e.pointerId);
        if (!p) return;
        const [x, y] = local(e);
        if (pts.size === 1) {
          if (gesture && !gesture.moved && Math.hypot(x - gesture.x0, y - gesture.y0) < 7) return;
          if (gesture) gesture.moved = true;
          view = P.pan(view, x - p.x, y - p.y, w, h);
        } else if (pts.size === 2) {
          const o = [...pts].find(([pid]) => pid !== e.pointerId)[1];
          const d0 = Math.hypot(p.x - o.x, p.y - o.y), d1 = Math.hypot(x - o.x, y - o.y);
          const m0 = [(p.x + o.x) / 2, (p.y + o.y) / 2], m1 = [(x + o.x) / 2, (y + o.y) / 2];
          view = P.pan(view, m1[0] - m0[0], m1[1] - m0[1], w, h);
          if (d0 > 4 && d1 > 4) view = P.zoomAt(view, d1 / d0, m1[0], m1[1], cw, ch, w, h, smin, smax);
        }
        p.x = x; p.y = y;
        draw();
      });
      const up = (e) => {
        if (!pts.has(e.pointerId)) return;
        const [x, y] = local(e);
        pts.delete(e.pointerId);
        if (pts.size === 0 && gesture) {
          if (e.type === 'pointerup' && !gesture.moved && Date.now() - gesture.t < 900) tap(x, y);
          gesture = null;
        }
      };
      svg.addEventListener('pointerup', up);
      svg.addEventListener('pointercancel', up);
      svg.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = local(e); zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, x, y); }, { passive: false });
      svg.addEventListener('keydown', (e) => {
        const step = 40;
        const move = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
        if (move) { view = P.pan(view, move[0], move[1], w, h); draw(); }
        else if (e.key === '+' || e.key === '=') zoom(1.4);
        else if (e.key === '-' || e.key === '_') zoom(1 / 1.4);
        else if (e.key === '0') { view = P.fit(w, h, cw, ch, 6); draw(); }
        else if (e.key === 'Enter' && picking) pickAt(view.cx, view.cy);
        else return;
        e.preventDefault();
      });
      host.querySelector('.soya-ctl').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-zoom]');
        if (!b) return;
        if (b.dataset.zoom === 'fit') { view = P.fit(w, h, cw, ch, 6); draw(); } else zoom(b.dataset.zoom === 'in' ? 1.7 : 1 / 1.7);
      });
      const onResize = () => {
        if (!svg.isConnected) { window.removeEventListener('resize', onResize); return; }
        const was = base; measure();
        view = P.clamp({ ...view, s: view.s * (base / was) }, w, h, smin, smax); draw();
      };
      window.addEventListener('resize', onResize);

      measure();
      view = P.fit(w, h, cw, ch, 6);
      const target = mark || (opt.focus != null && pins[opt.focus]) || null;
      if (target) { const [x, y] = xy(target); view = P.clamp({ s: Math.max(base, Math.min(smax, base * 3, 2.5)), cx: x, cy: y }, w, h, smin, smax); }
      drawPins();
      apply();
    }
  }

  // 찾기 결과를 지도에 찍는다. 지도가 여럿이면 단추로 바꿔 본다. numbered = [{ no, shop }](가게마다 첫 번호)
  function resultMap(host, numbered) {
    const byMap = new Map();
    for (const it of numbered) { if (!byMap.has(it.shop.map)) byMap.set(it.shop.map, []); byMap.get(it.shop.map).push(it); }
    if (!byMap.size) { host.innerHTML = ''; return; }
    const ids = [...byMap.keys()];
    host.innerHTML = `${ids.length > 1 ? `<div class="dex-picks soya-mapchips"><span class="dex-picks-label">지도</span>${ids.map((id, i) => `<button type="button" class="pick" data-map="${int(id)}" aria-pressed="${i === 0}">${esc(mapName(id))} <small>${byMap.get(id).length}</small></button>`).join('')}</div>` : `<p class="hint soya-mapcap">${esc(mapName(ids[0]))}</p>`}<div class="soya-maphost"></div>`;
    const box = host.querySelector('.soya-maphost');
    const show = (id) => mapBox(box, id, byMap.get(id).map((it) => ({ x: it.shop.x, y: it.shop.y, no: it.no, label: it.shop.owner, id: it.shop.id })), { onPin: (p) => go(`/shop/${p.id}`), focus: byMap.get(id).length === 1 ? 0 : null });
    host.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-map]');
      if (!b) return;
      for (const o of host.querySelectorAll('button[data-map]')) o.setAttribute('aria-pressed', o === b ? 'true' : 'false');
      show(Number(b.dataset.map));
    });
    show(ids[0]);
  }
  // 물건 목록(값이 싼 순) + 지도. 가게마다 번호를 하나 붙여 목록과 핀을 맞춘다.
  function listings(box, list) {
    const now = nowSec();
    const rowsAll = P.order(list.filter((r) => S.kind === 'all' || r.kind === S.kind), now);
    if (!rowsAll.length) { box.innerHTML = '<p class="empty">적어 둔 가게가 아직 없습니다.</p>'; return; }
    const noOf = new Map();
    const numbered = [];
    for (const r of rowsAll) if (!noOf.has(r.shop.id)) { noOf.set(r.shop.id, noOf.size + 1); numbered.push({ no: noOf.size, shop: r.shop }); }
    const ctx = ctxOf();
    box.innerHTML = `<div class="soya-resmap"></div><ul class="soya-rows">${rowsAll.map((r) => H.row(r, noOf.get(r.shop.id), ctx)).join('')}</ul>
<p class="hint">팝니다는 값이 싼 순, 삽니다는 값이 비싼 순입니다. 앞의 번호는 지도의 핀 번호입니다.</p>`;
    resultMap(box.querySelector('.soya-resmap'), numbered);
  }

  // ── 첫 화면 ────────────────────────────────────────────────
  async function viewHome(el) {
    el.innerHTML = `${crumb([['소야 가게 명부']])}${head('소야 가게 명부', '어느 가게가 무엇을 얼마에 파는지, 어디에 있는지')}${flashBox()}
<form class="soya-find" id="soya-find" role="search" novalidate><label class="sr" for="soya-q">물건 이름</label>
<input class="big" id="soya-q" type="search" maxlength="30" autocomplete="off" enterkeyhint="search" placeholder="물건 이름 (초성도 됩니다)"><button class="btn" type="submit">찾기</button></form>
<ul class="soya-sug soya-sug-go" id="soya-sug" hidden></ul>
${serverLine()}
${S.write ? `<p class="soya-acts"><a class="btn" href="${link('/new')}">가게 등록</a><a class="btn ghost" href="${link('/log')}">최근 고친 기록</a></p>` : ''}
<h2 class="sec">가게가 있는 지도</h2><div id="soya-maps"><p class="loading">펼치는 중…</p></div>
<h2 class="sec">요즘 올라온 물건</h2><div id="soya-recent"><p class="loading">펼치는 중…</p></div>
${NOTE}`;
    const q = el.querySelector('#soya-q'), sug = el.querySelector('#soya-sug');
    q.addEventListener('input', () => fillSug(sug, q.value, 'go'));
    el.querySelector('#soya-find').addEventListener('submit', (e) => { e.preventDefault(); const t = q.value.trim(); if (t) go(`/find/${encodeURIComponent(t)}`); });
    const [shops, recent] = await Promise.all([api(`shops?${srv()}`).catch((e) => e), api(`search?${srv()}`).catch((e) => e)]);
    if (!el.isConnected) return;
    const mapsBox = el.querySelector('#soya-maps'), recBox = el.querySelector('#soya-recent');
    if (shops instanceof Error) mapsBox.innerHTML = `<p class="empty">${esc(failText(shops))}</p>`;
    else {
      const count = new Map();
      for (const s of shops.list) count.set(s.map, (count.get(s.map) || 0) + 1);
      mapsBox.innerHTML = count.size
        ? `<ul class="dex-list">${[...count].sort((a, b) => b[1] - a[1]).map(([id, n]) => `<li><a href="${link(`/map/${int(id)}`)}">${esc(mapName(id))}</a><span class="dex-num">가게 ${n}곳</span></li>`).join('')}</ul>`
        : `<p class="empty">아직 적어 둔 가게가 없습니다.${S.write ? ' 위의 “가게 등록”으로 처음 가게를 적어 보세요.' : ''}</p>`;
    }
    if (recent instanceof Error) recBox.innerHTML = `<p class="empty">${esc(failText(recent))}</p>`;
    else {
      const ctx = ctxOf();
      recBox.innerHTML = recent.list.length ? `<ul class="soya-rows soya-rows-plain">${recent.list.slice(0, 20).map((r, i) => H.row(r, i + 1, ctx)).join('')}</ul>` : '<p class="empty">아직 올라온 물건이 없습니다.</p>';
    }
  }

  // ── 찾기 결과 · 물건 화면 ──────────────────────────────────
  async function viewFind(el, term) {
    const t = String(term || '').trim().slice(0, 30);
    el.innerHTML = `${crumb([['소야 가게 명부', home()], ['찾기']])}${head(`“${esc(t)}” 찾기`, '이름에 이 글자가 든 물건')}${flashBox()}${kindSeg()}<div id="soya-out"><p class="loading">찾는 중…</p></div>${NOTE}`;
    const out = el.querySelector('#soya-out');
    let data;
    try { data = await api(`search?q=${encodeURIComponent(t)}&${srv()}`); } catch (e) { if (el.isConnected) out.innerHTML = `<p class="empty">${esc(failText(e))}</p>`; return; }
    if (!el.isConnected) return;
    const show = () => listings(out, data.list);
    el.addEventListener('change', (e) => { if (e.target.name === 'soya-kind') { S.kind = e.target.value; show(); } });
    show();
  }
  async function viewItem(el, ref) {
    const raw = String(ref || '');
    const isId = /^(eq|it)_[0-9]{1,12}$/.test(raw);
    const free = raw.startsWith('~') ? raw.slice(1).trim().slice(0, P.LIMIT.name) : '';
    if (!isId && !free) { viewMissing(el); return; }
    const known = isId ? S.cat.items.get(raw) : null;
    const name = known ? known.n : isId ? raw : free;
    el.innerHTML = `${crumb([['소야 가게 명부', home()], [name]])}${head(esc(name), '이 물건을 팔거나 사는 가게와 시세 흐름')}${flashBox()}${kindSeg()}
<div id="soya-out"><p class="loading">찾는 중…</p></div>
<h2 class="sec">시세 흐름</h2><div id="soya-price"><p class="loading">펼치는 중…</p></div>
${S.nb && known ? `<p class="dex-note"><a href="#/codex/item/${encodeURIComponent(raw)}">도감에서 이 물건 보기</a></p>` : ''}${NOTE}`;
    const out = el.querySelector('#soya-out'), priceBox = el.querySelector('#soya-price');
    const item = encodeURIComponent(isId ? raw : free);
    const [found, prices] = await Promise.all([api(`search?item=${item}&${srv()}`).catch((e) => e), api(`prices?item=${item}&${srv()}`).catch((e) => e)]);
    if (!el.isConnected) return;
    const show = () => {
      if (found instanceof Error) out.innerHTML = `<p class="empty">${esc(failText(found))}</p>`; else listings(out, found.list);
      if (prices instanceof Error) { priceBox.innerHTML = `<p class="empty">${esc(failText(prices))}</p>`; return; }
      const list = prices.list.filter((p) => S.kind === 'all' || p.kind === S.kind);
      const now = nowSec();
      priceBox.innerHTML = (list.length >= 2 ? H.chart(list) : `<p class="empty">${list.length ? '값이 한 번만 적혀 있습니다. 두 번 넘게 적히면 흐름이 그려집니다.' : '적힌 값이 아직 없습니다.'}</p>`)
        + (list.length ? `<ul class="dex-list soya-plist">${list.slice(-12).reverse().map((p) => `<li><span class="soya-dotkey soya-dotkey-${p.kind === 'buy' ? 'buy' : 'sell'}" aria-hidden="true"></span><a href="${link(`/shop/${int(p.shop)}`)}">${esc(p.owner)}</a><span>${esc(P.kindName(p.kind))} · ${esc(P.ago(p.at, now))}</span><span class="dex-num">${P.price(p.price)}</span></li>`).join('')}</ul>
<p class="hint">값을 올리거나 고칠 때마다 한 줄씩 쌓입니다. 실제로 그 값에 팔렸다는 뜻은 아닙니다. 실선은 팝니다, 점선은 삽니다.</p>` : '');
    };
    el.addEventListener('change', (e) => { if (e.target.name === 'soya-kind') { S.kind = e.target.value; show(); } });
    show();
  }

  // ── 지도별 가게 ────────────────────────────────────────────
  async function viewMap(el, idText) {
    const id = Number(idText);
    if (!S.cat.maps.has(id)) { viewMissing(el); return; }
    el.innerHTML = `${crumb([['소야 가게 명부', home()], [mapName(id)]])}${head(esc(mapName(id)), '이 지도에 선 소야 가게')}${flashBox()}
<div id="soya-mapbox"></div><div id="soya-out"><p class="loading">펼치는 중…</p></div>
${S.write ? `<p class="soya-acts"><a class="btn" href="${link(`/new/${id}`)}">이 지도에 가게 등록</a></p>` : ''}
${S.nb ? `<p class="dex-note"><a href="#/x/atlas/map/${id}">세계 지도에서 이 지도 보기</a></p>` : ''}${NOTE}`;
    let data;
    const out = el.querySelector('#soya-out');
    try { data = await api(`shops?map=${id}&${srv()}`); } catch (e) { if (el.isConnected) out.innerHTML = `<p class="empty">${esc(failText(e))}</p>`; return; }
    if (!el.isConnected) return;
    const ctx = ctxOf();
    mapBox(el.querySelector('#soya-mapbox'), id, data.list.map((s, i) => ({ x: s.x, y: s.y, no: i + 1, label: s.owner, id: s.id })), { onPin: (p) => go(`/shop/${p.id}`) });
    out.innerHTML = data.list.length ? `<ul class="soya-rows">${data.list.map((s, i) => H.shop(s, i + 1, ctx)).join('')}</ul>` : '<p class="empty">이 지도에는 적어 둔 가게가 아직 없습니다.</p>';
  }

  // ── 가게 상세 ──────────────────────────────────────────────
  async function viewShop(el, idText) {
    const id = Number(idText);
    if (!Number.isInteger(id) || id < 1) { viewMissing(el); return; }
    let data, hist = null;
    try {
      [data, hist] = await Promise.all([api(`shop/${id}`), S.write ? api(`shop/${id}/history`).catch(() => null) : null]);
    } catch (e) {
      if (el.isConnected) el.innerHTML = `${crumb([['소야 가게 명부', home()], ['가게']])}${flashBox()}<p class="empty">${esc(failText(e))}</p><p class="soya-acts"><a class="btn" href="${home()}">가게 명부로</a></p>`;
      return;
    }
    if (!el.isConnected) return;
    const s = data.shop, now = nowSec(), ctx = ctxOf();
    const f = P.fresh(s.seen, now);
    const sell = data.goods.filter((g) => g.kind === 'sell'), buy = data.goods.filter((g) => g.kind === 'buy');
    const block = (title, list) => `<h2 class="sec">${title} <small>${list.length}가지</small></h2>${list.length ? `<ul class="soya-goods">${list.map((g) => H.goods(g, ctx)).join('')}</ul>` : '<p class="empty">적어 둔 물건이 없습니다.</p>'}`;
    const gone = Boolean(s.deleted);
    el.innerHTML = `${crumb([['소야 가게 명부', home()], [mapName(s.map), link(`/map/${int(s.map)}`)], [`${s.owner}의 가게`]])}
${head(`${esc(s.owner)}의 가게`, `${esc(s.server)} · ${esc(mapName(s.map))}`)}${flashBox()}
${gone ? '<p class="empty soya-gone">지워진 가게입니다. 아래 고친 기록에서 되돌릴 수 있습니다.</p>' : ''}
<div class="soya-seenbox soya-f${f}"><p>${H.seen(s.seen, now)}${S.write && s.seenBy ? ` <small>${esc(s.seenBy)}</small>` : ''}</p>
${f === 2 ? `<p class="hint">확인한 지 ${P.OLD_DAYS}일이 넘었습니다. 가게가 없어졌거나 물건이 바뀌었을 수 있습니다.</p>` : f === 1 ? '<p class="hint">확인한 지 며칠 지났습니다. 값이 바뀌었을 수 있습니다.</p>' : ''}
${S.write && !gone ? '<button type="button" class="btn" data-act="seen">아직 있어요</button>' : ''}</div>
${s.memo ? `<p class="soya-memo"><b>자리 메모</b> ${esc(s.memo)}</p>` : ''}
<div id="soya-mapbox"></div>
<p class="hint">${esc(P.posText(s.x, s.y))} — 그림 위에 손으로 찍은 자리입니다.</p>
${block('팝니다', sell)}${block('삽니다', buy)}
${S.write && !gone ? `<details class="calc-details soya-add"><summary>물건 추가</summary><form id="soya-add" novalidate>${goodsRowHtml(1)}<button class="btn" type="submit">이 물건 올리기</button></form></details>
${nickField()}
<p class="soya-acts"><a class="btn ghost" href="${link(`/edit/${id}`)}">가게 고치기(자리 · 메모)</a><button type="button" class="btn ghost" data-act="shop-del">가게 지우기</button></p>` : ''}
${S.write && gone ? nickField() : ''}
${S.write ? `<h2 class="sec">고친 기록</h2>${hist && hist.list.length ? `<ul class="soya-hist">${hist.list.map((h) => H.history(h, ctx)).join('')}</ul><p class="hint">가장 마지막 기록부터 되돌릴 수 있습니다. 되돌린 것도 기록으로 남습니다.</p>` : '<p class="empty">기록을 받지 못했습니다.</p>'}` : ''}
${NOTE}`;
    mapBox(el.querySelector('#soya-mapbox'), s.map, [{ x: s.x, y: s.y, label: s.owner }], { focus: 0 });
    if (!S.write) return;
    wireInputs(el);
    const again = () => { if (el.isConnected) S.again(); };
    const send = async (path, body, okText) => {
      const nick = getNick(el);
      if (!nick) return;
      try {
        const r = await api(path, { ...body, nick });
        S.flash = { text: okText, undo: r.history != null && !r.same ? r.history : null };
        return r;
      } catch (e) { flash(el, { text: failText(e), err: true }); return null; }
    };
    const add = el.querySelector('#soya-add');
    if (add) add.addEventListener('submit', async (e) => {
      e.preventDefault();
      let g;
      try { g = readRow(add.querySelector('[data-row]'), true); } catch (err) { flash(el, { text: err.message, err: true }); return; }
      if (!g) { flash(el, { text: '물건 이름과 값을 적어 주세요.', err: true }); return; }
      if (await send(`shop/${id}/goods`, g, '물건을 올렸습니다.')) again();
    });
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b || !el.contains(b)) return;
      const act = b.dataset.act;
      if (act === 'seen') { if (await send(`shop/${id}/seen`, {}, '확인 시각을 지금으로 고쳤습니다.')) again(); }
      else if (act === 'shop-del') { const r = await send(`shop/${id}/delete`, {}, '가게를 지웠습니다.'); if (r) go(''); }
      else if (act === 'g-del') { if (await send(`goods/${int(b.dataset.id)}/delete`, {}, '물건을 지웠습니다.')) again(); }
      else if (act === 'g-edit') {
        const li = b.closest('.soya-g');
        const g = data.goods.find((x) => x.id === Number(b.dataset.id));
        if (!li || !g || li.querySelector('.soya-gedit')) return;
        li.insertAdjacentHTML('beforeend', `<div class="soya-gedit" data-row><input class="big soya-g-price" inputmode="numeric" autocomplete="off" aria-label="${esc(g.name)} 값" maxlength="20" value="${int(g.price)}">
<input class="big soya-g-qty" inputmode="numeric" autocomplete="off" aria-label="수량" placeholder="수량(몰라도 됨)" maxlength="6" value="${g.qty != null ? int(g.qty) : ''}">
<button type="button" class="btn" data-act="g-save" data-id="${int(g.id)}">저장</button><button type="button" class="pick" data-act="g-cancel">그만두기</button><p class="hint soya-g-read" aria-live="polite"></p></div>`);
        const input = li.querySelector('.soya-g-price'); input.focus(); input.select();
      } else if (act === 'g-cancel') { const box = b.closest('.soya-gedit'); if (box) box.remove(); }
      else if (act === 'g-save') {
        let g;
        try { g = readRow(b.closest('.soya-gedit'), false); } catch (err) { flash(el, { text: err.message, err: true }); return; }
        if (await send(`goods/${int(b.dataset.id)}`, g, '값을 고쳤습니다.')) again();
      } else if (act === 'undo') { if (await send('undo', { id: int(b.dataset.id) }, '되돌렸습니다.')) again(); }
    });
  }

  // ── 가게 등록 · 고치기 ─────────────────────────────────────
  async function viewForm(el, mode, arg) {
    if (!S.write) { viewMissing(el); return; }
    let cur = null;
    if (mode === 'edit') {
      try { cur = (await api(`shop/${int(arg)}`)).shop; } catch (e) { if (el.isConnected) el.innerHTML = `${crumb([['소야 가게 명부', home()], ['가게 고치기']])}<p class="empty">${esc(failText(e))}</p>`; return; }
      if (!el.isConnected) return;
    }
    const F = cur ? { map: cur.map, x: cur.x, y: cur.y } : { map: S.cat.maps.has(Number(arg)) ? Number(arg) : null, x: null, y: null };
    const groups = new Map();
    for (const [id, m] of S.cat.maps) { if (!groups.has(m.r)) groups.set(m.r, []); groups.get(m.r).push([id, m.n]); }
    const mapOpts = [...groups].map(([r, list]) => `<optgroup label="${esc(r)}">${list.sort((a, b) => a[1].localeCompare(b[1], 'ko')).map(([id, n]) => `<option value="${int(id)}"${id === F.map ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`).join('');
    const title = cur ? '가게 고치기' : '가게 등록';
    el.innerHTML = `${crumb([['소야 가게 명부', home()], ...(cur ? [[`${cur.owner}의 가게`, link(`/shop/${int(cur.id)}`)]] : []), [title]])}${head(title, '지도를 고르고, 그림을 확대해 가게 자리를 눌러 찍습니다')}${flashBox()}
<form class="calc soya-form" id="soya-form" novalidate>
<div class="field"><label for="soya-f-server">서버</label><input class="big" id="soya-f-server" maxlength="${P.LIMIT.server}" autocomplete="off" list="soya-servers" value="${esc(cur ? cur.server : curServer())}"><datalist id="soya-servers">${S.conf.servers.map((s) => `<option value="${esc(s)}">`).join('')}</datalist></div>
<div class="field"><label for="soya-f-map">1. 가게가 있는 지도</label><select class="big" id="soya-f-map"><option value="">지도 고르기</option>${mapOpts}</select></div>
<div class="field"><span class="soya-label">2. 가게 자리 찍기</span><div id="soya-f-mapbox"><p class="empty">지도를 먼저 골라 주세요.</p></div>
<p class="hint" id="soya-f-pos" aria-live="polite">두 손가락으로 벌려 확대한 뒤, 가게가 선 자리를 한 번 눌러 주세요. 다시 누르면 옮겨집니다.</p></div>
<div class="field"><label for="soya-f-owner">3. 가게 주인 닉네임</label><input class="big" id="soya-f-owner" maxlength="${P.LIMIT.nick}" autocomplete="off" value="${esc(cur ? cur.owner : '')}" placeholder="가게 이름표에 보이는 닉네임"></div>
<div class="field"><label for="soya-f-memo">자리 메모 <small>한 줄</small></label><input class="big" id="soya-f-memo" maxlength="${P.LIMIT.memo}" autocomplete="off" value="${esc(cur ? cur.memo : '')}" placeholder="예: 대장간 왼쪽"></div>
${cur ? '' : `<div class="field"><span class="soya-label">4. 물건 <small>나중에 더 넣을 수 있습니다</small></span><div id="soya-f-goods">${goodsRowHtml(1)}</div><button type="button" class="pick" data-act="row-add">물건 줄 추가</button></div>`}
${nickField()}
<button class="btn soya-submit" type="submit">${cur ? '고친 내용 저장' : '가게 등록'}</button>
</form>
<p class="hint">체험판에서는 등록한 가게와 물건이 이 기기에만 저장됩니다. 실제 명부에서는 누구나 보는 조회 화면에 그대로 보이니, 닉네임 말고 다른 개인 정보는 적지 않습니다.</p>`;
    wireInputs(el);
    const posText = el.querySelector('#soya-f-pos');
    const showMap = () => {
      const host = el.querySelector('#soya-f-mapbox');
      if (F.map == null) { host.innerHTML = '<p class="empty">지도를 먼저 골라 주세요.</p>'; return; }
      mapBox(host, F.map, [], { pick: F.x != null ? { x: F.x, y: F.y } : true, onPick: (x, y) => { F.x = x; F.y = y; posText.textContent = `찍은 자리: ${P.posText(x, y)}. 다시 누르면 옮겨집니다.`; } });
    };
    el.querySelector('#soya-f-map').addEventListener('change', (e) => {
      F.map = e.target.value === '' ? null : Number(e.target.value); F.x = null; F.y = null;
      posText.textContent = '두 손가락으로 벌려 확대한 뒤, 가게가 선 자리를 한 번 눌러 주세요. 다시 누르면 옮겨집니다.';
      showMap();
    });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b || !el.contains(b)) return;
      const box = el.querySelector('#soya-f-goods');
      if (b.dataset.act === 'row-add' && box) {
        if (box.querySelectorAll('[data-row]').length >= 30) { flash(el, { text: '한 번에 30줄까지 넣을 수 있습니다. 나머지는 등록한 뒤 가게 화면에서 넣어 주세요.', err: true }); return; }
        box.insertAdjacentHTML('beforeend', goodsRowHtml(box.querySelectorAll('[data-row]').length + 1));
        box.lastElementChild.querySelector('.soya-g-name').focus();
      } else if (b.dataset.act === 'row-del' && box) {
        const row = b.closest('[data-row]');
        if (box.querySelectorAll('[data-row]').length > 1) row.remove(); else for (const i of row.querySelectorAll('input')) i.value = '';
      }
    });
    let busy = false;
    el.querySelector('#soya-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      const val = (sel) => el.querySelector(sel).value.trim();
      const fail = (text, sel) => { flash(el, { text, err: true }); if (sel) el.querySelector(sel).focus(); };
      const body = { server: val('#soya-f-server'), owner: val('#soya-f-owner'), memo: val('#soya-f-memo'), map: F.map, x: F.x, y: F.y };
      if (!body.server) return fail('서버 이름을 적어 주세요.', '#soya-f-server');
      if (body.map == null) return fail('가게가 있는 지도를 골라 주세요.', '#soya-f-map');
      if (body.x == null) return fail('지도 그림에서 가게 자리를 눌러 찍어 주세요.');
      if (!body.owner) return fail('가게 주인 닉네임을 적어 주세요.', '#soya-f-owner');
      if (!cur) {
        body.goods = [];
        try { for (const row of el.querySelectorAll('#soya-f-goods [data-row]')) { const g = readRow(row, true); if (g) body.goods.push(g); } } catch (err) { return fail(err.message); }
      }
      const nick = getNick(el);
      if (!nick) return undefined;
      busy = true;
      try {
        const r = await api(cur ? `shop/${int(cur.id)}` : 'shop', { ...body, nick });
        store.set('server', body.server); S.conf = null;
        S.flash = { text: cur ? '가게를 고쳤습니다.' : '가게를 등록했습니다.', undo: cur && r.history != null ? r.history : null };
        go(`/shop/${int(r.id)}`);
      } catch (err) {
        busy = false;
        if (err.status === 409 && err.data && err.data.shop) { flash(el, { text: `${err.message}.`, err: true }); el.querySelector('#soya-flash').insertAdjacentHTML('beforeend', ` <a href="${link(`/shop/${int(err.data.shop)}`)}">그 가게 열기</a>`); } else flash(el, { text: failText(err), err: true });
      }
      return undefined;
    });
    showMap();
  }

  // ── 최근 고친 기록(수첩에서만) ─────────────────────────────
  async function viewLog(el) {
    if (!S.write) { viewMissing(el); return; }
    el.innerHTML = `${crumb([['소야 가게 명부', home()], ['최근 고친 기록']])}${head('최근 고친 기록', '실수로 고치거나 지운 것을 여기서 되돌립니다')}${flashBox()}${nickField()}<div id="soya-out"><p class="loading">펼치는 중…</p></div>`;
    const out = el.querySelector('#soya-out');
    let data;
    try { data = await api('recent'); } catch (e) { if (el.isConnected) out.innerHTML = `<p class="empty">${esc(failText(e))}</p>`; return; }
    if (!el.isConnected) return;
    const ctx = ctxOf({ showShop: true });
    out.innerHTML = data.list.length ? `<ul class="soya-hist">${data.list.map((h) => H.history(h, ctx)).join('')}</ul><p class="hint">가게(물건)마다 가장 마지막 기록만 되돌릴 수 있습니다.</p>` : '<p class="empty">아직 기록이 없습니다.</p>';
    wireInputs(el);
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-act="undo"]');
      if (!b || !el.contains(b)) return;
      const nick = getNick(el);
      if (!nick) return;
      try { await api('undo', { id: int(b.dataset.id), nick }); S.flash = { text: '되돌렸습니다.' }; if (el.isConnected) S.again(); } catch (err) { flash(el, { text: failText(err), err: true }); }
    });
  }
  function viewMissing(el) {
    el.innerHTML = `${crumb([['소야 가게 명부', home()], ['없는 쪽']])}<p class="empty">이 쪽은 가게 명부에 없습니다.</p><p class="soya-acts"><a class="btn" href="${home()}">가게 명부로</a></p>`;
  }

  // 들머리. parts = ['x', 'soya', …], opt = { write: 고칠 수 있는지, base: 주소 앞머리, nb: 수첩 안인지 }
  // 그릴 때마다 새 칸(view)을 만들어 갈아 끼운다 — 앞서 건 이벤트가 겹치지 않고, 늦게 온 응답이 새 화면을 덮지 않는다.
  async function mount(host, parts, opt) {
    opt = opt || {};
    S.write = opt.write !== false; S.base = opt.base || '#/x/soya'; S.nb = opt.nb !== false;
    const el = document.createElement('div');
    el.className = 'soya-view';
    el.innerHTML = '<p class="loading">펼치는 중…</p>';
    const keepY = opt.keepScroll ? window.scrollY : null;
    host.replaceChildren(el);
    S.again = async () => { await mount(host, parts, { ...opt, keepScroll: true }); };
    await ensureCss();
    try { await loadCat(); } catch {
      if (el.isConnected) el.innerHTML = S.nb ? '<p class="empty">이 기능은 입장 코드가 있는 수첩에서만 볼 수 있습니다.</p>' : '<p class="empty">자료를 받지 못했습니다. 잠시 뒤에 새로 고쳐 주세요.</p>';
      return;
    }
    try { await loadConf(); } catch (e) {
      if (el.isConnected) el.innerHTML = `${crumb([['소야 가게 명부']])}${head('소야 가게 명부', '어느 가게가 무엇을 얼마에 파는지')}<p class="empty">${esc(failText(e))}</p>`;
      return;
    }
    if (!el.isConnected) return;
    // 서버 고르기 · 되돌리기 단추(알림 띠)는 어느 화면에서나
    el.addEventListener('change', (e) => { if (e.target.id === 'soya-server') { store.set('server', e.target.value); S.again(); } });
    const sub = parts[2];
    if (!sub) await viewHome(el);
    else if (sub === 'find' && parts[3]) await viewFind(el, parts.slice(3).join('/'));
    else if (sub === 'item' && parts[3]) await viewItem(el, parts.slice(3).join('/'));
    else if (sub === 'map' && parts[3]) await viewMap(el, parts[3]);
    else if (sub === 'shop' && parts[3]) await viewShop(el, parts[3]);
    else if (sub === 'new') await viewForm(el, 'new', parts[3]);
    else if (sub === 'edit' && parts[3]) await viewForm(el, 'edit', parts[3]);
    else if (sub === 'log') await viewLog(el);
    else viewMissing(el);
    if (keepY != null && el.isConnected) window.scrollTo(0, keepY);
    // 가게를 지운 뒤 첫 화면에 뜨는 "되돌리기"
    if (S.write && sub !== 'shop' && sub !== 'log' && el.isConnected) {
      el.addEventListener('click', async (e) => {
        const b = e.target.closest('#soya-flash button[data-act="undo"]');
        if (!b) return;
        const nick = store.get('nick', '');
        if (!nick) { flash(el, { text: '내 게임 닉네임을 먼저 적어 주세요(가게 화면에서 적을 수 있습니다).', err: true }); return; }
        try { const r = await api('undo', { id: int(b.dataset.id), nick }); S.flash = { text: '되돌렸습니다.' }; go(`/shop/${int(r.shop)}`); } catch (err) { flash(el, { text: failText(err), err: true }); }
      });
    }
  }

  root.EwSoya = { mount, P };
  if (window.EwMd) {                                        // 수첩 안에서만 등록(공개 조회 화면에는 EwMd 가 없다)
    (window.EwX = window.EwX || []).push({
      id: 'soya',
      title: '소야 가게 명부',
      home: { name: '소야 가게 명부', desc: '어느 가게가 무엇을 얼마에 · 어디에 있는지', cat: 'cat-world', href: '#/x/soya', icon: ICON },
      needsData: true,
      match(parts) { return parts[0] === 'x' && parts[1] === 'soya'; },
      async render(el, parts) { await mount(el, parts, { write: true, base: '#/x/soya', nb: true }); },
    });
  }
})(typeof self !== 'undefined' ? self : this);
