// 계산기 화면(#/calc, #/calc/enhance, #/calc/summon, #/calc/skillbook).
// 셈은 calc.js(EwCalc), 숫자는 data/calc.json(공식 확률표에서 뽑은 것). 여기서는 입력을 읽고 결과를 그리기만 한다.
// 자료에서 온 글자는 모두 esc() 를 거친다. 꾸밈은 style.css 의 클래스로만 한다(인라인 스타일 없음).
(function () {
  'use strict';
  const { esc } = window.EwMd;
  const C = window.EwCalc;
  const SITE = '일랜시아 모험 수첩';

  const LIST = [
    { id: 'enhance', cat: 'cat-class', name: '강화 계산기', desc: '목표 단계까지 깨지는 장비 수와 주문서 수', icon: '<path d="M6 26l11-11"/><path d="M15 9l8 8"/><path d="M13 11l6-6 8 8-6 6z"/><path d="M5 9l1.200 2.400L8.600 12.600 6.200 13.800 5 16.200 3.800 13.800 1.400 12.600 3.800 11.400z" transform="translate(2 -5)"/>' },
    { id: 'summon', cat: 'cat-quest', name: '소환 계산기', desc: '펫·탈것을 그 횟수 안에 뽑을 확률, 누적 보상', icon: '<circle cx="16" cy="16" r="10"/><path d="M16 6v20M6 16h20"/><circle cx="16" cy="16" r="3.500"/>' },
    { id: 'skillbook', cat: 'cat-ability-skill', name: '스킬북 제작 계산기', desc: '몇 번 시도해야 만들어지는지', icon: '<path d="M6 6h9a3 3 0 0 1 3 3v17a3 3 0 0 0-3-3H6z"/><path d="M26 6h-5a3 3 0 0 0-3 3"/><path d="M26 6v17h-5a3 3 0 0 0-3 3"/><path d="M9 11h5M9 15h5"/>' },
  ];
  const BY = Object.fromEntries(LIST.map((c) => [c.id, c]));

  // 화면을 오가도 넣은 값이 남도록 여기 둔다(기기에는 저장하지 않는다).
  const S = {
    enhance: { scroll: 'normal', start: 0, target: 7 },
    summon: { kind: 'pet', mode: 'count', amount: '100', already: '', grade: '', item: '' },
    skillbook: { q: '', skill: '', tier: 'II', copies: 1, mats: '' },
  };

  let data = null;
  let loading = null;
  function load() {
    if (data) return Promise.resolve(data);
    if (!loading) {
      loading = fetch('data/calc.json', { credentials: 'same-origin', cache: 'no-cache' }).then((res) => {
        if (res.status === 401) { location.reload(); throw new Error('401'); }
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      }).then((d) => { data = d; return d; }).finally(() => { loading = null; });
    }
    return loading;
  }

  // ── 숫자 쓰기 ───────────────────────────────────────────────
  const num = (x, digits) => x.toLocaleString('ko-KR', { maximumFractionDigits: digits });
  function count(x) {                                     // 개수·횟수
    if (!Number.isFinite(x)) return '한도 없음';
    if (x >= 1000) return num(Math.round(x), 0);
    if (x >= 100) return num(x, 0);
    if (x >= 10) return num(x, 1);
    return num(x, 2);
  }
  function pctOf(p) {                                     // 0~1 → "12.3%"
    const v = p * 100;
    if (!(v > 0)) return '0%';
    if (p >= 1) return '100%';
    if (v > 99.99) return '99.99% 넘음';
    if (v >= 99.95) return `${v.toFixed(2)}%`;
    if (v >= 10) return `${v.toFixed(1)}%`;
    if (v >= 1) return `${v.toFixed(2)}%`;
    return `${v.toFixed(Math.min(12, 1 - Math.floor(Math.log10(v))))}%`;       // 0 이 아닌 숫자 두 자리까지
  }
  const luck = (p) => pctOf(Math.min(p, 1 - 1e-9));       // 운에 달린 일은 100% 라고 쓰지 않는다
  const rawPct = (v) => (v ? `${num(v, 7)}%` : '–');      // 표에 적힌 퍼센트 그대로
  const oneIn = (p, unit) => (p > 0 && p < 0.1 ? `약 ${num(Math.round(1 / p), 0)}${unit} 중 1${unit}` : '');
  const digits = (v, max) => {                            // 입력 칸 글자 → 0 이상의 정수(비었으면 null)
    const t = String(v == null ? '' : v).replace(/[^\d]/g, '');
    if (!t) return null;
    return Math.min(max, parseInt(t.slice(0, 12), 10));
  };

  // ── 화면 조각 ───────────────────────────────────────────────
  const ico = (c) => `<svg class="ico" viewBox="0 0 32 32" aria-hidden="true">${c.icon}</svg>`;
  const head = (c) => `<header class="page-head ${c.cat}"><span class="card-ico">${ico(c)}</span><div><h1>${c.name}</h1><p>${c.desc}</p></div></header>`;
  const seg = (name, legend, options, value) => `<fieldset class="field seg"><legend>${legend}</legend><div class="seg-row">${options.map((o) =>
    `<label><input type="radio" name="${name}" value="${esc(o.value)}"${o.value === value ? ' checked' : ''}${o.disabled ? ' disabled' : ''}><span>${esc(o.label)}${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</span></label>`).join('')}</div></fieldset>`;
  const stepper = (id, label, value, hint, prefix) => `<div class="field"><label for="${id}">${label}</label>
    <div class="stepper"><button type="button" data-step="-1" data-for="${id}" aria-label="${label} 하나 줄이기">−</button>
    <span class="stepper-box">${prefix ? `<i aria-hidden="true">${prefix}</i>` : ''}<input id="${id}" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" enterkeyhint="done" value="${esc(value)}"></span>
    <button type="button" data-step="1" data-for="${id}" aria-label="${label} 하나 늘리기">+</button></div>${hint ? `<p class="hint">${hint}</p>` : ''}</div>`;
  const numField = (id, label, value, placeholder, hint) => `<div class="field"><label for="${id}">${label}</label>
    <input class="big" id="${id}" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" enterkeyhint="done" value="${esc(value)}" placeholder="${esc(placeholder || '')}">${hint ? `<p class="hint" id="${id}-hint">${hint}</p>` : ''}</div>`;
  const stat = (label, value, sub, main) => `<div class="stat${main ? ' stat-main' : ''}"><span class="stat-label">${label}</span><b class="stat-num">${value}</b>${sub ? `<span class="stat-sub">${sub}</span>` : ''}</div>`;
  const warnBox = (text) => `<p class="empty">${text}</p>`;
  const note = (d, assumptions) => `<aside class="calc-note"><p><b>공식 확률표 기준(${esc(d.source.checked)} 확인)</b> · 평균값과 기대값은 이 사이트가 계산한 것</p>
    <ul>${assumptions.map((a) => `<li>${a}</li>`).join('')}</ul></aside>`;
  const table = (headCells, rows) => `<div class="table-wrap"><table class="calc-table"><thead><tr>${headCells.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td>${c}</td>` : `<th scope="row">${c}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`;

  function wire(root, read, draw) {                        // 입력이 바뀌는 즉시 다시 계산
    const refresh = () => { read(); draw(); };
    root.addEventListener('input', refresh);
    root.addEventListener('change', refresh);
    root.addEventListener('submit', (e) => { e.preventDefault(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
    root.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-step]');
      if (!b) return;
      const input = root.querySelector(`#${b.dataset.for}`);
      input.value = String(Math.max(0, (digits(input.value, 1e9) || 0) + Number(b.dataset.step)));
      refresh();
    });
    root.addEventListener('focusin', (e) => { if (e.target.matches('input[inputmode="numeric"]')) e.target.select(); });
  }
  const radio = (root, name) => { const el = root.querySelector(`input[name="${name}"]:checked`); return el ? el.value : ''; };

  // ── 목록 ────────────────────────────────────────────────────
  function viewList(app, crumb) {
    app.innerHTML = `${crumb([['수첩', '#/'], ['계산기']])}
      <header class="page-head cat-ability-skill"><span class="card-ico"><svg class="ico" viewBox="0 0 32 32" aria-hidden="true"><rect x="7" y="4" width="18" height="24" rx="3"/><path d="M11 9h10v4H11z"/><path d="M11.500 18h.01M16 18h.01M20.500 18h.01M11.500 23h.01M16 23h.01M20.500 23h.01"/></svg></span><div><h1>계산기</h1><p>공식 확률표의 숫자로 셈해 보는 도구</p></div></header>
      <ul class="rows">${LIST.map((c) => `<li><a class="row ${c.cat}" href="#/calc/${c.id}"><span class="row-title">${c.name}</span><span class="row-sum">${c.desc}</span></a></li>`).join('')}</ul>
      <p class="tool-note calc-list-note">넣은 값은 저장되지 않습니다. 확률은 게임사가 공개한 확률표의 값이고, 평균·기대값은 이 사이트가 계산한 것입니다.</p>`;
  }

  // ── 강화 ────────────────────────────────────────────────────
  function viewEnhance(app, crumb, d) {
    const st = S.enhance;
    const E = d.enhance;
    const c = BY.enhance;
    app.innerHTML = `${crumb([['수첩', '#/'], ['계산기', '#/calc'], [c.name]])}${head(c)}
      <form class="calc" novalidate>
        ${seg('scroll', '주문서 종류', E.scrolls.map((s) => ({ value: s.id, label: s.id === 'blessed' ? '축복받은 주문서' : '일반 주문서' })), st.scroll)}
        <div class="field-pair">
          ${stepper('c-start', '시작 단계', st.start, '', '+')}
          ${stepper('c-target', '목표 단계', st.target, '', '+')}
        </div>
        <p class="hint">시작 단계는 준비해 둔 장비의 단계입니다. “+2 장비를 여러 개 준비”했다면 2. 깨지면 같은 단계의 새 장비로 다시 시작한다고 봅니다. 목표는 +${E.max} 까지.</p>
      </form>
      <div id="calc-out" aria-live="polite"></div>
      ${note(d, [
        '주문서는 처음부터 끝까지 한 종류만 씁니다(구간별로 섞어 쓰는 경우는 계산하지 않음).',
        '장비가 깨지면 시작 단계가 같은 새 장비로 다시 시작합니다. “평균 깨지는 장비”는 목표 장비 1개를 얻을 때까지 깨지는 수의 평균입니다.',
        '축복받은 주문서의 “유지”는 주문서만 쓰고 단계가 그대로인 것으로, “+2단계”는 두 단계를 한 번에 오르는 것으로 넣었습니다. +2 로 목표를 넘겨도 목표에 닿은 것으로 칩니다.',
        `강화 주문서 값과 시작 단계 장비를 마련하는 비용은 공식 자료에 없어 넣지 않았습니다. 무기·방어구·장신구·얼굴장식·등장식·갑옷 주문서가 같은 표를 씁니다.`,
        '평균은 여러 번 되풀이했을 때의 값입니다. 운이 나쁘면 훨씬 더 들 수 있어 “90% 로 충분한 장비 수”를 같이 적었습니다.',
      ])}`;
    const form = app.querySelector('form.calc');
    const out = app.querySelector('#calc-out');
    const read = () => {
      st.scroll = radio(form, 'scroll') || st.scroll;
      const a = digits(form.querySelector('#c-start').value, E.max - 1);
      const b = digits(form.querySelector('#c-target').value, E.max);
      st.start = a == null ? 0 : a;
      st.target = b == null ? 0 : b;
    };
    const draw = () => {
      for (const [id, v] of [['#c-start', st.start], ['#c-target', st.target]]) {      // 범위를 넘긴 값은 칸에도 고쳐 적는다
        const el = form.querySelector(id);
        const typed = digits(el.value, 1e9);
        if (typed !== null && typed !== v) el.value = String(v);
      }
      const scroll = E.scrolls.find((s) => s.id === st.scroll) || E.scrolls[0];
      if (st.target <= st.start) { out.innerHTML = warnBox(`목표 단계가 시작 단계(+${st.start})보다 높아야 합니다.`); return; }
      const r = C.enhance(scroll.rows, st.start, st.target);
      if (!r) { out.innerHTML = warnBox('이 조합은 계산할 수 없습니다.'); return; }
      const safe = r.pSuccess >= 1;
      const hasStay = r.steps.some((x) => x.stay > 0);
      const hasUp2 = r.steps.some((x) => x.up2 > 0);
      const cols = ['단계', '파괴', ...(hasStay ? ['유지'] : []), '+1', ...(hasUp2 ? ['+2'] : []), '여기서 목표까지', '평균 주문서'];
      const rows = r.steps.map((x) => [`+${x.level}`, rawPct(x.destroy), ...(hasStay ? [rawPct(x.stay)] : []), rawPct(x.up1), ...(hasUp2 ? [rawPct(x.up2)] : []), pctOf(x.pFromHere), `${count(x.scrolls)}장`]);
      out.innerHTML = `
        <h2 class="sec">+${st.start} → +${st.target} <small>${esc(scroll.name)}</small></h2>
        <div class="stats">
          ${stat('장비 1개가 안 깨지고 목표에 닿을 확률', pctOf(r.pSuccess), safe ? '이 구간은 깨지지 않습니다' : oneIn(r.pSuccess, '개'), true)}
          ${stat('목표 1개까지 평균으로 깨지는 장비', `${count(r.brokenMean)}개`, safe ? '' : `성공하는 1개까지 평균 ${count(r.itemsMean)}개 필요`)}
          ${stat('목표 1개까지 평균 주문서', `${count(r.scrollsMean)}장`, `장비 1개당 평균 ${count(r.scrollsPerItem)}장`)}
        </div>
        ${safe ? '' : `<p class="calc-line">+${st.start} 장비를 <b>${count(r.items50)}개</b> 준비하면 절반(50%), <b>${count(r.items90)}개</b>면 90%, <b>${count(r.items99)}개</b>면 99% 확률로 그 안에 목표 1개가 나옵니다.</p>`}
        ${r.overshoot > 0 ? `<p class="calc-line">성공했을 때 +2 가 겹쳐 +${st.target + 1} 로 끝날 확률은 ${pctOf(r.overshoot)} 입니다.</p>` : ''}
        <h2 class="sec">단계별 표</h2>
        ${table(cols, rows)}
        <p class="hint">“여기서 목표까지”는 그 단계의 장비 1개가 깨지지 않고 +${st.target} 에 닿을 확률, “평균 주문서”는 목표 1개를 얻을 때까지 그 단계에서 쓰는 주문서 수의 평균(깨진 장비에 쓴 것 포함)입니다.</p>`;
    };
    wire(form, read, draw);
    draw();
  }

  // ── 소환 ────────────────────────────────────────────────────
  function viewSummon(app, crumb, d) {
    const st = S.summon;
    const c = BY.summon;
    const MAX_DRAWS = 1000000;
    const render = (focusName) => {
      const K = d.summon[st.kind] || d.summon.pet;
      if (!K.grades.some((g) => g.grade === st.grade)) st.grade = (K.grades[1] || K.grades[0]).grade;
      if (!K.items.some((x) => x.name === st.item)) st.item = '';
      const per = K.cost.diamondsPerDraw;
      const sameBulk = K.cost.bulkDiamonds === per * K.cost.bulkDraws;
      app.innerHTML = `${crumb([['수첩', '#/'], ['계산기', '#/calc'], [c.name]])}${head(c)}
        <form class="calc" novalidate>
          ${seg('kind', '무엇을 소환하나요', Object.entries(d.summon).map(([id, k]) => ({ value: id, label: k.name })), st.kind)}
          ${seg('mode', '넣는 값', [{ value: 'count', label: '소환 횟수' }, { value: 'diamond', label: '다이아 수' }], st.mode)}
          ${numField('c-amount', st.mode === 'diamond' ? '쓸 다이아' : '소환 횟수', st.amount, st.mode === 'diamond' ? '예: 10000' : '예: 100', ' ')}
          ${seg('grade', '목표 등급', K.grades.map((g) => ({ value: g.grade, label: g.grade })), st.grade)}
          <div class="field"><label for="c-item">특정 한 종 (고르면 그 한 종의 확률도 계산)</label>
            <select class="big" id="c-item"><option value="">고르지 않음</option>${K.grades.map((g) => {
              const part = K.items.filter((x) => x.grade === g.grade);
              return `<optgroup label="${esc(g.grade)} · 한 종당 ${esc(rawPct(part[0].pct))}">${part.map((x) => `<option value="${esc(x.name)}"${x.name === st.item ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>`;
            }).join('')}</select></div>
          ${numField('c-already', '이미 쌓인 누적 소환 횟수 (선택)', st.already, '비워 두면 0', '누적 보상을 어디서부터 셀지 정합니다. 확률에는 영향이 없습니다.')}
        </form>
        <div id="calc-out" aria-live="polite"></div>
        ${note(d, [
          `상점 ${esc(K.name)} 소환 · 찬란한 ${esc(K.name)} 소환권의 확률표입니다. 1회 다이아 ${num(per, 0)}, ${K.cost.bulkDraws}회 ${num(K.cost.bulkDiamonds, 0)}${sameBulk ? '(묶음 할인 없음)' : ''}. 다이아로 넣으면 ${num(per, 0)}으로 나눈 몫만큼 소환합니다.`,
          '소환은 1회씩 따로 추첨하고 10회 보장은 없습니다(공식 설명). “1마리 이상 뽑을 확률”은 1 − (1 − 확률)^횟수 입니다.',
          '확률과 기대 마릿수는 운으로 뽑는 것만 셉니다. 누적 보상으로 받는 소환권에서 나오는 것은 넣지 않았습니다.',
          `누적 보상은 ${num(K.cycle.after, 0)}회까지 표대로, 그 뒤에는 ${num(K.cycle.length, 0)}회 주기로 되풀이됩니다. ${esc(K.countedAs.replace(/^.*?지급합니다\.\s*/, ''))}`,
          '영웅·전설을 뽑은 뒤 다이아를 내고 바꾸는 “교체”는 계산에 넣지 않았습니다.',
        ])}`;
      const form = app.querySelector('form.calc');
      const out = app.querySelector('#calc-out');
      if (focusName) { const el = form.querySelector(`input[name="${focusName}"]:checked`); if (el) el.focus({ preventScroll: true }); }
      const read = () => {
        st.amount = form.querySelector('#c-amount').value;
        st.already = form.querySelector('#c-already').value;
        st.grade = radio(form, 'grade') || st.grade;
        st.item = form.querySelector('#c-item').value;
      };
      const draw = () => {
        const raw = digits(st.amount, 1e11);
        const hint = form.querySelector('#c-amount-hint');
        if (raw == null) { hint.textContent = st.mode === 'diamond' ? `다이아 ${num(per, 0)}에 1회` : `1회에 다이아 ${num(per, 0)}`; out.innerHTML = warnBox(st.mode === 'diamond' ? '쓸 다이아 수를 넣어 주세요.' : '소환 횟수를 넣어 주세요.'); return; }
        const wanted = st.mode === 'diamond' ? Math.floor(raw / per) : raw;
        const n = Math.min(MAX_DRAWS, wanted);
        hint.textContent = (st.mode === 'diamond'
          ? `= 소환 ${num(n, 0)}회${raw - wanted * per > 0 ? ` (다이아 ${num(raw - wanted * per, 0)} 남음)` : ''}`
          : `= 다이아 ${num(n * per, 0)}`) + (wanted > MAX_DRAWS ? ` · ${num(MAX_DRAWS, 0)}회까지만 계산합니다` : '');
        if (n < 1) { out.innerHTML = warnBox(`다이아 ${num(per, 0)}부터 1회 소환할 수 있습니다.`); return; }
        const already = digits(st.already, 1e9) || 0;
        const G = C.summonGrades(K.grades, n);
        const g = G.find((x) => x.grade === st.grade) || G[0];
        const top = G[0].grade === g.grade;
        const item = K.items.find((x) => x.name === st.item);
        const rw = C.summonRewards(K.milestones, K.cycle, already, n);
        const p = g.pct / 100;
        const unit = '마리';
        out.innerHTML = `
          <h2 class="sec">${esc(K.name)} ${num(n, 0)}회 <small>다이아 ${num(n * per, 0)}</small></h2>
          <div class="stats">
            ${stat(`${esc(g.grade)} 등급을 운으로 1${unit} 이상 뽑을 확률`, luck(g.chance), `1회 확률 ${esc(rawPct(g.pct))} · 평균 ${count(g.expected)}${unit}`, true)}
            ${top ? '' : stat(`${esc(g.grade)} 이상(더 높은 등급 포함)`, luck(g.chanceOrBetter), '')}
            ${item ? stat(`「${esc(item.name)}」 한 종을 1${unit} 이상`, luck(C.summonChance(item.pct, n)), `1회 확률 ${esc(rawPct(item.pct))} · 평균 ${count(C.summonExpected(item.pct, n))}${unit}`) : ''}
          </div>
          <p class="calc-line">${esc(g.grade)} 등급 1${unit} 이상이 절반(50%) 확률이 되려면 <b>${count(C.triesFor(p, 0.5))}회</b>, 90% 는 <b>${count(C.triesFor(p, 0.9))}회</b>, 99% 는 <b>${count(C.triesFor(p, 0.99))}회</b>.</p>
          <h2 class="sec">등급별 기대 마릿수</h2>
          ${table(['등급', '1회 확률', '평균 마릿수', '1마리 이상'], G.map((x) => [esc(x.grade), esc(rawPct(x.pct)), `${count(x.expected)}${unit}`, luck(x.chance)]))}
          <h2 class="sec">누적 확정 보상 <small>${already ? `누적 ${num(already, 0)}회 → ${num(already + n, 0)}회` : `누적 ${num(n, 0)}회까지`}</small></h2>
          ${rw.totals.length ? `<ul class="rewards">${rw.totals.map((t) => `<li><span>${esc(t.reward)}</span><b>×${num(t.count, 0)}</b></li>`).join('')}</ul>
            <details class="calc-details"><summary>받는 시점 보기 (${rw.list.length}번)</summary><ol>${rw.list.map((m) => `<li><b>${num(m.at, 0)}회</b> ${esc(m.reward)}${m.count > 1 ? ` ×${num(m.count, 0)}` : ''}</li>`).join('')}</ol></details>`
            : warnBox('이 횟수 안에는 받는 누적 보상이 없습니다.')}
          ${rw.next ? `<p class="calc-line">다음 보상은 누적 <b>${num(rw.next.at, 0)}회</b>(앞으로 ${num(rw.next.at - already - n, 0)}회 더): ${esc(rw.next.reward)}${rw.next.count > 1 ? ` ×${num(rw.next.count, 0)}` : ''}</p>` : ''}`;
      };
      form.addEventListener('change', (e) => {
        if (e.target.name !== 'kind' && e.target.name !== 'mode') return;
        e.stopImmediatePropagation();                                           // 화면을 새로 그리므로 아래 wire() 의 처리는 건너뛴다
        if (e.target.name === 'kind') { read(); st.kind = e.target.value; st.item = ''; render('kind'); }
        else {
          read();
          const v = digits(st.amount, 1e11);                                    // 횟수 ↔ 다이아로 값을 바꿔 적어 준다
          const next = e.target.value;
          if (v != null && next !== st.mode) st.amount = String(next === 'diamond' ? v * per : Math.floor(v / per));
          st.mode = next; render('mode');
        }
      });
      wire(form, read, draw);
      draw();
    };
    render('');
  }

  // ── 스킬북 제작 ─────────────────────────────────────────────
  function viewSkillbook(app, crumb, d) {
    const st = S.skillbook;
    const c = BY.skillbook;
    const books = d.skillbook.books;
    const skills = [...new Set(books.map((b) => b.skill))];
    const find = (skill, tier) => books.find((b) => b.skill === skill && b.tier === tier);
    const tiersOf = (skill) => books.filter((b) => b.skill === skill);
    app.innerHTML = `${crumb([['수첩', '#/'], ['계산기', '#/calc'], [c.name]])}${head(c)}
      <form class="calc" novalidate>
        <div class="field"><label for="c-q">스킬 이름</label>
          <input class="big" id="c-q" type="search" inputmode="search" enterkeyhint="search" autocomplete="off" placeholder="이름 일부를 넣어 찾기 (${skills.length}가지)" value="${esc(st.q)}">
          <div class="picks" id="c-picks" role="group" aria-label="스킬 고르기"></div></div>
        <div id="c-tier"></div>
        ${stepper('c-copies', '만들 권수', st.copies, '', '')}
        ${numField('c-mats', '시도 1회당 재료 수 (선택)', st.mats, '비워 두면 시도 횟수만', '재료 수량은 공식 자료에 없습니다. 게임 안 제작 화면에서 보고 직접 넣으세요. 재료가 여러 가지면 하나씩 넣어 보면 됩니다.')}
      </form>
      <div id="calc-out" aria-live="polite"></div>
      ${note(d, [
        `스킬북 제작 ${d.skillbook.count}종의 실패·성공 확률표입니다. 시도마다 따로 판정하고, 실패해도 재료는 쓰인다고 보았습니다.`,
        '“평균 시도”는 권수 ÷ 성공 확률, “50%·90%·99%”는 그 횟수 안에 다 만들 확률이 그만큼 되는 가장 적은 시도 횟수입니다.',
        '실패가 쌓이면 확정으로 주는 규칙(실패 누적 보상)은 공식 표의 스킬북 칸이 모두 비어 있습니다. 그래서 성공 확률이 100% 가 아닌 책은 최악 횟수에 한도가 없습니다.',
        '재료 종류와 수량, 제작 비용은 공식 자료에 없어 직접 넣은 수에 시도 횟수를 곱하기만 합니다.',
      ])}`;
    const form = app.querySelector('form.calc');
    const out = app.querySelector('#calc-out');
    const picks = form.querySelector('#c-picks');
    const tierBox = form.querySelector('#c-tier');
    const drawPicks = () => {
      const q = st.q.trim().toLowerCase().replace(/\s+/g, '');
      const hit = skills.filter((s) => !q || s.toLowerCase().replace(/\s+/g, '').includes(q));
      picks.innerHTML = hit.length
        ? hit.map((s) => `<button type="button" class="pick" data-skill="${esc(s)}" aria-pressed="${s === st.skill}">${esc(s)}</button>`).join('')
        : '<p class="hint">맞는 스킬이 없습니다. 낱말을 줄여 보세요.</p>';
    };
    const drawTier = () => {
      if (!st.skill) { tierBox.innerHTML = ''; return; }
      const have = tiersOf(st.skill);
      if (!have.some((b) => b.tier === st.tier)) st.tier = have[0].tier;
      tierBox.innerHTML = seg('tier', `「${esc(st.skill)}」 단계`, ['II', 'III'].map((t) => {
        const b = find(st.skill, t);
        return { value: t, label: t, sub: b ? `성공 ${rawPct(b.success)}` : '표에 없음', disabled: !b };
      }), st.tier);
    };
    const read = () => {
      st.q = form.querySelector('#c-q').value;
      st.tier = radio(form, 'tier') || st.tier;
      const k = digits(form.querySelector('#c-copies').value, 999);
      st.copies = k == null ? 0 : k;
      st.mats = form.querySelector('#c-mats').value;
    };
    const draw = () => {
      const el = form.querySelector('#c-copies');
      if (digits(el.value, 1e9) !== null && digits(el.value, 1e9) !== st.copies) el.value = String(st.copies);
      if (!st.skill) { out.innerHTML = warnBox('위에서 스킬을 골라 주세요.'); return; }
      const b = find(st.skill, st.tier);
      if (!b) { out.innerHTML = warnBox('이 단계는 공식 표에 없습니다.'); return; }
      if (st.copies < 1) { out.innerHTML = warnBox('만들 권수를 1 이상으로 넣어 주세요.'); return; }
      const r = C.craft(b.success, st.copies, b.pity);
      if (!r) { out.innerHTML = warnBox('이 조합은 계산할 수 없습니다.'); return; }
      const mats = digits(st.mats, 1e9);
      const sure = r.p >= 1;
      const m = (tries) => (mats ? `${count(tries * mats)}개` : '–');
      const rows = [['평균', `${count(r.mean)}회`, m(r.mean)], ['50% 로 끝남', `${count(r.q50)}회`, m(r.q50)], ['90% 로 끝남', `${count(r.q90)}회`, m(r.q90)], ['99% 로 끝남', `${count(r.q99)}회`, m(r.q99)],
        ['최악', Number.isFinite(r.worst) ? `${count(r.worst)}회` : '한도 없음', Number.isFinite(r.worst) ? m(r.worst) : '–']];
      out.innerHTML = `
        <h2 class="sec">${esc(b.skill)} ${esc(b.tier)} <small>${num(st.copies, 0)}권</small></h2>
        <div class="stats">
          ${stat('평균 시도 횟수', `${count(r.mean)}회`, `1회 성공 확률 ${esc(rawPct(b.success))}${b.great ? ` · 대성공 ${esc(rawPct(b.great))}` : ''}`, true)}
          ${stat('90% 는 이 안에 끝남', `${count(r.q90)}회`, sure ? '실패가 없는 제작입니다' : `절반은 ${count(r.q50)}회 안에, 99% 는 ${count(r.q99)}회 안에`)}
          ${mats ? stat('평균 재료', `${count(r.mean * mats)}개`, `시도 1회당 ${num(mats, 0)}개 · 90% 는 ${count(r.q90 * mats)}개 안에`) : ''}
        </div>
        ${table(mats ? ['', '시도 횟수', '재료'] : ['', '시도 횟수'], rows.map((x) => (mats ? x : x.slice(0, 2))))}
        <p class="calc-line">${b.pity && b.pity.same ? `실패가 ${num(b.pity.fails, 0)}번 쌓이면 확정으로 받는 규칙이 있어, 최악이라도 ${count(r.worst)}회입니다. 평균과 50·90·99% 값은 이 규칙을 빼고 계산해 실제보다 조금 크게 나옵니다.`
          : sure ? '성공 확률이 100% 라 권수만큼만 시도하면 됩니다.'
          : '실패 누적 확정 규칙이 공식 표에 없어, 운이 아주 나쁘면 이보다 더 걸릴 수 있습니다.'}${b.pity && !b.pity.same ? ` 실패 ${num(b.pity.fails, 0)}번 누적 보상: ${esc(b.pity.reward)}.` : ''}${b.failReward ? ` 실패 보상: ${esc(b.failReward)}.` : ''}</p>`;
    };
    picks.addEventListener('click', (e) => {
      const btn = e.target.closest('button.pick');
      if (!btn) return;
      st.skill = btn.dataset.skill;
      picks.querySelectorAll('button.pick').forEach((x) => x.setAttribute('aria-pressed', String(x === btn)));
      drawTier(); draw();
    });
    form.querySelector('#c-q').addEventListener('input', () => { st.q = form.querySelector('#c-q').value; drawPicks(); });
    drawPicks(); drawTier();
    wire(form, read, draw);
    draw();
  }

  const VIEWS = { enhance: viewEnhance, summon: viewSummon, skillbook: viewSkillbook };

  // app.js 의 route() 가 부른다. seg = ['calc'] 또는 ['calc', '이름']. 모르는 주소면 false.
  function open(app, seg, crumb) {
    if (seg.length === 1) { viewList(app, crumb); document.title = `계산기 — ${SITE}`; return true; }
    const view = seg.length === 2 ? VIEWS[seg[1]] : null;
    if (!view) return false;
    const c = BY[seg[1]];
    const at = location.hash;
    document.title = `${c.name} — ${SITE}`;
    if (!data) app.innerHTML = `${crumb([['수첩', '#/'], ['계산기', '#/calc'], [c.name]])}${head(c)}<p class="empty">확률표를 펴는 중…</p>`;
    load().then((d) => { if (location.hash === at) view(app, crumb, d); }, () => {
      if (location.hash === at) app.innerHTML = `${crumb([['수첩', '#/'], ['계산기', '#/calc'], [c.name]])}${head(c)}<p class="empty">확률표(data/calc.json)를 읽지 못했습니다. 잠시 뒤 새로 고쳐 보세요. 관리자는 <code>node build.mjs</code> 를 돌렸는지 확인하세요.</p>`;
    });
    return true;
  }

  window.EwCalcView = { open, list: LIST };
})();
