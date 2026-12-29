// 계산기 셈 — 화면과 상관없는 순수 함수만 둔다. 브라우저(window.EwCalc)와 Node(require) 양쪽에서 쓴다.
// 확률은 자료 파일(data/calc.json) 그대로 "퍼센트 숫자"(34 = 34%)로 받는다.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EwCalc = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 성공 확률 p(0~1)인 일을 n번 했을 때 한 번 이상 성공할 확률. 아주 작은 p 에서도 자릿수를 잃지 않게 계산한다.
  function atLeastOnce(p, n) {
    if (!(n > 0) || !(p > 0)) return 0;
    if (p >= 1) return 1;
    return -Math.expm1(n * Math.log1p(-p));
  }
  // 한 번 이상 성공할 확률이 q 이상이 되는 가장 작은 횟수.
  function triesFor(p, q) {
    if (!(p > 0)) return Infinity;
    if (p >= 1) return 1;
    let n = Math.max(1, Math.ceil(Math.log1p(-q) / Math.log1p(-p) - 1e-9));
    while (atLeastOnce(p, n) < q) n++;                     // 반올림 오차로 하나 모자랄 때
    return n;
  }

  // ── 강화 ────────────────────────────────────────────────────
  // rows[i] = +i 단계에서 주문서 1장을 썼을 때의 { destroy, stay, up1, up2 } (퍼센트).
  // 가정: 파괴되면 같은 start 단계의 새 장비로 다시 시작한다. 목표를 넘는 결과(+2)는 목표에 닿은 것으로 친다.
  //       표의 "-1단계"는 전부 비어 있어 다루지 않는다(자료를 뽑을 때 값이 생기면 빌드가 멈춘다).
  function enhance(rows, start, target) {
    if (!Number.isInteger(start) || !Number.isInteger(target) || start < 0 || target > rows.length || start >= target) return null;
    const P = [];            // P[i]: +i 에서 파괴 없이 목표에 닿을 확률
    const U = [];            // U[i]: +i 에서 끝(목표 또는 파괴)까지 쓰는 주문서 수의 평균
    const get = (arr, j, done) => (j >= target ? done : arr[j]);
    for (let i = target - 1; i >= start; i--) {
      const r = rows[i];
      const move = 1 - r.stay / 100;                       // 유지가 아닌 결과가 나올 확률
      if (!(move > 0)) return null;
      P[i] = (r.up1 / 100 * get(P, i + 1, 1) + r.up2 / 100 * get(P, i + 2, 1)) / move;
      U[i] = (1 + r.up1 / 100 * get(U, i + 1, 0) + r.up2 / 100 * get(U, i + 2, 0)) / move;
    }
    const p = P[start];
    if (!(p > 0)) return null;

    // 장비 한 개가 각 단계를 밟을 확률(reach)과 그 단계에서 쓰는 주문서 수의 평균(uses)
    const reach = new Array(target + 2).fill(0);
    reach[start] = 1;
    const steps = [];
    for (let i = start; i < target; i++) {
      const r = rows[i];
      const move = 1 - r.stay / 100;
      const uses = reach[i] / move;
      reach[i + 1] += uses * r.up1 / 100;
      reach[i + 2] += uses * r.up2 / 100;
      steps.push({
        level: i, destroy: r.destroy, stay: r.stay, up1: r.up1, up2: r.up2,
        pFromHere: P[i],                                   // 이 단계에서 출발하면 목표에 닿을 확률
        reach: reach[i],                                   // 장비 한 개가 이 단계까지 올 확률
        scrolls: uses / p,                                 // 목표 1개를 얻기까지 이 단계에서 쓰는 주문서 수의 평균
      });
    }
    return {
      pSuccess: p,
      itemsMean: 1 / p,                                    // 목표 1개를 얻기까지 쓰는 장비 수의 평균(마지막에 성공한 1개 포함)
      brokenMean: 1 / p - 1,                               // 그중 깨지는 장비
      scrollsPerItem: U[start],
      scrollsMean: U[start] / p,
      overshoot: target < rows.length ? reach[target + 1] / p : 0,   // 성공했을 때 목표보다 한 단계 위에서 끝날 확률
      items50: triesFor(p, 0.5), items90: triesFor(p, 0.9), items99: triesFor(p, 0.99),
      steps,
    };
  }

  // ── 소환 ────────────────────────────────────────────────────
  // 가정: 1회씩 독립 추첨(공식 설명 그대로). 누적 보상으로 받는 소환권에서 나오는 것은 확률에 넣지 않는다.
  function summonChance(pct, n) { return atLeastOnce(pct / 100, n); }
  function summonExpected(pct, n) { return n > 0 ? n * pct / 100 : 0; }
  function summonGrades(grades, n) {
    let above = 0;                                         // 표는 높은 등급부터 적혀 있다
    return grades.map((g) => {
      above += g.pct;
      return { grade: g.grade, pct: g.pct, expected: summonExpected(g.pct, n), chance: summonChance(g.pct, n), chanceOrBetter: summonChance(Math.min(above, 100), n) };
    });
  }
  // already 번 쌓인 상태에서 n번 더 소환할 때 새로 받는 누적 보상. (already, already + n] 구간의 고비를 모은다.
  function summonRewards(milestones, cycle, already, n) {
    const from = Math.max(0, Math.floor(already) || 0);
    const to = from + Math.max(0, Math.floor(n) || 0);
    const list = [];
    const push = (base, rewards) => { for (const m of rewards) { const at = base + m.at; if (at > from && at <= to) list.push({ at, reward: m.reward, count: m.count }); } };
    push(0, milestones);
    if (cycle && cycle.length > 0) {
      const firstBase = Math.max(cycle.after, cycle.after + Math.floor((from - cycle.after) / cycle.length) * cycle.length);
      for (let base = firstBase; base < to; base += cycle.length) push(base, cycle.rewards);
    }
    const total = new Map();
    for (const m of list) total.set(m.reward, (total.get(m.reward) || 0) + m.count);
    let next = milestones.find((m) => m.at > to) || null;  // 다음에 받을 보상
    if (!next && cycle && cycle.length > 0) {
      const base = cycle.after + Math.floor((to - cycle.after) / cycle.length) * cycle.length;
      const m = cycle.rewards.find((x) => base + x.at > to);
      if (m) next = { at: base + m.at, reward: m.reward, count: m.count };
    }
    return { list, totals: [...total].map(([reward, count]) => ({ reward, count })), next };
  }

  // ── 제작(스킬북) ────────────────────────────────────────────
  // 시도마다 successPct 로 독립 성공. copies 권을 다 만들 때까지의 시도 횟수(음이항분포).
  // pity = { fails, same }: 실패가 fails 번 쌓이면 같은 책을 확정으로 주는 규칙이 표에 있을 때만 최악 횟수에 반영한다.
  function craft(successPct, copies, pity) {
    const p = successPct / 100;
    const k = Math.floor(copies);
    if (!(p > 0) || !(k >= 1)) return null;
    const worst = pity && pity.same && pity.fails > 0 ? k * pity.fails : (p >= 1 ? k : Infinity);
    if (p >= 1) return { p, copies: k, mean: k, q50: k, q90: k, q99: k, worst };
    const wants = [0.5, 0.9, 0.99];
    const got = [];
    let logPmf = k * Math.log(p);                          // 정확히 n번째 시도에서 k권째가 나올 확률(로그)
    let cdf = 0;
    const logQ = Math.log1p(-p);
    for (let n = k; got.length < wants.length; n++) {
      cdf += Math.exp(logPmf);
      while (got.length < wants.length && cdf >= wants[got.length] - 1e-12) got.push(n);
      logPmf += Math.log(n) - Math.log(n - k + 1) + logQ;
      if (n > k / p * 60 + 5000) { while (got.length < wants.length) got.push(n); }   // 안전장치(닿을 일 없음)
    }
    return { p, copies: k, mean: k / p, q50: got[0], q90: got[1], q99: got[2], worst };
  }

  return { atLeastOnce, triesFor, enhance, summonChance, summonExpected, summonGrades, summonRewards, craft };
});
