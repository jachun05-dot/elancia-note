// 소야 가게 명부 — 체험판 들머리. 화면은 x-soya.js 의 것을 그대로 쓰고(write:true 라 등록·고치기·기록까지 열린다), 여기서는 주소(#/…)만 읽어 넘긴다.
//   #/  ·  #/find/<글자>  ·  #/item/<도감 id | ~이름>  ·  #/map/<지도 번호>  ·  #/shop/<번호>  ·  #/new[/<지도>]  ·  #/edit/<번호>  ·  #/log
(function () {
  'use strict';
  const app = document.getElementById('app');
  const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  const OPEN = new Set(['find', 'item', 'map', 'shop', 'new', 'edit', 'log']);
  function route() {
    const seg = location.hash.replace(/^#/, '').split('?')[0].split('/').filter(Boolean).map(decode);
    const parts = seg.length && !OPEN.has(seg[0]) ? ['x', 'soya', 'none'] : ['x', 'soya', ...seg];
    if (!window.EwSoya) { app.textContent = '화면을 펼치지 못했습니다. 새로 고쳐 보세요.'; return; }
    window.EwSoya.mount(app, parts, { write: true, base: '#', nb: false }).catch(() => {
      app.innerHTML = '<p class="empty">화면을 펼치지 못했습니다. 새로 고쳐 보세요.</p>';
    });
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);
  route();

  // "처음 상태로": 이 기기에 적어 둔 체험판 내용을 지우고 보기용 가게만 남긴다.
  const reset = document.getElementById('demo-reset');
  if (reset) {
    reset.addEventListener('click', () => {
      if (!window.confirm('체험판에 적은 것을 모두 지우고 처음 상태로 돌릴까요?')) return;
      if (window.EwSoyaDemo) window.EwSoyaDemo.reset();
      if (location.hash && location.hash !== '#/') location.hash = '#/';
      location.reload();
    });
  }
})();
