window.__ModuleLoader__.load({
  id: '@agnostic-harness/dsh-bridge',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useState, useCallback } = React;
    const ENDPOINT = '/api/agnostic-harness/state';

    const dictionaries = {
      en: {
        bridge: 'Agnostic Harness', active: 'active', paused: 'paused',
        calls: '{n} calls', tokens: '{n} tokens', cached: '{n}% cached',
        details: 'Agnostic Harness status', project: 'Project', state: 'State',
        goal: 'Goal', sessionUsage: 'This session in DeepSeek Harness',
        input: 'Uncached input', output: 'Output', cacheRead: 'Input served from cache',
        cacheHit: 'Cache hit', total: 'Total', callsLabel: 'Model calls',
        tiers: 'Live tier activity', managers: 'Managers', workers: 'Workers',
        working: '{n} working', primed: '{n} resting', bank: '{n}/{m} in bank',
        lookups: 'Harness lookups', lookupValue: '{calls} calls · {chars} characters returned', failed: '{n} failed',
        noUsage: 'No model calls recorded for this session yet.',
        open: 'Show Agnostic Harness details', close: 'Hide Agnostic Harness details',
      },
      zh: {
        bridge: 'Agnostic Harness', active: '运行中', paused: '已暂停',
        calls: '{n} 次调用', tokens: '{n} 个令牌', cached: '{n}% 已缓存',
        details: 'Agnostic Harness 状态', project: '项目', state: '状态',
        goal: '目标', sessionUsage: '本次 DeepSeek Harness 会话',
        input: '未缓存输入', output: '输出', cacheRead: '缓存读取的输入',
        cacheHit: '缓存命中', total: '合计', callsLabel: '模型调用',
        tiers: '实时层级活动', managers: '管理者', workers: '工作者',
        working: '{n} 工作中', primed: '{n} 待命', bank: '人才库 {n}/{m}',
        lookups: 'Harness 查询', lookupValue: '{calls} 次调用 · 返回 {chars} 字符', failed: '{n} 次失败',
        noUsage: '本次会话尚未记录模型调用。',
        open: '显示 Agnostic Harness 详情', close: '隐藏 Agnostic Harness 详情',
      },
    };

    function compact(value) {
      const n = Number(value) || 0;
      if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 0 : 1) + 'B';
      if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
      if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'k';
      return String(Math.round(n));
    }
    const fill = (template, values) => template.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? '');

    function HarnessDock({ sessionId, t }) {
      const [entry, setEntry] = useState(null);
      const [open, setOpen] = useState(false);
      const [hover, setHover] = useState(false);
      const toggle = useCallback(() => setOpen((v) => !v), []);

      useEffect(() => {
        if (!sessionId) { setEntry(null); return undefined; }
        let live = true;
        let pending = false;
        const load = async () => {
          if (pending || document.visibilityState === 'hidden') return;
          pending = true;
          try {
            const response = await fetch(`${ENDPOINT}?sessionId=${encodeURIComponent(sessionId)}`, {
              credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' },
            });
            if (!response.ok) { if (live) setEntry(null); return; }
            const payload = await response.json();
            const next = Array.isArray(payload?.attached) ? payload.attached[0] ?? null : null;
            if (live) setEntry(next);
          } catch { /* DSH may be reloading its Host; keep the last healthy reading. */ }
          finally { pending = false; }
        };
        void load();
        const timer = window.setInterval(load, 3000);
        const visibility = () => { if (document.visibilityState === 'visible') void load(); };
        document.addEventListener('visibilitychange', visibility);
        return () => { live = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', visibility); };
      }, [sessionId]);

      if (!entry) return null;
      const usage = entry.usage || {};
      const panel = entry.panel;
      const lookupStats = entry.tools || {};
      const active = !panel || panel.on !== false;
      const hasUsage = (usage.calls || 0) > 0;
      const cache = typeof usage.cacheHitPercent === 'number' ? Math.round(usage.cacheHitPercent) : null;
      const stateColor = active ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-warn-primary)';
      const muted = 'var(--dsw-alias-label-secondary)';
      const surface = 'var(--dsw-alias-bg-layer-1)';
      const border = 'var(--dsw-alias-border-l1)';
      const mono = { fontVariantNumeric: 'tabular-nums' };
      const pillParts = [
        h('span', { key: 'dot', 'aria-hidden': true, style: { width: '6px', height: '6px', borderRadius: '999px', background: stateColor, flex: 'none' } }),
        h('span', { key: 'name', style: { color: 'var(--dsw-alias-label-primary)', fontWeight: 550 } }, t('bridge')),
        h('span', { key: 'sep1', 'aria-hidden': true, style: { opacity: 0.55 } }, '·'),
        h('span', { key: 'project', style: { ...mono, overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '26ch' } }, entry.name),
      ];
      if (hasUsage) pillParts.push(
        h('span', { key: 'sep2', 'aria-hidden': true, style: { opacity: 0.55 } }, '·'),
        h('span', { key: 'tokens', style: mono }, fill(t('tokens'), { n: compact(usage.totalTokens) })),
      );
      if (cache !== null && cache > 0) pillParts.push(
        h('span', { key: 'sep3', 'aria-hidden': true, style: { opacity: 0.55 } }, '·'),
        h('span', { key: 'cache', style: mono }, fill(t('cached'), { n: cache })),
      );

      const row = (label, value) => h('div', { key: label, style: { display: 'flex', justifyContent: 'space-between', gap: '24px', padding: '3px 0' } }, [
        h('dt', { key: 't', style: { color: muted } }, label),
        h('dd', { key: 'd', style: { margin: 0, ...mono, textAlign: 'right' } }, value),
      ]);
      const details = open ? h('section', {
        'aria-label': t('details'),
        style: {
          width: 'min(460px, calc(100vw - 32px))', maxWidth: '100%', boxSizing: 'border-box', padding: '12px 14px',
          background: surface, border: `1px solid ${border}`, borderRadius: '10px', color: 'var(--dsw-alias-label-primary)',
          fontSize: '12px', lineHeight: '18px', textAlign: 'left', whiteSpace: 'normal',
        },
      }, [
        h('div', { key: 'head', style: { display: 'flex', gap: '8px', alignItems: 'baseline', marginBottom: '7px' } }, [
          h('strong', { key: 'title', style: { fontWeight: 600 } }, t('details')),
          h('span', { key: 'state', style: { color: stateColor, marginLeft: 'auto' } }, active ? t('active') : t('paused')),
        ]),
        h('dl', { key: 'project', style: { margin: '0 0 8px', paddingBottom: '7px', borderBottom: `1px solid ${border}` } }, [
          row(t('project'), entry.name),
          entry.goal ? row(t('goal'), entry.goal) : null,
        ].filter(Boolean)),
        hasUsage ? h('dl', { key: 'usage', style: { margin: '0 0 8px', paddingBottom: '7px', borderBottom: panel ? `1px solid ${border}` : 'none' } }, [
          h('div', { key: 'ut', style: { color: muted, marginBottom: '3px' } }, t('sessionUsage')),
          row(t('callsLabel'), compact(usage.calls)),
          row(t('total'), compact(usage.totalTokens)),
          row(t('input'), compact(usage.inputTokens)),
          row(t('cacheRead'), compact(usage.cacheReadTokens)),
          cache !== null ? row(t('cacheHit'), `${cache}%`) : null,
          row(t('output'), compact(usage.outputTokens)),
        ].filter(Boolean)) : h('div', { key: 'empty', style: { color: muted, marginBottom: panel ? '8px' : 0 } }, t('noUsage')),
        (lookupStats.calls || 0) > 0 ? h('dl', { key: 'lookups', style: { margin: '0 0 8px', paddingBottom: '7px', borderBottom: panel ? `1px solid ${border}` : 'none' } }, [
          row(t('lookups'), `${fill(t('lookupValue'), { calls: compact(lookupStats.calls), chars: compact(lookupStats.outputChars) })}${(lookupStats.failed || 0) > 0 ? ` · ${fill(t('failed'), { n: compact(lookupStats.failed) })}` : ''}`),
        ]) : null,
        panel ? h('dl', { key: 'tiers', style: { margin: 0 } }, [
          h('div', { key: 'tt', style: { color: muted, marginBottom: '3px' } }, t('tiers')),
          row(t('managers'), `${fill(t('working'), { n: panel.tiers?.manager?.working ?? 0 })} · ${fill(t('primed'), { n: panel.tiers?.manager?.primed ?? 0 })}`),
          row(t('workers'), `${fill(t('working'), { n: panel.tiers?.worker?.working ?? 0 })} · ${fill(t('primed'), { n: panel.tiers?.worker?.primed ?? 0 })}`),
          row(t('bank'), fill(t('bank'), { n: panel.bank?.count ?? 0, m: panel.bank?.places ?? 0 })),
        ]) : null,
      ].filter(Boolean)) : null;

      return h('div', {
        'data-agnostic-harness-bridge': 'true',
        style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '6px', padding: '4px 0 0', minWidth: 0, maxWidth: '100%' },
      }, [
        h('button', {
          key: 'pill', type: 'button', 'aria-expanded': open, 'aria-label': open ? t('close') : t('open'), title: open ? t('close') : t('open'),
          onClick: toggle, onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false),
          style: {
            display: 'inline-flex', alignItems: 'center', gap: '6px', maxWidth: '100%', minWidth: 0, padding: '2px 8px',
            border: `1px solid ${open || hover ? border : 'transparent'}`, borderRadius: '999px',
            background: open || hover ? surface : 'transparent', color: muted, font: 'inherit',
            fontSize: '12px', lineHeight: '18px', cursor: 'pointer', whiteSpace: 'nowrap', transition: 'background 120ms ease, border-color 120ms ease',
          },
        }, pillParts),
        details,
      ].filter(Boolean));
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register('agnostic-harness', dictionaries), 'agnostic-harness: locale');
        const t = ctx.locale.bind('agnostic-harness');
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock', id: 'agnostic-harness', order: 20, label: 'Agnostic Harness',
          inject: () => ({ t }),
        }, HarnessDock));
      },
    };
  },
});
