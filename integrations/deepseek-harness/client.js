window.__ModuleLoader__.load({
  id: '@agnostic-harness/dsh-bridge',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useState, useCallback, useRef, useId } = React;
    const ENDPOINT = '/api/agnostic-harness/state';
    const POLL_MS = 3000;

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
        agents: 'Agents', agentsTitle: 'Live agents', agentsBrand: 'AGNOSTIC HARNESS',
        agentsNote: 'Recorded roles · unassigned sessions shown separately', agentsDialog: 'Live agents by assigned tier',
        agentsTrigger: 'Agents — {running} running of {total} live',
        agentsTriggerPartial: 'Agents — {running} running · {total} DSH live · named roster unavailable',
        agentsLivePartial: '{n} DSH live',
        agentsRunning: '{n} running', agentsIdle: '{n} idle', agentsUnknown: '{n} unknown',
        agentsNone: 'No live agents', agentsLive: '{n} live',
        agentsTier1: 'Judgment', agentsTier2: 'Orchestration', agentsTier3: 'Execution',
        agentsRole1: 'Lead', agentsRole2: 'Managers', agentsRole3: 'Workers',
        agentsTierButton: 'Tier {n}, {title}: {summary}, {count} live',
        agentsTierGroup: '{title} agents', agentsEmpty: 'No Tier {n} agents are active',
        agentsAgent: '{status} agent {id}', agentsOrigin: 'origin {value}',
        agentsSource: 'source {value}', agentsReportsTo: 'reports to {id}',
        agentsStatusRunning: 'Running', agentsStatusIdle: 'Idle', agentsStatusUnknown: 'Status unknown',
        namedWorking: '{n} working', namedPrimed: '{n} primed', namedSummoned: '{n} summoned',
        agentsUnassigned: 'Delegated sessions · no assigned tier',
        namedGroup: 'Named Harness minds · {n}', namedLoading: 'Reading the named Harness roster…',
        namedUnavailable: 'Named Harness roster unavailable',
        namedLoadingShort: 'Reading named roster…', namedUnavailableShort: 'Named roster unavailable',
        agentsTierButtonPartial: 'Tier {n}, {title}: {summary}, {count} known live',
        namedStateWorking: 'Working', namedStatePrimed: 'Primed', namedStateSummoned: 'Summoned',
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
        agents: '智能体', agentsTitle: '实时智能体', agentsBrand: 'AGNOSTIC HARNESS',
        agentsNote: '已记录角色 · 未分配层级的工作会话单独列出', agentsDialog: '按已分配层级查看实时智能体',
        agentsTrigger: '智能体 — {total} 个实时中 {running} 个运行中',
        agentsTriggerPartial: '智能体 — {running} 个运行中 · {total} 个 DSH 实时 · 具名名册不可用',
        agentsLivePartial: '{n} 个 DSH 实时',
        agentsRunning: '{n} 个运行中', agentsIdle: '{n} 个空闲', agentsUnknown: '{n} 个状态未知',
        agentsNone: '暂无实时智能体', agentsLive: '{n} 个实时',
        agentsTier1: '判断', agentsTier2: '编排', agentsTier3: '执行',
        agentsRole1: '主导', agentsRole2: '管理者', agentsRole3: '工作者',
        agentsTierButton: '第 {n} 层，{title}：{summary}，{count} 个实时',
        agentsTierGroup: '{title}智能体', agentsEmpty: '第 {n} 层暂无活跃的智能体',
        agentsAgent: '{status}智能体 {id}', agentsOrigin: '来源类型 {value}',
        agentsSource: '接入方式 {value}', agentsReportsTo: '汇报给 {id}',
        agentsStatusRunning: '运行中', agentsStatusIdle: '空闲', agentsStatusUnknown: '状态未知',
        namedWorking: '{n} 个工作中', namedPrimed: '{n} 个待命', namedSummoned: '{n} 个已应召',
        agentsUnassigned: '受委托的会话 · 尚未分配层级',
        namedGroup: '具名 Harness 成员 · {n}', namedLoading: '正在读取具名 Harness 名册…',
        namedUnavailable: '具名 Harness 名册暂不可用',
        namedLoadingShort: '正在读取具名名册…', namedUnavailableShort: '具名名册不可用',
        agentsTierButtonPartial: '第 {n} 层，{title}：{summary}，已知 {count} 个实时',
        namedStateWorking: '工作中', namedStatePrimed: '待命', namedStateSummoned: '已应召',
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
    const compareId = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

    // One polling loop per requested session feeds both the composer dock and the
    // Session-header agent menu. The last good reading survives a transient fetch
    // failure; an explicit non-OK response clears it.
    const stores = new Map();
    function normalizeRoster(raw) {
      if (!Array.isArray(raw)) return [];
      const seen = new Set();
      const list = [];
      for (const item of raw) {
        if (!item || typeof item.id !== 'string' || !item.id || seen.has(item.id)) continue;
        seen.add(item.id);
        list.push({
          id: item.id,
          parentId: typeof item.parentId === 'string' && item.parentId ? item.parentId : null,
          depth: Number.isInteger(item.depth) && item.depth >= 0 ? item.depth : 0,
          origin: typeof item.origin === 'string' ? item.origin.slice(0, 32) : null,
          status: item.status === 'running' || item.status === 'idle' ? item.status : 'unknown',
          source: typeof item.source === 'string' ? item.source.slice(0, 32) : null,
          assignedTier: item.assignedTier === 'manager' ? 2 : item.assignedTier === 'worker' ? 3 : null,
        });
      }
      return list;
    }
    function normalizePayload(payload) {
      const attached = payload && Array.isArray(payload.attached) ? payload.attached : [];
      const namedRoster = payload && payload.namedRoster && typeof payload.namedRoster === 'object' ? payload.namedRoster : null;
      return { attached, roster: normalizeRoster(payload && payload.roster), namedRoster };
    }
    function normalizeNamed(raw) {
      const status = raw && (raw.status === 'ready' || raw.status === 'loading' || raw.status === 'unavailable') ? raw.status : 'unavailable';
      const list = [];
      if (status === 'ready' && raw && Array.isArray(raw.agents)) {
        for (const row of raw.agents) {
          if (!row || typeof row.name !== 'string' || !row.name.trim()) continue;
          if (!['manager', 'worker', 'artist', 'dreamer'].includes(row.tier) || row.state === 'banked') continue;
          const persona = row.personality && typeof row.personality === 'object' ? row.personality : {};
          list.push({
            name: row.name.trim().slice(0, 120), tier: row.tier, tierNumber: row.tier === 'manager' ? 2 : 3,
            field: typeof row.field === 'string' ? row.field.slice(0, 120) : '',
            state: ['working', 'primed', 'summoned'].includes(row.state) ? row.state : 'unknown',
            who: typeof persona.who === 'string' ? persona.who.slice(0, 160) : '',
            drive: typeof persona.drive === 'string' ? persona.drive.slice(0, 160) : '',
            source: typeof row.source === 'string' ? row.source.slice(0, 32) : 'h-roster',
          });
        }
        const rank = { working: 0, summoned: 1, primed: 2, unknown: 3 };
        list.sort((a, b) => (rank[a.state] - rank[b.state]) || compareId(a.name, b.name));
      }
      const rawWorkspace = status === 'ready' && raw && raw.workspace && typeof raw.workspace === 'object' ? raw.workspace : {};
      const workspace = {
        name: typeof rawWorkspace.name === 'string' ? rawWorkspace.name.slice(0, 160) : null,
        harness: typeof rawWorkspace.harness === 'string' ? rawWorkspace.harness.slice(0, 160) : null,
        folder: typeof rawWorkspace.folder === 'string' ? rawWorkspace.folder.slice(0, 160) : null,
      };
      return { status, workspace: status === 'ready' ? workspace : null, agents: list };
    }
    function useHarnessPayload(sessionId) {
      const [payload, setPayload] = useState(null);
      useEffect(() => {
        if (!sessionId || typeof fetch !== 'function') { setPayload(null); return undefined; }
        let store = stores.get(sessionId);
        if (!store) { store = { payload: null, listeners: new Set(), timer: null, pending: false }; stores.set(sessionId, store); }
        const listener = (value) => setPayload(value);
        store.listeners.add(listener);
        if (store.payload !== null) listener(store.payload);
        const deliver = (value) => {
          store.payload = value;
          for (const fn of [...store.listeners]) fn(value);
        };
        const load = async () => {
          if (store.pending || !store.listeners.size || document.visibilityState === 'hidden') return;
          store.pending = true;
          try {
            const response = await fetch(`${ENDPOINT}?sessionId=${encodeURIComponent(sessionId)}`, {
              credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' },
            });
            if (!store.listeners.size) return;
            if (!response.ok) { deliver(null); return; }
            let json;
            try { json = await response.json(); } catch { return; /* keep the last healthy reading */ }
            if (store.listeners.size) deliver(normalizePayload(json));
          } catch { /* DSH may be reloading its Host; keep the last healthy reading. */ }
          finally { store.pending = false; }
        };
        if (!store.timer) {
          store.load = load;
          store.timer = window.setInterval(() => { void store.load(); }, POLL_MS);
          store.onVisibility = () => { if (document.visibilityState === 'visible') void store.load(); };
          document.addEventListener('visibilitychange', store.onVisibility);
          void load();
        }
        return () => {
          store.listeners.delete(listener);
          if (store.listeners.size === 0) {
            window.clearInterval(store.timer);
            document.removeEventListener('visibilitychange', store.onVisibility);
            if (stores.get(sessionId) === store) stores.delete(sessionId);
          }
        };
      }, [sessionId]);
      return payload;
    }

    function HarnessDock({ sessionId, t }) {
      const payload = useHarnessPayload(sessionId);
      const entry = payload && Array.isArray(payload.attached) ? payload.attached.find((item) => item && item.sessionId === sessionId) || null : null;
      const [open, setOpen] = useState(false);
      const [hover, setHover] = useState(false);
      const toggle = useCallback(() => setOpen((v) => !v), []);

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
        h('span', { key: 'name', style: { color: 'var(--dsw-alias-label-primary)', fontWeight: 550 } }, entry.harness || t('bridge')),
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

    // ---- Agnostic Harness live agent tiers ---------------------------------
    // Provider topology proves who delegates to whom, not who holds Harness
    // authority. The human-facing root is the workspace Tier 1. Other live
    // sessions move to Tier 2/3 only after the root records an explicit role.
    // Named minds already carry their recorded role in h roster.
    function deriveTiers(roster) {
      const tiers = { 1: [], 2: [], 3: [], unassigned: [] };
      const rank = { running: 0, idle: 1, unknown: 2 };
      for (const agent of roster) {
        if (agent.depth === 0) tiers[1].push(agent);
        else if (agent.assignedTier === 2 || agent.assignedTier === 3) tiers[agent.assignedTier].push(agent);
        else tiers.unassigned.push(agent);
      }
      const order = (a, b) => (rank[a.status] - rank[b.status]) || (a.depth - b.depth) || compareId(a.id, b.id);
      tiers[1].sort(order); tiers[2].sort(order); tiers[3].sort(order); tiers.unassigned.sort(order);
      return tiers;
    }
    function defaultTier(tiers) {
      for (const tier of [1, 2, 3]) if (tiers[tier].length > 0) return tier;
      return 0;
    }
    function shortId(value) {
      const text = String(value ?? '');
      if (text.length <= 16) return text;
      return '…' + text.slice(-15);
    }
    function statusLabel(t, status) {
      return t(status === 'running' ? 'agentsStatusRunning' : status === 'idle' ? 'agentsStatusIdle' : 'agentsStatusUnknown');
    }
    function summarize(t, list, named = [], fallback = null) {
      const counts = { running: 0, working: 0, idle: 0, primed: 0, summoned: 0, unknown: 0 };
      for (const agent of list) counts[agent.status in counts ? agent.status : 'unknown'] += 1;
      for (const mind of named) counts[mind.state in counts ? mind.state : 'unknown'] += 1;
      const parts = [];
      if (counts.running) parts.push(fill(t('agentsRunning'), { n: counts.running }));
      if (counts.working) parts.push(fill(t('namedWorking'), { n: counts.working }));
      if (counts.idle) parts.push(fill(t('agentsIdle'), { n: counts.idle }));
      if (counts.primed) parts.push(fill(t('namedPrimed'), { n: counts.primed }));
      if (counts.summoned) parts.push(fill(t('namedSummoned'), { n: counts.summoned }));
      if (counts.unknown) parts.push(fill(t('agentsUnknown'), { n: counts.unknown }));
      return parts.length ? parts.join(' · ') : (fallback ?? t('agentsNone'));
    }
    const TIER_META = [
      { n: 1, titleKey: 'agentsTier1', roleKey: 'agentsRole1' },
      { n: 2, titleKey: 'agentsTier2', roleKey: 'agentsRole2' },
      { n: 3, titleKey: 'agentsTier3', roleKey: 'agentsRole3' },
    ];
    function measureMenu(trigger) {
      const viewportWidth = typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1024;
      const viewportHeight = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 768;
      const margin = 12, gap = 8;
      const width = Math.min(384, viewportWidth - margin * 2);
      const rect = trigger && typeof trigger.getBoundingClientRect === 'function' ? trigger.getBoundingClientRect() : null;
      const anchor = rect || { top: 48, bottom: 76, right: viewportWidth - margin * 2 };
      const right = Math.max(margin, Math.min(viewportWidth - margin, anchor.right));
      const left = Math.max(margin, Math.min(right - width, viewportWidth - width - margin));
      const anchorTop = Math.max(margin, anchor.top);
      const anchorBottom = Math.min(viewportHeight - margin, anchor.bottom);
      const spaceBelow = viewportHeight - anchorBottom - gap - margin;
      const spaceAbove = anchorTop - gap - margin;
      const above = spaceBelow < 240 && spaceAbove > spaceBelow;
      const maxHeight = Math.max(120, Math.min(620, above ? spaceAbove : spaceBelow));
      return above
        ? { left, width, bottom: Math.max(margin, viewportHeight - anchorTop + gap), maxHeight, above: true }
        : { left, width, top: Math.max(margin, anchorBottom + gap), maxHeight, above: false };
    }
    function orbitMark() {
      return h('svg', { key: 'mark', className: 'ah-ah-mark', viewBox: '0 0 20 20', width: 16, height: 16, fill: 'none', 'aria-hidden': true, focusable: 'false' }, [
        h('g', { key: 'orbits', className: 'ah-ah-orbit', stroke: 'currentColor', strokeWidth: '0.9' }, [
          h('ellipse', { key: 'o1', cx: 10, cy: 10, rx: 8, ry: 2.9, opacity: 0.55 }),
          h('ellipse', { key: 'o2', cx: 10, cy: 10, rx: 8, ry: 2.9, transform: 'rotate(60 10 10)', opacity: 0.36 }),
          h('ellipse', { key: 'o3', cx: 10, cy: 10, rx: 8, ry: 2.9, transform: 'rotate(120 10 10)', opacity: 0.36 }),
        ]),
        h('g', { key: 'nodes', fill: 'currentColor' }, [
          h('circle', { key: 'n1', cx: 10, cy: 2.8, r: 1.55 }),
          h('circle', { key: 'n2', cx: 3.55, cy: 14.8, r: 1.55 }),
          h('circle', { key: 'n3', cx: 16.45, cy: 14.8, r: 1.55 }),
        ]),
      ]);
    }
    function chevron() {
      return h('svg', { key: 'chev', className: 'ah-ah-chev', viewBox: '0 0 12 12', width: 13, height: 13, fill: 'none', 'aria-hidden': true, focusable: 'false' },
        h('path', { d: 'M3 4.5 6 7.5 9 4.5', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' }));
    }

    const AGENTS_CSS = `
.ah-ah-root { display: inline-flex; align-items: center; min-width: 0; color: var(--dsw-alias-label-secondary); font-family: inherit; }
.ah-ah-trigger { appearance: none; -webkit-appearance: none; display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 6px 0 7px; box-sizing: border-box; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 18px; font-weight: 500; white-space: nowrap; cursor: pointer; transition: background 140ms ease, border-color 140ms ease, color 140ms ease; }
.ah-ah-trigger:hover { color: var(--dsw-alias-label-primary); background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 78%, transparent); border-color: var(--dsw-alias-border-l1); }
.ah-ah-trigger[aria-expanded="true"] { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); border-color: var(--dsw-alias-border-l1); }
.ah-ah-trigger:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.ah-ah-mark { display: block; flex: none; width: 16px; height: 16px; overflow: visible; color: currentColor; }
.ah-ah-trigger[data-running="true"] .ah-ah-mark { color: var(--dsw-alias-state-success-primary); }
.ah-ah-orbit { transform-origin: 10px 10px; transform-box: view-box; }
.ah-ah-trigger[data-running="true"] .ah-ah-orbit { animation: ah-ah-spin 11s linear infinite; }
.ah-ah-label { display: block; }
.ah-ah-count { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; min-width: 27px; height: 18px; padding: 0 5px; border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 18px; font-weight: 600; font-variant-numeric: tabular-nums; letter-spacing: 0.01em; }
.ah-ah-trigger[aria-expanded="true"] .ah-ah-count { color: var(--dsw-alias-label-primary); }
.ah-ah-panel { box-sizing: border-box; display: flex; flex-direction: column; overflow: hidden; text-align: left; color: var(--dsw-alias-label-primary); background-color: var(--dsw-alias-bg-layer-1); background-image: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-label-primary) 3%, transparent), transparent 96px); border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; box-shadow: 0 24px 56px -24px rgba(0, 0, 0, 0.42), 0 8px 20px -12px rgba(0, 0, 0, 0.22), inset 0 1px 0 color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); font-family: inherit; font-size: 12px; line-height: 18px; animation: ah-ah-enter 180ms cubic-bezier(0.2, 0.75, 0.25, 1) both; }
.ah-ah-panel[data-side="above"] { animation-name: ah-ah-enter-up; }
.ah-ah-head { flex: none; display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 13px 14px 11px 15px; border-bottom: 1px solid var(--dsw-alias-border-l1); background: color-mix(in srgb, var(--dsw-alias-label-primary) 2%, transparent); }
.ah-ah-head-text { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ah-ah-title-row { display: flex; align-items: baseline; flex-wrap: wrap; column-gap: 8px; row-gap: 1px; min-width: 0; }
.ah-ah-eyebrow { color: var(--dsw-alias-label-secondary); font-size: 9px; line-height: 14px; font-weight: 650; letter-spacing: 0.11em; opacity: 0.8; white-space: nowrap; }
.ah-ah-title { color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 18px; font-weight: 620; letter-spacing: -0.005em; }
.ah-ah-note { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; }
.ah-ah-live { flex: none; display: inline-flex; align-items: center; gap: 5px; height: 20px; padding: 0 8px; box-sizing: border-box; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 18px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.ah-ah-livedot { width: 5px; height: 5px; border-radius: 999px; background: currentColor; opacity: 0.6; }
.ah-ah-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 6px; scrollbar-width: thin; scrollbar-color: var(--dsw-alias-border-l1) transparent; }
.ah-ah-body::-webkit-scrollbar { width: 8px; }
.ah-ah-body::-webkit-scrollbar-track { background: transparent; }
.ah-ah-body::-webkit-scrollbar-thumb { background: var(--dsw-alias-border-l1); border-radius: 999px; border: 2px solid transparent; background-clip: padding-box; }
.ah-ah-item + .ah-ah-item { margin-top: 2px; }
.ah-ah-tier { appearance: none; -webkit-appearance: none; width: 100%; box-sizing: border-box; display: flex; align-items: center; gap: 10px; padding: 8px 9px 8px 8px; border: 1px solid transparent; border-radius: 10px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; text-align: left; cursor: pointer; transition: background 140ms ease, border-color 140ms ease; }
.ah-ah-tier:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); }
.ah-ah-tier[aria-expanded="true"] { background: color-mix(in srgb, var(--dsw-alias-label-primary) 4.5%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-border-l1) 78%, transparent); }
.ah-ah-tier:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
.ah-ah-num { flex: none; width: 26px; height: 26px; box-sizing: border-box; display: grid; place-items: center; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 86%, transparent); color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 26px; font-weight: 650; letter-spacing: 0.04em; font-variant-numeric: tabular-nums; transition: color 140ms ease, border-color 140ms ease; }
.ah-ah-tier[aria-expanded="true"] .ah-ah-num { color: var(--dsw-alias-label-primary); border-color: color-mix(in srgb, var(--dsw-alias-label-primary) 26%, var(--dsw-alias-border-l1)); }
.ah-ah-tier-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.ah-ah-tier-title-row { display: flex; align-items: baseline; gap: 7px; min-width: 0; }
.ah-ah-tier-title { color: var(--dsw-alias-label-primary); font-size: 12.5px; line-height: 18px; font-weight: 600; letter-spacing: -0.002em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ah-ah-role { flex: none; color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 16px; opacity: 0.82; white-space: nowrap; }
.ah-ah-summary { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ah-ah-tier-tail { flex: none; display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-secondary); }
.ah-ah-tier-count { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; min-width: 22px; height: 19px; padding: 0 6px; border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 19px; font-weight: 600; font-variant-numeric: tabular-nums; }
.ah-ah-tier[aria-expanded="true"] .ah-ah-tier-count { color: var(--dsw-alias-label-primary); }
.ah-ah-chev { flex: none; display: block; width: 13px; height: 13px; color: var(--dsw-alias-label-secondary); transition: transform 220ms cubic-bezier(0.2, 0.75, 0.25, 1); }
.ah-ah-tier[aria-expanded="true"] .ah-ah-chev { transform: rotate(180deg); }
.ah-ah-region { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 260ms cubic-bezier(0.2, 0.75, 0.25, 1); }
.ah-ah-region[data-open="true"] { grid-template-rows: 1fr; }
.ah-ah-region-inner { overflow: hidden; min-height: 0; }
.ah-ah-region-content { padding: 3px 4px 10px 12px; opacity: 0; transform: translateY(-4px); transition: opacity 170ms ease, transform 220ms cubic-bezier(0.2, 0.75, 0.25, 1); }
.ah-ah-region[data-open="true"] .ah-ah-region-content { opacity: 1; transform: translateY(0); }
.ah-ah-agent { display: flex; align-items: center; gap: 9px; min-width: 0; padding: 7px 8px; border-radius: 9px; transition: background 120ms ease; }
.ah-ah-agent:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 3%, transparent); }
.ah-ah-dot { position: relative; flex: none; width: 7px; height: 7px; border-radius: 999px; background: var(--dsw-alias-label-secondary); opacity: 0.82; }
.ah-ah-agent[data-status="running"] .ah-ah-dot, .ah-ah-agent[data-status="working"] .ah-ah-dot { background: var(--dsw-alias-state-success-primary); opacity: 1; }
.ah-ah-agent[data-status="unknown"] .ah-ah-dot, .ah-ah-agent[data-status="summoned"] .ah-ah-dot { background: var(--dsw-alias-state-warn-primary); opacity: 1; }
.ah-ah-agent[data-status="running"] .ah-ah-dot::after, .ah-ah-agent[data-status="working"] .ah-ah-dot::after { content: ''; position: absolute; inset: -1px; border-radius: 999px; box-shadow: 0 0 0 0 color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, transparent); animation: ah-ah-pulse 2.4s ease-out infinite; }
.ah-ah-agent-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.ah-ah-agent-id { color: var(--dsw-alias-label-primary); font-family: ui-monospace, 'SFMono-Regular', 'Cascadia Mono', Consolas, monospace; font-size: 11.5px; line-height: 17px; font-weight: 550; letter-spacing: -0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ah-ah-agent-meta { display: flex; align-items: center; flex-wrap: wrap; column-gap: 5px; row-gap: 0; color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 15px; opacity: 0.9; }
.ah-ah-sep { opacity: 0.55; }
.ah-ah-parent { font-family: ui-monospace, 'SFMono-Regular', 'Cascadia Mono', Consolas, monospace; font-size: 10px; }
.ah-ah-state { flex: none; color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 16px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.ah-ah-agent[data-status="running"] .ah-ah-state, .ah-ah-agent[data-status="working"] .ah-ah-state { color: var(--dsw-alias-state-success-primary); }
.ah-ah-agent[data-status="unknown"] .ah-ah-state, .ah-ah-agent[data-status="summoned"] .ah-ah-state { color: var(--dsw-alias-state-warn-primary); }
.ah-ah-named { margin-top: 5px; padding-top: 7px; border-top: 1px solid color-mix(in srgb, var(--dsw-alias-border-l1) 76%, transparent); }
.ah-ah-unassigned { margin-top: 4px; padding-top: 8px; border-top: 1px solid color-mix(in srgb, var(--dsw-alias-border-l1) 76%, transparent); }
.ah-ah-unassigned-head { padding: 1px 8px 4px; color: var(--dsw-alias-label-secondary); font-size: 9.5px; line-height: 14px; font-weight: 650; letter-spacing: 0.075em; text-transform: uppercase; opacity: 0.86; }
.ah-ah-named-label { padding: 1px 8px 4px; color: var(--dsw-alias-label-secondary); font-size: 9.5px; line-height: 14px; font-weight: 650; letter-spacing: 0.085em; text-transform: uppercase; opacity: 0.82; }
.ah-ah-named-name-row { display: flex; align-items: baseline; flex-wrap: wrap; column-gap: 7px; row-gap: 1px; min-width: 0; }
.ah-ah-named-name { color: var(--dsw-alias-label-primary); font-size: 12.5px; line-height: 17px; font-weight: 600; letter-spacing: -0.002em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.ah-ah-field { color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.ah-ah-persona { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; opacity: 0.86; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.ah-ah-notice { margin: 5px 4px 3px; padding: 7px 8px; box-sizing: border-box; border: 1px dashed var(--dsw-alias-border-l1); border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 2%, transparent); color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; }
.ah-ah-empty { display: flex; align-items: center; gap: 9px; box-sizing: border-box; min-height: 38px; padding: 5px 8px 7px; color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 17px; }
.ah-ah-empty-mark { flex: none; width: 7px; height: 7px; box-sizing: border-box; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-label-primary) 2.5%, transparent); }
@keyframes ah-ah-spin { to { transform: rotate(360deg); } }
@keyframes ah-ah-pulse { 0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, transparent); } 70%, 100% { box-shadow: 0 0 0 5px transparent; } }
@keyframes ah-ah-enter { from { opacity: 0; transform: translateY(-4px) scale(0.985); } to { opacity: 1; transform: translateY(0) scale(1); } }
@keyframes ah-ah-enter-up { from { opacity: 0; transform: translateY(4px) scale(0.985); } to { opacity: 1; transform: translateY(0) scale(1); } }
@media (prefers-reduced-motion: reduce) {
  .ah-ah-trigger .ah-ah-orbit, .ah-ah-trigger[data-running="true"] .ah-ah-orbit, .ah-ah-agent[data-status="running"] .ah-ah-dot::after, .ah-ah-agent[data-status="working"] .ah-ah-dot::after, .ah-ah-panel, .ah-ah-chev, .ah-ah-region, .ah-ah-region-content, .ah-ah-tier, .ah-ah-agent { animation: none !important; transition: none !important; }
  .ah-ah-region-content { transform: none !important; }
}
`;

    function AgentsMenu({ roster, namedRoster, t, Portal, harnessName }) {
      const list = normalizeRoster(roster);
      const tiers = deriveTiers(list);
      const named = normalizeNamed(namedRoster);
      const namedByTier = { 1: [], 2: [], 3: [] };
      for (const mind of named.agents) namedByTier[mind.tierNumber].push(mind);
      const running = list.filter((agent) => agent.status === 'running').length + named.agents.filter((mind) => mind.state === 'working').length;
      const anyRunning = running > 0;
      const namedReady = named.status === 'ready' && named.workspace !== null;
      const totalKnown = list.length + (namedReady ? named.agents.length : 0);
      const [open, setOpen] = useState(false);
      // undefined = follow the default tier; 0 = explicitly collapsed; 1..3 = chosen tier.
      const [selection, setSelection] = useState(undefined);
      const [position, setPosition] = useState(null);
      const triggerRef = useRef(null);
      const panelRef = useRef(null);
      const focusOnOpen = useRef(false);
      const reactId = useId();
      const baseId = String(reactId ?? '').replace(/[^A-Za-z0-9_-]/g, '') || 'ah';
      const panelId = `ah-ah-panel-${baseId}`;
      const fallback = defaultTier(tiers);
      const activeTier = selection === undefined ? fallback : selection;
      const triggerText = fill(t(namedReady ? 'agentsTrigger' : 'agentsTriggerPartial'), { running, total: totalKnown });

      const toggleOpen = useCallback(() => {
        if (open) { setOpen(false); return; }
        setSelection(undefined);
        focusOnOpen.current = true;
        setPosition(measureMenu(triggerRef.current));
        setOpen(true);
      }, [open]);

      useEffect(() => {
        if (!open) return undefined;
        const update = () => setPosition(measureMenu(triggerRef.current));
        update();
        window.addEventListener('resize', update);
        window.addEventListener('scroll', update, true);
        return () => { window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true); };
      }, [open]);

      useEffect(() => {
        if (!open) return undefined;
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return;
          setOpen(false);
          const trigger = triggerRef.current;
          if (trigger && typeof trigger.focus === 'function') trigger.focus();
        };
        const onPointerDown = (event) => {
          const target = event.target;
          const panel = panelRef.current;
          const trigger = triggerRef.current;
          if (panel && typeof panel.contains === 'function' && panel.contains(target)) return;
          if (trigger && typeof trigger.contains === 'function' && trigger.contains(target)) return;
          setOpen(false);
        };
        document.addEventListener('keydown', onKeyDown);
        document.addEventListener('pointerdown', onPointerDown, true);
        return () => {
          document.removeEventListener('keydown', onKeyDown);
          document.removeEventListener('pointerdown', onPointerDown, true);
        };
      }, [open]);

      useEffect(() => {
        if (!open || !focusOnOpen.current) return;
        focusOnOpen.current = false;
        const panel = panelRef.current;
        const target = panel && typeof panel.querySelector === 'function'
          ? panel.querySelector('.ah-ah-tier[aria-expanded="true"]') || panel.querySelector('.ah-ah-tier')
          : null;
        if (target && typeof target.focus === 'function' && document.activeElement !== target) {
          try { target.focus({ preventScroll: true }); } catch { target.focus(); }
        }
      }, [open]);

      const chooseTier = (tier) => setSelection(activeTier === tier ? 0 : tier);
      const style = h('style', { key: 'style' }, AGENTS_CSS);

      const trigger = h('button', {
        key: 'trigger', ref: triggerRef, type: 'button', className: 'ah-ah-trigger',
        'data-running': anyRunning ? 'true' : 'false',
        'aria-haspopup': 'dialog', 'aria-expanded': open, 'aria-controls': panelId,
        'aria-label': triggerText, title: triggerText, onClick: toggleOpen,
      }, [
        orbitMark(),
        h('span', { key: 'label', className: 'ah-ah-label' }, t('agents')),
        h('span', { key: 'count', className: 'ah-ah-count', 'aria-hidden': true }, `${running}/${totalKnown}`),
      ]);

      let overlay = null;
      if (open && position) {
        const panelStyle = {
          position: 'fixed', left: position.left, width: position.width, maxHeight: position.maxHeight, zIndex: 10000,
          ...(position.above ? { bottom: position.bottom, transformOrigin: 'bottom right' } : { top: position.top, transformOrigin: 'top right' }),
        };
        const panel = h('div', {
          key: 'panel', ref: panelRef, id: panelId, className: 'ah-ah-panel', role: 'dialog', 'aria-label': t('agentsDialog'),
          'data-side': position.above ? 'above' : 'below', style: panelStyle,
        }, [
          h('div', { key: 'head', className: 'ah-ah-head' }, [
            h('div', { key: 'text', className: 'ah-ah-head-text' }, [
              h('div', { key: 'title-row', className: 'ah-ah-title-row' }, [
                h('span', { key: 'brand', className: 'ah-ah-eyebrow' }, harnessName || t('bridge')),
                h('span', { key: 'title', className: 'ah-ah-title' }, t('agentsTitle')),
              ]),
              h('div', { key: 'note', className: 'ah-ah-note' }, t('agentsNote')),
            ]),
            h('span', { key: 'live', className: 'ah-ah-live' }, [
              h('span', { key: 'dot', className: 'ah-ah-livedot', 'aria-hidden': true }),
              fill(t(namedReady ? 'agentsLive' : 'agentsLivePartial'), { n: totalKnown }),
            ]),
          ]),
          h('div', { key: 'body', className: 'ah-ah-body' }, [...TIER_META.map((meta) => {
            const title = t(meta.titleKey);
            const tierList = tiers[meta.n];
            const namedList = namedByTier[meta.n];
            const totalCount = tierList.length + namedList.length;
            const expanded = activeTier === meta.n;
            const namedGap = meta.n > 1 && !namedReady;
            const summary = summarize(t, tierList, namedList, namedGap
              ? (named.status === 'loading' ? t('namedLoadingShort') : t('namedUnavailableShort')) : null);
            const regionId = `ah-ah-tier-${baseId}-${meta.n}`;
            const rows = tierList.map((agent) => {
              const label = statusLabel(t, agent.status);
              const a11y = [fill(t('agentsAgent'), { status: label, id: shortId(agent.id) })];
              if (agent.origin) a11y.push(fill(t('agentsOrigin'), { value: agent.origin }));
              if (agent.source) a11y.push(fill(t('agentsSource'), { value: agent.source }));
              if (meta.n > 1 && agent.parentId) a11y.push(fill(t('agentsReportsTo'), { id: shortId(agent.parentId) }));
              const metaParts = [];
              if (agent.origin) metaParts.push(h('span', { key: 'origin' }, agent.origin));
              if (agent.origin && agent.source) metaParts.push(h('span', { key: 'sep1', className: 'ah-ah-sep', 'aria-hidden': true }, '·'));
              if (agent.source) metaParts.push(h('span', { key: 'source' }, agent.source));
              if (meta.n > 1 && agent.parentId) {
                metaParts.push(h('span', { key: 'sep2', className: 'ah-ah-sep', 'aria-hidden': true }, '↳'));
                metaParts.push(h('span', { key: 'parent', className: 'ah-ah-parent' }, shortId(agent.parentId)));
              }
              return h('div', { key: agent.id, className: 'ah-ah-agent', role: 'listitem', 'data-status': agent.status, 'aria-label': a11y.join(', ') }, [
                h('span', { key: 'dot', className: 'ah-ah-dot', 'aria-hidden': true }),
                h('span', { key: 'main', className: 'ah-ah-agent-main' }, [
                  h('span', { key: 'id', className: 'ah-ah-agent-id' }, shortId(agent.id)),
                  metaParts.length ? h('span', { key: 'meta', className: 'ah-ah-agent-meta' }, metaParts) : null,
                ].filter(Boolean)),
                h('span', { key: 'state', className: 'ah-ah-state' }, label),
              ]);
            });
            const contentChildren = [];
            if (tierList.length) {
              contentChildren.push(h('div', { key: 'dsh-list', className: 'ah-ah-group', role: 'list', 'aria-label': fill(t('agentsTierGroup'), { title }) }, rows));
            }
            if (meta.n > 1 && namedReady && namedList.length) {
              const namedRows = namedList.map((mind, index) => {
                const stateLabel = t(mind.state === 'working' ? 'namedStateWorking' : mind.state === 'primed' ? 'namedStatePrimed' : mind.state === 'summoned' ? 'namedStateSummoned' : 'agentsStatusUnknown');
                const persona = mind.drive || mind.who;
                const aria = [mind.name, stateLabel, mind.field, persona].filter(Boolean).join(', ');
                return h('div', { key: `named-${index}-${mind.name}`, className: 'ah-ah-agent ah-ah-named-agent', role: 'listitem', 'data-status': mind.state, 'aria-label': aria }, [
                  h('span', { key: 'dot', className: 'ah-ah-dot', 'aria-hidden': true }),
                  h('span', { key: 'main', className: 'ah-ah-agent-main' }, [
                    h('span', { key: 'name-row', className: 'ah-ah-named-name-row' }, [
                      h('span', { key: 'name', className: 'ah-ah-named-name' }, mind.name),
                      mind.field ? h('span', { key: 'field', className: 'ah-ah-field' }, mind.field) : null,
                    ].filter(Boolean)),
                    persona ? h('span', { key: 'persona', className: 'ah-ah-persona' }, persona) : null,
                  ].filter(Boolean)),
                  h('span', { key: 'state', className: 'ah-ah-state' }, stateLabel),
                ]);
              });
              const scope = named.workspace.harness || named.workspace.name;
              const groupLabel = `${scope ? `${scope} · ` : ''}${fill(t('namedGroup'), { n: namedList.length })}`;
              contentChildren.push(h('div', { key: 'named', className: 'ah-ah-named' }, [
                h('div', { key: 'label', className: 'ah-ah-named-label' }, groupLabel),
                h('div', { key: 'list', className: 'ah-ah-group', role: 'list', 'aria-label': groupLabel }, namedRows),
              ]));
            }
            if (meta.n > 1 && !namedReady) {
              contentChildren.push(h('div', { key: 'named-notice', className: 'ah-ah-notice', role: 'status' },
                named.status === 'loading' ? t('namedLoading') : t('namedUnavailable')));
            }
            if (totalCount === 0 && (meta.n === 1 || namedReady)) {
              contentChildren.push(h('div', { key: 'empty', className: 'ah-ah-empty', role: 'status' }, [
                h('span', { key: 'mark', className: 'ah-ah-empty-mark', 'aria-hidden': true }),
                h('span', { key: 'text' }, fill(t('agentsEmpty'), { n: meta.n })),
              ]));
            }
            return h('div', { key: meta.n, className: 'ah-ah-item' }, [
              h('button', {
                key: 'tier', type: 'button', className: 'ah-ah-tier', 'aria-expanded': expanded, 'aria-controls': regionId,
                'aria-label': fill(t(namedGap ? 'agentsTierButtonPartial' : 'agentsTierButton'), { n: meta.n, title, summary, count: totalCount }),
                onClick: () => chooseTier(meta.n),
              }, [
                h('span', { key: 'num', className: 'ah-ah-num', 'aria-hidden': true }, `0${meta.n}`),
                h('span', { key: 'text', className: 'ah-ah-tier-text' }, [
                  h('span', { key: 'title-row', className: 'ah-ah-tier-title-row' }, [
                    h('span', { key: 'title', className: 'ah-ah-tier-title' }, title),
                    h('span', { key: 'role', className: 'ah-ah-role' }, t(meta.roleKey)),
                  ]),
                  h('span', { key: 'summary', className: 'ah-ah-summary' }, summary),
                ]),
                h('span', { key: 'tail', className: 'ah-ah-tier-tail' }, [
                  h('span', { key: 'count', className: 'ah-ah-tier-count', 'aria-hidden': true }, String(totalCount)),
                  chevron(),
                ]),
              ]),
              h('div', { key: 'region', id: regionId, className: 'ah-ah-region', 'data-open': expanded ? 'true' : 'false', 'aria-hidden': expanded ? undefined : 'true' }, [
                h('div', { key: 'inner', className: 'ah-ah-region-inner' }, [
                  h('div', { key: 'content', className: 'ah-ah-region-content' }, contentChildren),
                ]),
              ]),
            ]);
          }), tiers.unassigned.length ? h('div', { key: 'unassigned', className: 'ah-ah-unassigned' }, [
            h('div', { key: 'head', className: 'ah-ah-unassigned-head', role: 'heading', 'aria-level': 4 }, `${t('agentsUnassigned')} · ${tiers.unassigned.length}`),
            h('div', { key: 'list', className: 'ah-ah-group', role: 'list', 'aria-label': t('agentsUnassigned') }, tiers.unassigned.map((agent) => {
              const label = statusLabel(t, agent.status);
              return h('div', { key: agent.id, className: 'ah-ah-agent', role: 'listitem', 'data-status': agent.status }, [
                h('span', { key: 'dot', className: 'ah-ah-dot', 'aria-hidden': true }),
                h('span', { key: 'main', className: 'ah-ah-agent-main' }, [
                  h('span', { key: 'id', className: 'ah-ah-agent-id' }, shortId(agent.id)),
                  h('span', { key: 'meta', className: 'ah-ah-agent-meta' }, [agent.origin, agent.source, agent.parentId ? `↳ ${shortId(agent.parentId)}` : null].filter(Boolean).join(' · ')),
                ]),
                h('span', { key: 'state', className: 'ah-ah-state' }, label),
              ]);
            })),
          ]) : null].filter(Boolean)),
        ]);
        overlay = Portal ? h(Portal, { key: 'portal' }, panel) : panel;
      }

      return h(React.Fragment, null, style,
        h('span', { key: 'root', className: 'ah-ah-root', 'data-agnostic-agents': 'true' }, trigger),
        overlay);
    }

    function AgentsControl(props) {
      const usePortal = props.useDocumentPortal;
      if (typeof usePortal === 'function') return h(AgentsPortal, props);
      return h(AgentsMenu, { ...props, Portal: null });
    }
    function AgentsPortal(props) {
      const Portal = props.useDocumentPortal();
      return h(AgentsMenu, { ...props, Portal });
    }
    function HarnessAgents(props) {
      const { sessionId, t } = props;
      const payload = useHarnessPayload(sessionId);
      const entry = payload && Array.isArray(payload.attached) ? payload.attached.find((item) => item && item.sessionId === sessionId) : null;
      if (!entry) return null;
      return h(AgentsControl, {
        key: sessionId, sessionId, t, roster: payload.roster || [], namedRoster: payload.namedRoster || null,
        harnessName: entry.harness || t('bridge'), useDocumentPortal: props.useDocumentPortal,
      });
    }

    const api = {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register('agnostic-harness', dictionaries), 'agnostic-harness: locale');
        const t = ctx.locale.bind('agnostic-harness');
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock', id: 'agnostic-harness', order: 20, label: 'Agnostic Harness',
          inject: () => ({ t }),
        }, HarnessDock));
        // Right-aligned Session-header utilities: lead the row with a distinct id so
        // the built-in subagent/session controls remain registered and intact.
        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities', id: 'agnostic-harness-agents', order: -20, label: t('agents'),
          inject: () => ({ t }),
        }, HarnessAgents));
      },
    };
    Object.defineProperty(api, '__internals', {
      value: { dictionaries, deriveTiers, defaultTier, shortId, normalizeRoster, normalizeNamed, AgentsMenu, HarnessAgents, HarnessDock, AGENTS_CSS },
    });
    return api;
  },
});
