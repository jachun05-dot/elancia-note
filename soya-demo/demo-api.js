// 소야 가게 명부 — 체험판 저장소. 서버가 없으므로 /api/soya/* 요청을 브라우저 안에서 받아 처리한다.
// 응답 꼴 · 검사 규칙 · 상태 코드는 실제 서버(명부 API)와 같게 맞췄다. 저장은 이 기기의 localStorage(키 앞머리 ew.soya.demo.)뿐이다.
//   읽기: GET config · search · shops · shop/<id> · prices · shop/<id>/history · recent
//   쓰기: POST shop · shop/<id> · shop/<id>/delete · shop/<id>/seen · shop/<id>/goods · goods/<id> · goods/<id>/delete · undo
// 체험판이 실제와 다른 점: 언제나 입장한 것으로 친다(member:true) · 쓰기 횟수 제한과 "같은 사이트에서 온 요청인지" 검사가 없다 · 처음 열면 보기용 가게를 넣어 둔다.
// 브라우저에서는 window.fetch 를 감싸고(window.EwSoyaDemo), Node 에서는 require 해서 create() 로 검사한다.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.EwSoyaDemo = api; api.install(root); }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PREFIX = 'ew.soya.demo.';
  const DB_KEY = `${PREFIX}db`;
  const SOYA = {
    DEFAULT_SERVER: '다뉴2', NICK_MAX: 20, MEMO_MAX: 80, SERVER_MAX: 12, NAME_MAX: 40, PRICE_MAX: 99999999999, QTY_MAX: 99999,
    GOODS_PER_SHOP: 60, GOODS_PER_REQUEST: 30, BODY_MAX: 16384, QUERY_MAX: 30,
  };
  const ITEM_ID = /^(eq|it)_[0-9]{1,12}$/;
  const JUNK = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

  class Bad extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }
  const bad = (status, message, extra) => { throw new Bad(status, message, extra); };

  // ── 입력 다듬기·검사 ─────────────────────────────────────────
  function cleanText(v) {
    if (typeof v !== 'string') return null;
    if (v.length > 2000) return null;
    return v.normalize('NFC').replace(JUNK, '').replace(/\s+/g, ' ').trim();
  }
  const nameKey = (s) => String(s).normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  const len = (s) => [...s].length;
  function text(v, label, min, max) {
    const s = cleanText(v);
    if (s == null) bad(400, `${label}: 글자로 넣어 주세요`);
    if (len(s) < min) bad(400, `${label}: 비어 있습니다`);
    if (len(s) > max) bad(400, `${label}: ${max}자까지 넣을 수 있습니다`);
    return s;
  }
  function int(v, label, lo, hi) {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) bad(400, `${label}: ${lo}~${hi} 사이의 정수여야 합니다`);
    return v;
  }
  function kindOf(v) {
    if (v !== 'sell' && v !== 'buy') bad(400, '종류: 팝니다(sell) 또는 삽니다(buy) 여야 합니다');
    return v;
  }
  function goodsInput(g, cat) {
    if (!g || typeof g !== 'object' || Array.isArray(g)) bad(400, '물건: 형식이 맞지 않습니다');
    const kind = kindOf(g.kind);
    let itemId = null;
    let name;
    if (g.item != null && g.item !== '') {
      if (typeof g.item !== 'string' || !ITEM_ID.test(g.item)) bad(400, '물건: 도감 번호 형식이 맞지 않습니다');
      if (cat && !cat.items.has(g.item)) bad(400, '물건: 도감에 없는 번호입니다');
      itemId = g.item;
      name = cat ? cat.items.get(g.item) : text(g.name, '물건 이름', 1, SOYA.NAME_MAX);
    } else {
      name = text(g.name, '물건 이름', 1, SOYA.NAME_MAX);
      const hit = cat && cat.byKey.get(nameKey(name));
      if (hit) { itemId = hit; name = cat.items.get(hit); }
    }
    const key = nameKey(name);
    if (!key) bad(400, '물건 이름: 비어 있습니다');
    return {
      kind, item_id: itemId, item_key: itemId ? `i:${itemId}` : `n:${key}`, name, name_key: key,
      price: int(g.price, '값', 1, SOYA.PRICE_MAX),
      qty: g.qty == null || g.qty === '' ? null : int(g.qty, '수량', 1, SOYA.QTY_MAX),
    };
  }
  function shopInput(b, cat) {
    const map = int(b.map, '지도', 0, 99999);
    if (cat && !cat.maps.has(map)) bad(400, '지도: 도감에 없는 지도입니다');
    return {
      server: text(b.server, '서버', 1, SOYA.SERVER_MAX),
      owner: text(b.owner, '가게 주인 닉네임', 1, SOYA.NICK_MAX),
      map,
      x: int(b.x, '자리(가로)', 0, 10000),
      y: int(b.y, '자리(세로)', 0, 10000),
      memo: text(b.memo == null ? '' : b.memo, '메모', 0, SOYA.MEMO_MAX),
    };
  }
  function itemKeyOf(raw, cat) {
    const s = cleanText(raw);
    if (!s || len(s) > SOYA.NAME_MAX) return null;
    if (ITEM_ID.test(s)) return `i:${s}`;
    const key = nameKey(s);
    if (!key) return null;
    const hit = cat && cat.byKey.get(key);
    return hit ? `i:${hit}` : `n:${key}`;
  }
  function buildCatalog(d) {
    const items = new Map();
    const byKey = new Map();
    const twice = new Set();
    for (const [id, name] of d.I) {
      items.set(id, name);
      const k = nameKey(name);
      if (byKey.has(k)) twice.add(k); else byKey.set(k, id);
    }
    for (const k of twice) byKey.delete(k);
    return { items, byKey, maps: new Set(d.M.map((m) => m[0])) };
  }

  const shopSnap = (s) => (s ? { server: s.server, owner: s.owner, map: s.map, x: s.x, y: s.y, memo: s.memo, deleted: s.deleted_at ? 1 : 0 } : null);
  const goodsSnap = (g) => (g ? { kind: g.kind, item_id: g.item_id, item_key: g.item_key, name: g.name, name_key: g.name_key, price: g.price, qty: g.qty, deleted: g.deleted_at ? 1 : 0 } : null);
  const sameSnap = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const goodsOut = (g) => ({ id: g.id, kind: g.kind, item: g.item_id || null, name: g.name, price: g.price, qty: g.qty == null ? null : g.qty, at: g.updated_at });
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const emptyDb = () => ({ v: 1, seq: { shop: 0, goods: 0, history: 0, price: 0 }, shops: [], goods: [], history: [], prices: [] });

  // opt = { storage: {getItem,setItem,removeItem,key,length}, catalog: async () => x-soya.json 내용 | null, now: () => 초, seed: false 면 보기용 가게 없이 }
  function create(opt) {
    opt = opt || {};
    const mem = new Map();
    const memStore = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: (k) => { mem.delete(k); } };
    let storage = opt.storage || memStore;
    const realNow = opt.now || (() => Math.floor(Date.now() / 1000));
    let clock = null;                                           // 보기용 가게를 넣을 때만 시각을 옛날로 돌린다
    const nowSec = () => (clock == null ? realNow() : clock);
    let db = null;
    let cat = null;
    let catTried = false;

    async function loadCatalog() {
      if (cat || catTried) return cat;
      catTried = true;
      try { const d = opt.catalog ? await opt.catalog() : null; if (d && d.I && d.M) cat = buildCatalog(d); } catch { cat = null; }
      if (!cat) catTried = false;                                // 못 읽었으면 다음에 다시(그동안은 형식 검사만)
      return cat;
    }
    function read() {
      try { const t = storage.getItem(DB_KEY); if (t) { const d = JSON.parse(t); if (d && d.v === 1 && Array.isArray(d.shops)) return d; } } catch { /* 아래에서 새로 만든다 */ }
      return null;
    }
    function save() {
      const t = JSON.stringify(db);
      try { storage.setItem(DB_KEY, t); } catch { storage = memStore; memStore.setItem(DB_KEY, t); }   // 저장을 못 하는 브라우저(사생활 보호 창 등)면 이 화면이 열려 있는 동안만
    }
    async function ready() {
      db = read();
      if (db) return;
      db = emptyDb();
      if (opt.seed !== false) { try { seed(await loadCatalog()); } catch { db = emptyDb(); } finally { clock = null; } }
      save();
    }

    // ── 저장소 도우미 ──
    const shopById = (id) => db.shops.find((s) => s.id === id) || null;
    const goodsById = (id) => db.goods.find((g) => g.id === id) || null;
    function addHistory(at, who, act, shopId, goodsId, prev, next) {
      const h = { id: ++db.seq.history, at, who, act, shop_id: shopId, goods_id: goodsId == null ? null : goodsId, prev: prev == null ? null : JSON.stringify(prev), next: next == null ? null : JSON.stringify(next), undone_at: null };
      db.history.push(h);
      return h.id;
    }
    function addPrice(g, price, at, historyId) {
      db.prices.push({ id: ++db.seq.price, goods_id: g.id, shop_id: g.shop_id, kind: g.kind, item_key: g.item_key, price, at, history_id: historyId });
    }
    function addGoodsRow(shopId, g, nick, at) {
      const row = { id: ++db.seq.goods, shop_id: shopId, kind: g.kind, item_id: g.item_id, item_key: g.item_key, name: g.name, name_key: g.name_key, price: g.price, qty: g.qty, created_at: at, updated_at: at, updated_by: nick, deleted_at: null };
      db.goods.push(row);
      const hid = addHistory(at, nick, 'goods.add', shopId, row.id, null, goodsSnap(g));
      addPrice(row, row.price, at, hid);
      return row.id;
    }
    const touchShop = (s, nick, at) => { s.seen_at = at; s.seen_by = nick; };
    function shopOut(s, full) {
      const o = { id: s.id, server: s.server, owner: s.owner, map: s.map, x: s.x, y: s.y, memo: s.memo, seen: s.seen_at, created: s.created_at, updated: s.updated_at };
      if (!full) { o.n = db.goods.filter((g) => g.shop_id === s.id && !g.deleted_at).length; return o; }
      if (s.seen_by != null) o.seenBy = s.seen_by;
      if (s.updated_by != null) o.updatedBy = s.updated_by;
      if (s.deleted_at) o.deleted = s.deleted_at;
      return o;
    }
    function loadShop(id, withDeleted) {
      const s = shopById(id);
      if (!s || (s.deleted_at && !withDeleted)) bad(404, '없는 가게입니다(지워졌을 수 있습니다)');
      return s;
    }
    function loadGoodsLive(id) {
      const g = goodsById(id);
      const s = g && shopById(g.shop_id);
      if (!g || g.deleted_at || !s || s.deleted_at) bad(404, '없는 물건입니다(지워졌을 수 있습니다)');
      return g;
    }

    // ── 읽기 ──
    function getConfig() {
      const count = new Map();
      for (const s of db.shops) if (!s.deleted_at) count.set(s.server, (count.get(s.server) || 0) + 1);
      const list = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map((r) => r[0]);
      return { server: SOYA.DEFAULT_SERVER, servers: [...new Set([SOYA.DEFAULT_SERVER, ...list])], member: true };
    }
    function serverParam(q) {
      const s = cleanText(q.get('server') || '');
      return s && len(s) <= SOYA.SERVER_MAX ? s : '';
    }
    function search(q) {
      let list = [];
      for (const g of db.goods) { if (g.deleted_at) continue; const s = shopById(g.shop_id); if (s && !s.deleted_at) list.push({ g, s }); }
      const server = serverParam(q);
      if (server) list = list.filter((r) => r.s.server === server);
      const kind = q.get('kind');
      if (kind === 'sell' || kind === 'buy') list = list.filter((r) => r.g.kind === kind);
      const item = q.get('item');
      const term = cleanText(q.get('q') || '') || '';
      const byPrice = (a, b) => cmp(b.g.kind, a.g.kind) || (a.g.kind === 'sell' ? a.g.price - b.g.price : b.g.price - a.g.price) || b.s.seen_at - a.s.seen_at || a.g.id - b.g.id;
      let order = byPrice;
      let limit = 200;
      if (item) {
        const key = itemKeyOf(item, cat);
        if (!key) bad(400, '물건: 형식이 맞지 않습니다');
        list = list.filter((r) => r.g.item_key === key);
      } else if (term) {
        if (len(term) > SOYA.QUERY_MAX) bad(400, `검색어는 ${SOYA.QUERY_MAX}자까지 넣을 수 있습니다`);
        const key = nameKey(term);
        if (!key) bad(400, '검색어가 비어 있습니다');
        list = list.filter((r) => r.g.name_key.includes(key));
      } else { order = (a, b) => b.g.updated_at - a.g.updated_at || b.g.id - a.g.id; limit = 60; }
      return {
        list: list.sort(order).slice(0, limit).map(({ g, s }) => ({
          id: g.id, kind: g.kind, item: g.item_id || null, name: g.name, price: g.price, qty: g.qty == null ? null : g.qty, at: g.updated_at,
          shop: { id: s.id, server: s.server, owner: s.owner, map: s.map, x: s.x, y: s.y, memo: s.memo, seen: s.seen_at },
        })),
      };
    }
    function listShops(q) {
      let list = db.shops.filter((s) => !s.deleted_at);
      const server = serverParam(q);
      if (server) list = list.filter((s) => s.server === server);
      const map = q.get('map');
      if (map != null && map !== '') {
        if (!/^[0-9]{1,5}$/.test(map)) bad(400, '지도: 번호가 맞지 않습니다');
        list = list.filter((s) => s.map === Number(map));
      }
      return { list: list.sort((a, b) => b.seen_at - a.seen_at || b.id - a.id).slice(0, 500).map((s) => shopOut(s, false)) };
    }
    function getShop(id) {
      const s = loadShop(id, true);
      const goods = db.goods.filter((g) => g.shop_id === id && !g.deleted_at).sort((a, b) => cmp(b.kind, a.kind) || cmp(a.name_key, b.name_key) || a.id - b.id);
      return { shop: shopOut(s, true), goods: goods.map(goodsOut) };
    }
    function getPrices(q) {
      const key = itemKeyOf(q.get('item') || '', cat);
      if (!key) bad(400, '물건: 형식이 맞지 않습니다');
      const server = serverParam(q);
      const list = [];
      for (const p of db.prices) {
        if (p.item_key !== key) continue;
        const s = shopById(p.shop_id);
        if (!s || (server && s.server !== server)) continue;
        list.push({ p, s });
      }
      list.sort((a, b) => b.p.at - a.p.at || b.p.id - a.p.id);
      const name = key.startsWith('i:') && cat ? cat.items.get(key.slice(2)) || null : null;
      return { item: key.startsWith('i:') ? key.slice(2) : null, name, list: list.slice(0, 400).reverse().map(({ p, s }) => ({ at: p.at, price: p.price, kind: p.kind, shop: p.shop_id, owner: s.owner, server: s.server })) };
    }
    const isLast = (h) => !db.history.some((o) => o.id > h.id && o.shop_id === h.shop_id && o.goods_id === h.goods_id);
    function historyOut(h) {
      const parse = (t) => { try { return t == null ? null : JSON.parse(t); } catch { return null; } };
      const s = shopById(h.shop_id) || {};
      return { id: h.id, at: h.at, by: h.who, action: h.act, shop: h.shop_id, goods: h.goods_id == null ? null : h.goods_id, owner: s.owner, map: s.map, before: parse(h.prev), after: parse(h.next), undone: h.undone_at || null, last: isLast(h) };
    }
    const newestFirst = (list, n) => list.slice().sort((a, b) => b.id - a.id).slice(0, n).map(historyOut);
    const shopHistory = (id) => ({ list: newestFirst(db.history.filter((h) => h.shop_id === id), 100) });
    const recent = () => ({ list: newestFirst(db.history, 80) });

    // ── 쓰기 ──
    function createShop(b, nick) {
      const s = shopInput(b, cat);
      const list = b.goods == null ? [] : b.goods;
      if (!Array.isArray(list) || list.length > SOYA.GOODS_PER_REQUEST) bad(400, `물건은 한 번에 ${SOYA.GOODS_PER_REQUEST}줄까지 넣을 수 있습니다`);
      const goods = list.map((g) => goodsInput(g, cat));
      const seen = new Set();
      for (const g of goods) { const k = `${g.kind}|${g.item_key}`; if (seen.has(k)) bad(400, `같은 물건이 두 줄 있습니다: ${g.name}`); seen.add(k); }
      const dup = db.shops.find((o) => o.server === s.server && o.owner === s.owner && o.map === s.map && !o.deleted_at);
      if (dup) bad(409, '이 지도에 같은 주인의 가게가 이미 있습니다. 그 가게를 고쳐 주세요', { shop: dup.id });
      const at = nowSec();
      const row = { id: ++db.seq.shop, ...s, created_at: at, created_by: nick, updated_at: at, updated_by: nick, seen_at: at, seen_by: nick, deleted_at: null };
      db.shops.push(row);
      addHistory(at, nick, 'shop.add', row.id, null, null, { ...s, deleted: 0 });
      for (const g of goods) addGoodsRow(row.id, g, nick, at);
      return { ok: true, id: row.id };
    }
    function updateShop(id, b, nick) {
      const cur = loadShop(id, false);
      const s = shopInput(b, cat);
      const before = shopSnap(cur);
      const after = { ...s, deleted: 0 };
      const at = nowSec();
      if (sameSnap(before, after)) { touchShop(cur, nick, at); return { ok: true, id, same: true }; }
      if (s.server !== cur.server || s.owner !== cur.owner || s.map !== cur.map) {
        const dup = db.shops.find((o) => o.server === s.server && o.owner === s.owner && o.map === s.map && !o.deleted_at && o.id !== id);
        if (dup) bad(409, '이 지도에 같은 주인의 가게가 이미 있습니다', { shop: dup.id });
      }
      Object.assign(cur, s, { updated_at: at, updated_by: nick, seen_at: at, seen_by: nick });
      return { ok: true, id, history: addHistory(at, nick, 'shop.edit', id, null, before, after) };
    }
    function deleteShop(id, nick) {
      const cur = loadShop(id, false);
      const at = nowSec();
      const before = shopSnap(cur);
      Object.assign(cur, { deleted_at: at, updated_at: at, updated_by: nick });
      return { ok: true, id, history: addHistory(at, nick, 'shop.del', id, null, before, { ...before, deleted: 1 }) };
    }
    function seenShop(id, nick) {
      const s = shopById(id);
      if (!s || s.deleted_at) bad(404, '없는 가게입니다(지워졌을 수 있습니다)');
      const at = nowSec();
      touchShop(s, nick, at);
      return { ok: true, id, seen: at };
    }
    function addGoods(shopId, b, nick) {
      const shop = loadShop(shopId, false);
      const g = goodsInput(b, cat);
      const cur = db.goods.filter((o) => o.shop_id === shopId && !o.deleted_at);
      if (cur.length >= SOYA.GOODS_PER_SHOP) bad(400, `한 가게에 물건은 ${SOYA.GOODS_PER_SHOP}줄까지 넣을 수 있습니다`);
      const dup = cur.find((c) => c.kind === g.kind && c.item_key === g.item_key);
      if (dup) bad(409, '이 가게에 이미 있는 물건입니다. 값을 고쳐 주세요', { goods: dup.id });
      const at = nowSec();
      const id = addGoodsRow(shopId, g, nick, at);
      touchShop(shop, nick, at);
      return { ok: true, id, shop: shopId };
    }
    function updateGoods(id, b, nick) {
      const cur = loadGoodsLive(id);
      const price = int(b.price, '값', 1, SOYA.PRICE_MAX);
      const qty = b.qty == null || b.qty === '' ? null : int(b.qty, '수량', 1, SOYA.QTY_MAX);
      const at = nowSec();
      const shop = shopById(cur.shop_id);
      if (price === cur.price && qty === (cur.qty == null ? null : cur.qty)) {
        cur.updated_at = at; cur.updated_by = nick; touchShop(shop, nick, at);
        return { ok: true, id, shop: cur.shop_id, same: true };
      }
      const before = goodsSnap(cur);
      const oldPrice = cur.price;
      Object.assign(cur, { price, qty, updated_at: at, updated_by: nick });
      const hid = addHistory(at, nick, 'goods.edit', cur.shop_id, id, before, { ...before, price, qty });
      touchShop(shop, nick, at);
      if (price !== oldPrice) addPrice(cur, price, at, hid);
      return { ok: true, id, shop: cur.shop_id, history: hid };
    }
    function deleteGoods(id, nick) {
      const cur = loadGoodsLive(id);
      const at = nowSec();
      const before = goodsSnap(cur);
      Object.assign(cur, { deleted_at: at, updated_at: at, updated_by: nick });
      return { ok: true, id, shop: cur.shop_id, history: addHistory(at, nick, 'goods.del', cur.shop_id, id, before, { ...before, deleted: 1 }) };
    }
    // 되돌리기: 그 기록의 "고치기 전 모습"으로. 그 가게(물건)의 가장 마지막 기록만. 되돌린 것도 기록으로 남는다.
    function undo(b, nick) {
      const hid = int(b.id, '기록 번호', 1, Number.MAX_SAFE_INTEGER);
      const h = db.history.find((o) => o.id === hid);
      if (!h) bad(404, '없는 기록입니다');
      if (!isLast(h)) bad(409, '그 뒤에 다시 고친 기록이 있어 되돌릴 수 없습니다. 가장 마지막 기록부터 되돌려 주세요');
      let before;
      try { before = h.prev == null ? null : JSON.parse(h.prev); } catch { bad(409, '이 기록은 되돌릴 수 없습니다'); }
      const at = nowSec();
      let newId;
      if (h.goods_id == null) {
        const cur = loadShop(h.shop_id, true);
        const snap = shopSnap(cur);
        const after = before ? { ...before } : { ...snap, deleted: 1 };
        Object.assign(cur, { server: after.server, owner: after.owner, map: after.map, x: after.x, y: after.y, memo: after.memo, deleted_at: after.deleted ? at : null, updated_at: at, updated_by: nick });
        newId = addHistory(at, nick, 'undo', h.shop_id, null, snap, after);
      } else {
        const cur = goodsById(h.goods_id);
        if (!cur) bad(404, '없는 물건입니다');
        const snap = goodsSnap(cur);
        const after = before ? { ...before } : { ...snap, deleted: 1 };
        Object.assign(cur, { price: after.price, qty: after.qty == null ? null : after.qty, deleted_at: after.deleted ? at : null, updated_at: at, updated_by: nick });
        newId = addHistory(at, nick, 'undo', h.shop_id, h.goods_id, snap, after);
        db.prices = db.prices.filter((p) => p.history_id !== hid);              // 잘못 넣은 값은 시세 기록에서도 뺀다
        if (!cur.deleted_at) {
          const mine = db.prices.filter((p) => p.goods_id === cur.id);
          const lastPrice = mine.length ? mine.reduce((a, p) => (p.id > a.id ? p : a)).price : null;
          if (lastPrice !== cur.price) addPrice(cur, cur.price, at, newId);
        }
      }
      h.undone_at = at;
      return { ok: true, shop: h.shop_id, goods: h.goods_id == null ? null : h.goods_id, history: newId };
    }

    // ── 보기용 가게(처음 열 때 한 번). 닉네임은 지어낸 것, 값은 예시 ──
    function seed() {
      const T = realNow();
      const H = 3600, D = 86400;
      const G = (kind, item, name, price, qty) => ({ kind, item: cat ? item : '', name, price, qty: qty == null ? null : qty });
      const shop = (ago, owner, map, x, y, memo, goods) => { clock = T - ago; return createShop({ server: SOYA.DEFAULT_SERVER, owner, map, x, y, memo, goods }, owner).id; };
      const price = (ago, shopId, name, value, qty, nick) => {
        clock = T - ago;
        const g = db.goods.find((o) => o.shop_id === shopId && o.name === name);
        if (g) updateGoods(g.id, { price: value, qty }, nick);
      };
      const a = shop(6 * D, '예시토끼', 0, 4800, 5200, '보기용 가게 · 광장 가운데쯤', [
        G('sell', 'it_143', '무기 강화 주문서', 12000, 5), G('sell', 'it_538', '힐링 포션 (5ml)', 800, 30), G('buy', 'it_146', '축복받은 무기 강화 주문서', 150000, null)]);
      shop(20 * D, '예시모래', 6, 5200, 4600, '보기용 가게 · 확인한 지 오래됨', [
        G('sell', 'it_566', '스피드 포션 (3ml)', 1500, 10), G('sell', 'it_143', '무기 강화 주문서', 13000, 1)]);
      price(3 * D, a, '무기 강화 주문서', 11000, 5, '예시달빛');
      shop(1 * D, '예시달빛', 0, 5600, 4300, '보기용 가게 · 은행 가는 길', [
        G('sell', 'it_143', '무기 강화 주문서', 11500, 2), G('sell', 'it_144', '방어구 강화 주문서', 9000, 4), G('sell', 'it_394', '단죄의 검', 2500000, 1)]);
      shop(5 * H, '예시호두', 16, 5000, 5000, '보기용 가게 · 교환장 안', [
        G('sell', 'it_562', '마나 포션 (5ml)', 900, 20), G('sell', 'it_538', '힐링 포션 (5ml)', 750, 12), G('buy', 'it_143', '무기 강화 주문서', 9000, null)]);
      price(2 * H, a, '무기 강화 주문서', 10500, 3, '예시토끼');
      clock = null;
    }

    // ── 들머리: method, 'config' 같은 뒷부분 주소(?… 포함), { type: Content-Type, body: 글자 } → { status, data } ──
    async function handle(method, pathAndQuery, req) {
      req = req || {};
      try {
        await ready();
        await loadCatalog();
        const cut = String(pathAndQuery).split('#')[0];
        const qi = cut.indexOf('?');
        const path = (qi < 0 ? cut : cut.slice(0, qi)).replace(/^\/+/, '');
        const q = new URLSearchParams(qi < 0 ? '' : cut.slice(qi + 1));
        const seg = path.split('/');
        if (seg.length > 3 || seg.some((s) => s.length > 20)) bad(404, '없는 주소입니다');
        const [a, b, c] = seg;
        const idOf = (s) => { if (!/^[1-9][0-9]{0,14}$/.test(s || '')) bad(404, '없는 주소입니다'); return Number(s); };

        if (method === 'GET') {
          if (a === 'config' && b == null) return { status: 200, data: getConfig() };
          if (a === 'search' && b == null) return { status: 200, data: search(q) };
          if (a === 'shops' && b == null) return { status: 200, data: listShops(q) };
          if (a === 'prices' && b == null) return { status: 200, data: getPrices(q) };
          if (a === 'shop' && b != null && c == null) return { status: 200, data: getShop(idOf(b)) };
          if ((a === 'shop' && c === 'history') || (a === 'recent' && b == null)) return { status: 200, data: a === 'recent' ? recent() : shopHistory(idOf(b)) };
          bad(404, '없는 주소입니다');
        }
        if (method !== 'POST') bad(405, '쓸 수 없는 방식입니다');

        let route = null;
        if (a === 'shop' && b == null) route = 'shop.add';
        else if (a === 'shop' && c == null) route = 'shop.edit';
        else if (a === 'shop' && (c === 'delete' || c === 'seen' || c === 'goods')) route = `shop.${c}`;
        else if (a === 'goods' && b != null && c == null) route = 'goods.edit';
        else if (a === 'goods' && c === 'delete') route = 'goods.delete';
        else if (a === 'undo' && b == null) route = 'undo';
        if (!route) bad(404, '없는 주소입니다');
        const id = route === 'shop.add' || route === 'undo' ? null : idOf(b);

        if (String(req.type || '').split(';')[0].trim().toLowerCase() !== 'application/json') bad(415, '형식이 맞지 않습니다');
        const raw = typeof req.body === 'string' ? req.body : '';
        if (new TextEncoder().encode(raw).length > SOYA.BODY_MAX) bad(413, '보낸 내용이 너무 큽니다');
        let body;
        try { body = JSON.parse(raw); } catch { bad(400, '보낸 내용을 읽지 못했습니다'); }
        if (!body || typeof body !== 'object' || Array.isArray(body)) bad(400, '보낸 내용의 형식이 맞지 않습니다');
        const nick = text(body.nick, '내 닉네임', 1, SOYA.NICK_MAX);

        let out;
        try {
          if (route === 'shop.add') out = createShop(body, nick);
          else if (route === 'shop.edit') out = updateShop(id, body, nick);
          else if (route === 'shop.delete') out = deleteShop(id, nick);
          else if (route === 'shop.seen') out = seenShop(id, nick);
          else if (route === 'shop.goods') out = addGoods(id, body, nick);
          else if (route === 'goods.edit') out = updateGoods(id, body, nick);
          else if (route === 'goods.delete') out = deleteGoods(id, nick);
          else out = undo(body, nick);
        } catch (e) { db = null; throw e; }                      // 하다 만 것은 버린다(다음 요청이 저장된 것을 다시 읽는다)
        save();
        return { status: 200, data: out };
      } catch (e) {
        if (e instanceof Bad) return { status: e.status, data: { error: e.message, ...(e.extra || {}) } };
        return { status: 500, data: { error: '서버에서 처리하지 못했습니다. 잠시 뒤에 다시 해 주세요' } };
      }
    }

    // 처음 상태로: 체험판이 이 기기에 적어 둔 것(가게 · 내 닉네임 · 고른 서버)을 모두 지운다. 다음 요청 때 보기용 가게가 다시 들어간다.
    function reset() {
      db = null;
      mem.clear();
      try {
        const keys = [];
        for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k && k.startsWith(PREFIX)) keys.push(k); }
        for (const k of keys) storage.removeItem(k);
      } catch { /* 지울 것이 없다 */ }
      try { storage.removeItem(DB_KEY); } catch { /* 위와 같음 */ }
    }

    // 요청은 한 줄로 세워 차례로 처리한다(처음 열 때 여러 요청이 한꺼번에 와도 보기용 가게가 두 번 들어가지 않게).
    let line = Promise.resolve();
    const queued = (method, pathAndQuery, req) => { const p = line.then(() => handle(method, pathAndQuery, req)); line = p.catch(() => {}); return p; };
    return { handle: queued, reset };
  }

  // 브라우저: window.fetch 를 감싼다. 같은 사이트의 …/api/soya/… 만 가로채고 나머지는 그대로 보낸다.
  function install(win) {
    if (!win || typeof win.fetch !== 'function' || win.EwSoyaDemoOn) return;
    win.EwSoyaDemoOn = true;
    const real = win.fetch.bind(win);
    let storage = null;
    try { storage = win.localStorage; storage.getItem(DB_KEY); } catch { storage = null; }
    const demo = create({
      storage,
      catalog: () => real('data/codex/x-soya.json', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)),
    });
    win.fetch = async function (input, init) {
      let url = null;
      try { url = new URL(typeof input === 'string' ? input : input.url, win.document.baseURI); } catch { url = null; }
      const m = url && url.origin === win.location.origin ? /\/api\/soya(?:\/(.*))?$/.exec(url.pathname) : null;
      if (!m) return real(input, init);
      const isReq = typeof win.Request === 'function' && input instanceof win.Request;
      const method = String((init && init.method) || (isReq ? input.method : 'GET')).toUpperCase();
      let type = '';
      let body = '';
      try {
        const h = new win.Headers((init && init.headers) || (isReq ? input.headers : undefined));
        type = h.get('content-type') || '';
        if (init && typeof init.body === 'string') body = init.body;
        else if (isReq && method !== 'GET') body = await input.clone().text();
      } catch { /* 본문이 없으면 아래 검사에서 걸린다 */ }
      const out = await demo.handle(method, (m[1] || '') + url.search, { type, body });
      return new win.Response(JSON.stringify(out.data), { status: out.status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
    };
    api.reset = demo.reset;
  }

  const api = { create, install, reset() {}, PREFIX };
  return api;
})
