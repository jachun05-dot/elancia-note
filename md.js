// 아주 작은 마크다운 표시기.
// 글은 웹에서 조사한 내용이라 믿을 수 없는 입력으로 본다:
//   1) 본문 전체를 먼저 HTML 이스케이프하고  2) 그 뒤에 우리가 정한 꼬리표만 붙인다.
// 지원: ## ### 제목, 문단, - 목록, 1. 목록, 표, **굵게**, `코드`, [글자](주소), > 인용, ---
(function (root) {
  'use strict';

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

  // 이미 이스케이프된 한 줄에 글자 꾸밈을 입힌다.
  function inline(t) {
    const codes = [];
    t = t.replace(/`([^`]+)`/g, (m, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
    t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
      if (/^https?:\/\//i.test(url)) return `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
      if (/^#\/[^\s]*$/.test(url)) return `<a href="${url}">${label}</a>`;   // 사이트 안쪽 주소
      return `${label} (${url})`;                                             // 그 밖(javascript: 등)은 글자로만
    });
    t = t.replace(/\*\*([^*]+(?:\*[^*]+)*)\*\*/g, '<strong>$1</strong>');
    t = t.replace(/\(\s*미확인\s*\)/g, '<span class="unsure">미확인</span>');
    return t.replace(/\u0000(\d+)\u0000/g, (m, i) => `<code>${codes[+i]}</code>`);
  }

  function splitRow(line) {
    return line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
  }

  function tableHtml(head, rows) {
    const tr = (cells, tag) => `<tr>${cells.map((c) => `<${tag}>${inline(c)}</${tag}>`).join('')}</tr>`;
    return `<div class="table-wrap" tabindex="0"><table>${head ? `<thead>${tr(head, 'th')}</thead>` : ''}`
      + `<tbody>${rows.map((r) => tr(r, 'td')).join('')}</tbody></table></div>`;
  }

  function listHtml(items, ordered) {
    const tag = ordered ? 'ol' : 'ul';
    return `<${tag}>${items.map((it) => `<li${it.sub ? ' class="sub"' : ''}>${inline(it.text)}</li>`).join('')}</${tag}>`;
  }

  const LIST = /^(\s*)(?:[-*]|(\d+)[.)])\s+(.*)$/;
  const isBlockStart = (l) => /^(#{1,4}\s|```|\s*\||&gt;)/.test(l) || LIST.test(l) || /^\s*(-{3,}|\*{3,})\s*$/.test(l);

  // hooks.table(head, rows, heading) / hooks.list(items, ordered, heading) 가 글자를 돌려주면 그것을 쓴다.
  // 넘겨받는 칸·항목 글자는 이미 이스케이프된 상태다.
  function render(src, hooks) {
    hooks = hooks || {};
    const lines = esc(String(src || '').replace(/\u0000/g, '').replace(/\r\n?/g, '\n')).split('\n');
    const out = [];
    let heading = '';
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      let m;
      if (!line.trim()) { i++; continue; }

      if (/^```/.test(line)) {
        const buf = [];
        for (i++; i < lines.length && !/^```/.test(lines[i]); i++) buf.push(lines[i]);
        i++;
        out.push(`<pre><code>${buf.join('\n')}</code></pre>`);
        continue;
      }
      if ((m = line.match(/^(#{1,4})\s+(.*?)\s*#*$/))) {
        const level = Math.max(2, m[1].length);
        heading = m[2];
        out.push(`<h${level}>${inline(m[2])}</h${level}>`);
        i++; continue;
      }
      if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { out.push('<hr>'); i++; continue; }

      if (/^\s*\|/.test(line)) {
        let rows = [];
        while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(splitRow(lines[i++]));
        let head = null;
        if (rows.length > 1 && rows[1].every((c) => /^:?-+:?$/.test(c))) { head = rows[0]; rows = rows.slice(2); }
        const custom = hooks.table && hooks.table(head, rows, heading);
        out.push(typeof custom === 'string' ? custom : tableHtml(head, rows));
        continue;
      }

      if (/^&gt;/.test(line)) {
        const buf = [];
        while (i < lines.length && /^&gt;/.test(lines[i])) buf.push(lines[i++].replace(/^&gt;\s?/, ''));
        out.push(`<blockquote>${buf.filter((b) => b.trim()).map(inline).join('<br>')}</blockquote>`);
        continue;
      }

      if ((m = line.match(LIST))) {
        const ordered = m[2] !== undefined;
        const items = [];
        while (i < lines.length) {
          const lm = lines[i].match(LIST);
          if (lm) {
            const sub = lm[1].length >= 2;
            if (!sub && (lm[2] !== undefined) !== ordered) break;      // 목록 종류가 바뀌면 새 목록
            items.push({ text: lm[3], sub });
          } else if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && items.length) {
            items[items.length - 1].text += ' ' + lines[i].trim();     // 들여 쓴 이어지는 줄
          } else break;
          i++;
        }
        const custom = hooks.list && hooks.list(items, ordered, heading);
        out.push(typeof custom === 'string' ? custom : listHtml(items, ordered));
        continue;
      }

      const buf = [line];
      for (i++; i < lines.length && lines[i].trim() && !isBlockStart(lines[i]); i++) buf.push(lines[i]);
      out.push(`<p>${buf.map((b) => inline(b.trim())).join('<br>')}</p>`);
    }
    return out.join('\n');
  }

  root.EwMd = { render, inline, esc };
})(typeof window !== 'undefined' ? window : globalThis);
