/**
 * token-meter-local — browser half (plain JavaScript, ModuleLoader bundle).
 *
 * Registers the "Token 用量" settings section:
 *   1. Time-range switcher (今日 / 近 7 天 / 近 30 天 / 全部).
 *   2. Metric cards: 总消耗、输入（读取）、输出（写入）、缓存命中、缓存写入、调用次数。
 *   3. GitHub-contribution-style heatmap of the last 53 weeks — the more tokens
 *      a day consumed, the bluer its tile.
 *   4. Per-session consumption ranking, covering archived and deleted sessions
 *      (statistics live in the token_meter_local storage domain, not session logs).
 *
 * Data comes from the host half over same-origin HTTP:
 *   GET  /api/token-meter-local/stats
 *   POST /api/token-meter-local/reset
 */

(function () {
  'use strict';

  window.__ModuleLoader__.load({
    id: '@eater-altria/token-meter-local',
    factory: function (require) {
      var module = { exports: {} };
      var exports = module.exports;
      Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

      var React = require('react');
      var h = React.createElement;
      var useState = React.useState;
      var useEffect = React.useEffect;
      var useRef = React.useRef;

      var API_BASE = '/api/token-meter-local';
      var CSS_ID = 'token-meter-local-styles';

      var CSS_TEXT = [
        '.tm-page { display: flex; flex-direction: column; gap: 20px; padding: 4px 0 16px 0; width: 100%; box-sizing: border-box; }',
        '.tm-page * { box-sizing: border-box; }',
        '.tm-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }',
        '.tm-title { font-size: 16px; font-weight: 600; color: var(--dsw-alias-label-primary, #0f1115); display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }',
        '.tm-title-note { font-size: 11px; font-weight: 400; color: var(--dsw-alias-label-tertiary, #86909c); }',
        '.tm-ranges { display: inline-flex; border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1)); border-radius: 16px; overflow: hidden; background: var(--dsw-alias-bg-module-platform, #f5f6f7); }',
        '.tm-range { border: none; background: transparent; color: var(--dsw-alias-label-secondary, #61666b); padding: 5px 14px; font-size: 12px; cursor: pointer; transition: all .12s; }',
        '.tm-range:hover { color: var(--dsw-alias-label-primary, #0f1115); }',
        '.tm-range.tm-on { background: var(--dsw-alias-brand-primary, #3b82f6); color: #fff; font-weight: 600; }',
        '.tm-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(138px, 1fr)); gap: 10px; }',
        '.tm-card { border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.08)); border-radius: 12px; padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; background: var(--dsw-alias-bg-base, #fff); }',
        '.tm-card-label { font-size: 11px; color: var(--dsw-alias-label-tertiary, #86909c); }',
        '.tm-card-value { font-size: 20px; font-weight: 650; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-primary, #0f1115); line-height: 1.2; }',
        '.tm-card-sub { font-size: 10px; color: var(--dsw-alias-label-tertiary, #86909c); font-variant-numeric: tabular-nums; }',
        '.tm-card.tm-hero { border-color: var(--dsw-alias-brand-primary, #3b82f6); background: rgba(59,130,246,.07); }',
        '.tm-card.tm-hero .tm-card-value { color: var(--dsw-alias-brand-primary, #3b82f6); }',
        '.tm-section-label { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary, #61666b); margin-bottom: 10px; }',
        '.tm-heat-scroll { overflow-x: auto; padding: 10px 4px 8px 4px; }',
        '.tm-heat-months { display: inline-flex; gap: 3px; margin-bottom: 4px; }',
        '.tm-heat-month { width: 11px; flex: none; font-size: 9px; color: var(--dsw-alias-label-tertiary, #86909c); white-space: nowrap; overflow: visible; }',
        '.tm-heat { display: inline-flex; gap: 3px; }',
        '.tm-week { display: flex; flex-direction: column; gap: 3px; }',
        '.tm-cell { width: 11px; height: 11px; border-radius: 2.5px; background: var(--dsw-alias-bg-module-platform, rgba(0,0,0,.06)); }',
        '.tm-cell.l1 { background: #bcd4f6; }',
        '.tm-cell.l2 { background: #7aa8f0; }',
        '.tm-cell.l3 { background: #3d7de0; }',
        '.tm-cell.l4 { background: #0f4fc4; }',
        '.tm-legend { display: flex; align-items: center; gap: 4px; font-size: 10px; color: var(--dsw-alias-label-tertiary, #86909c); margin-top: 6px; justify-content: flex-end; }',
        '.tm-legend .tm-cell { width: 10px; height: 10px; }',
        '.tm-table-wrap { overflow-x: auto; }',
        '.tm-table { width: 100%; border-collapse: collapse; font-size: 12px; color: var(--dsw-alias-label-primary, #0f1115); }',
        '.tm-table th { text-align: right; font-weight: 500; color: var(--dsw-alias-label-tertiary, #86909c); padding: 6px 8px; border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1)); font-size: 11px; white-space: nowrap; }',
        '.tm-table th:first-child, .tm-table td:first-child { text-align: left; }',
        '.tm-table td { text-align: right; padding: 6px 8px; border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.05)); font-variant-numeric: tabular-nums; white-space: nowrap; }',
        '.tm-sid { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; }',
        '.tm-muted { color: var(--dsw-alias-label-tertiary, #86909c); font-size: 12px; padding: 8px 0; }',
        '.tm-reset { border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12)); background: transparent; color: var(--dsw-alias-label-secondary, #61666b); border-radius: 14px; padding: 5px 14px; font-size: 11px; cursor: pointer; transition: all .12s; }',
        '.tm-reset:hover { color: var(--dsw-alias-label-primary, #0f1115); }',
        '.tm-reset.tm-danger { border-color: var(--dsw-alias-state-error-primary, #dc2626); color: var(--dsw-alias-state-error-primary, #dc2626); }',
      ].join('\n');

      function injectStyles() {
        if (document.querySelector('style[data-plugin-css="' + CSS_ID + '"]')) return;
        var tag = document.createElement('style');
        tag.setAttribute('data-plugin-css', CSS_ID);
        tag.textContent = CSS_TEXT;
        document.head.appendChild(tag);
      }

      // ---- formatting helpers ----
      function pad2(n) { return String(n).padStart(2, '0'); }
      function dayKeyOf(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
      function totalOf(r) { return (r.input || 0) + (r.output || 0) + (r.cacheRead || 0) + (r.cacheWrite || 0); }
      function fmt(n) {
        if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
        if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
        if (n >= 1e4) return (n / 1e3).toFixed(1) + 'k';
        return String(n);
      }
      function fmtFull(n) {
        try { return Number(n || 0).toLocaleString(); } catch (e) { return String(n); }
      }

      var RANGES = [
        { id: 'today', label: '今日', days: 1 },
        { id: '7d', label: '近 7 天', days: 7 },
        { id: '30d', label: '近 30 天', days: 30 },
        { id: 'all', label: '全部', days: 0 },
      ];

      function rangeStartKey(rangeId) {
        var r = RANGES.find(function (x) { return x.id === rangeId; }) || RANGES[2];
        if (r.days === 0) return null;
        var d = new Date();
        d.setHours(0, 0, 0, 0);
        d.setDate(d.getDate() - (r.days - 1));
        return dayKeyOf(d);
      }

      // ---- components ----
      function Card(props) {
        return h('div', { className: 'tm-card' + (props.hero ? ' tm-hero' : '') },
          h('div', { className: 'tm-card-label' }, props.label),
          h('div', { className: 'tm-card-value', title: fmtFull(props.value) }, fmt(props.value)),
          props.sub !== undefined ? h('div', { className: 'tm-card-sub' }, props.sub) : null);
      }

      function Heatmap(props) {
        var scrollRef = useRef(null);
        // Keep the latest (rightmost) weeks in view: pin the scrollport to the
        // right edge when the section mounts. Mount-only on purpose — re-pinning
        // on every 5s refresh would fight the user scrolling back through history.
        useEffect(function () {
          var el = scrollRef.current;
          if (el) el.scrollLeft = el.scrollWidth;
        }, []);
        var byDay = {};
        props.days.forEach(function (d) {
          byDay[d.date] = d;
        });
        var today = new Date();
        today.setHours(0, 0, 0, 0);
        var weeks = 53;
        var cursor = new Date(today);
        cursor.setDate(cursor.getDate() - (weeks * 7 - 1));
        cursor.setDate(cursor.getDate() - cursor.getDay()); // align back to Sunday
        var columns = [];
        while (cursor <= today) {
          var col = [];
          for (var row = 0; row < 7; row++) {
            var key = dayKeyOf(cursor);
            var rec = byDay[key];
            col.push({ key: key, tokens: rec ? totalOf(rec) : 0, rec: rec || null, future: cursor > today });
            cursor.setDate(cursor.getDate() + 1);
          }
          columns.push(col);
        }
        // Absolute thresholds (daily total tokens): the deepest blue is reserved
        // for genuinely heavy days — 100M+ — so ordinary usage never maxes out.
        function levelOf(t) {
          if (t >= 1e8) return 4;  // ≥ 1 亿
          if (t >= 1e7) return 3;  // ≥ 1000 万
          if (t >= 1e6) return 2;  // ≥ 100 万
          if (t > 0) return 1;     // 有消耗
          return 0;
        }
        var lastMonth = -1;
        var monthLabels = columns.map(function (col) {
          var m = Number(col[0].key.slice(5, 7));
          if (m !== lastMonth) { lastMonth = m; return m + '月'; }
          return '';
        });
        return h('div', null,
          h('div', { className: 'tm-heat-scroll', ref: scrollRef },
            h('div', { className: 'tm-heat-months' }, monthLabels.map(function (label, i) {
              return h('div', { key: i, className: 'tm-heat-month' }, label);
            })),
            h('div', { className: 'tm-heat' }, columns.map(function (col, i) {
              return h('div', { key: i, className: 'tm-week' }, col.map(function (cell) {
                var tip = cell.key + '：' + fmtFull(cell.tokens) + ' tokens';
                if (cell.rec) {
                  tip += '（输入 ' + fmtFull(cell.rec.input) +
                    ' / 输出 ' + fmtFull(cell.rec.output) +
                    ' / 缓存命中 ' + fmtFull(cell.rec.cacheRead) +
                    ' / 调用 ' + fmtFull(cell.rec.calls) + ' 次）';
                }
                return h('div', {
                  key: cell.key,
                  className: 'tm-cell' + (cell.future ? '' : ' l' + levelOf(cell.tokens)),
                  style: cell.future ? { visibility: 'hidden' } : undefined,
                  title: tip,
                });
              }));
            }))),
          h('div', { className: 'tm-legend' }, '少',
            h('div', { className: 'tm-cell', title: '无消耗' }),
            h('div', { className: 'tm-cell l1', title: '< 100 万' }),
            h('div', { className: 'tm-cell l2', title: '≥ 100 万' }),
            h('div', { className: 'tm-cell l3', title: '≥ 1000 万' }),
            h('div', { className: 'tm-cell l4', title: '≥ 1 亿' }), '多'));
      }

      function SessionTable(props) {
        if (props.sessions.length === 0) {
          return h('div', { className: 'tm-muted' }, '该时间区间内没有会话消耗记录。');
        }
        return h('div', { className: 'tm-table-wrap' },
          h('table', { className: 'tm-table' },
            h('thead', null, h('tr', null,
              h('th', null, '会话'), h('th', null, '模型'), h('th', null, '调用'),
              h('th', null, '输入'), h('th', null, '输出'), h('th', null, '缓存命中'),
              h('th', null, '缓存写入'), h('th', null, '总消耗'), h('th', null, '最近活跃'))),
            h('tbody', null, props.sessions.slice(0, 50).map(function (s) {
              var sid = s.sessionId.length > 13
                ? s.sessionId.slice(0, 8) + '…' + s.sessionId.slice(-4)
                : s.sessionId;
              return h('tr', { key: s.sessionId },
                h('td', {
                  className: 'tm-sid',
                  title: s.sessionId + (s.purpose && s.purpose !== 'conversation' ? '（最近为 ' + s.purpose + ' 调用）' : ''),
                }, sid),
                h('td', null, s.model || '—'),
                h('td', null, fmtFull(s.calls)),
                h('td', null, fmt(s.input)),
                h('td', null, fmt(s.output)),
                h('td', null, fmt(s.cacheRead)),
                h('td', null, fmt(s.cacheWrite)),
                h('td', null, h('strong', null, fmt(totalOf(s)))),
                h('td', null, s.lastAt ? new Date(s.lastAt).toLocaleString() : '—'));
            }))));
      }

      function TokenMeterSection() {
        var _data = useState(null);
        var data = _data[0];
        var setData = _data[1];
        var _range = useState('30d');
        var range = _range[0];
        var setRange = _range[1];
        var _confirm = useState(false);
        var confirmReset = _confirm[0];
        var setConfirmReset = _confirm[1];

        function load() {
          fetch(API_BASE + '/stats', { cache: 'no-store' })
            .then(function (res) { return res.json(); })
            .then(function (body) { setData(body); })
            .catch(function () { /* keep last good snapshot */ });
        }

        useEffect(function () {
          load();
          var timer = setInterval(load, 5000);
          return function () { clearInterval(timer); };
        }, []);

        if (data === null) return h('div', { className: 'tm-muted' }, '正在加载 token 统计数据…');
        if (data.ready === false) {
          return h('div', { className: 'tm-muted' }, '统计存储尚未就绪（token_meter_local 域打开失败），请查看 Host 日志。');
        }

        var startKey = rangeStartKey(range);
        var days = startKey === null ? data.days : data.days.filter(function (d) { return d.date >= startKey; });
        var startTs = startKey === null ? 0 : new Date(startKey + 'T00:00:00').getTime();
        var sessions = data.sessions.filter(function (s) { return !s.lastAt || s.lastAt >= startTs; });

        var sum = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 0 };
        days.forEach(function (d) {
          sum.input += d.input; sum.output += d.output; sum.cacheRead += d.cacheRead;
          sum.cacheWrite += d.cacheWrite; sum.reasoning += d.reasoning; sum.calls += d.calls;
        });
        var grandTotal = totalOf(sum);
        var allGrand = data.days.reduce(function (acc, d) { return acc + totalOf(d); }, 0);
        var hitBase = sum.input + sum.cacheRead;
        var hitRate = hitBase > 0 ? Math.round((sum.cacheRead / hitBase) * 100) + '%' : '—';

        return h('div', { className: 'tm-page' },
          h('div', { className: 'tm-head' },
            h('div', { className: 'tm-title' }, 'Token 用量',
              h('span', { className: 'tm-title-note' }, '实时统计所有会话（含已归档 / 已删除），每 5 秒自动刷新')),
            h('div', { className: 'tm-ranges' }, RANGES.map(function (r) {
              return h('button', {
                key: r.id,
                className: 'tm-range' + (range === r.id ? ' tm-on' : ''),
                onClick: function () { setRange(r.id); },
              }, r.label);
            }))),
          h('div', { className: 'tm-cards' },
            h(Card, { label: '总消耗 Token', value: grandTotal, hero: true, sub: '计费口径：输入 + 缓存读 + 缓存写 + 输出' }),
            h(Card, { label: '输入（读取）', value: sum.input, sub: '未命中缓存的输入' }),
            h(Card, { label: '输出（写入）', value: sum.output, sub: '其中推理 ' + fmt(sum.reasoning) }),
            h(Card, { label: '缓存命中', value: sum.cacheRead, sub: '命中率 ' + hitRate }),
            h(Card, { label: '缓存写入', value: sum.cacheWrite, sub: '写入提示词缓存' }),
            h(Card, { label: '模型调用', value: sum.calls, sub: '含标题生成 / 压缩等辅助调用' })),
          h('div', null,
            h('div', { className: 'tm-section-label' },
              '每日消耗（近 53 周，瓷砖越蓝消耗越多；历史累计 ' + fmt(allGrand) + ' tokens）'),
            h(Heatmap, { days: data.days })),
          h('div', null,
            h('div', { className: 'tm-section-label' }, '会话消耗排行（该区间内有活动的会话，含已归档 / 已删除）'),
            h(SessionTable, { sessions: sessions })),
          h('div', null,
            h('button', {
              className: 'tm-reset' + (confirmReset ? ' tm-danger' : ''),
              onClick: function () {
                if (!confirmReset) { setConfirmReset(true); return; }
                setConfirmReset(false);
                fetch(API_BASE + '/reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
                  .then(load)
                  .catch(function () {});
              },
            }, confirmReset ? '再点一次确认清空全部统计' : '清空全部统计数据')));
      }

      function apply(ctx) {
        injectStyles();
        if (ctx && ctx.effect) {
          ctx.effect(function () {
            return function () {
              var styleTag = document.querySelector('style[data-plugin-css="' + CSS_ID + '"]');
              if (styleTag) styleTag.remove();
            };
          }, 'token-meter-local: styles');
        }
        if (ctx && ctx.slots) {
          ctx.slots.inject('settings.section', function () {
            return ctx.slots.register({
              name: 'settings.section', id: 'token-meter-local', order: 30,
              label: 'Token 用量',
            }, TokenMeterSection);
          });
        }
      }

      exports.apply = apply;
      exports.inject = ['slots'];
      exports.default = { apply: apply, inject: ['slots'] };

      return module.exports;
    }
  });
})();
