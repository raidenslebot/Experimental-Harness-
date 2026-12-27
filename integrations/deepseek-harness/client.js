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

    // Tier 0.5 controller panel. It lives entirely in the DeepSeek Harness frame via
    // the shell.overlay slot: no OS window, no console. The Host starts the worker when
    // the human runs the native /fixme command and this component mirrors its state.
    const TIER05_ENDPOINT = '/api/agnostic-harness/tier05/state';
    const TIER05_CSS = `
      .t05-scrim{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;pointer-events:auto;background:color-mix(in srgb,var(--dsw-alias-bg-base) 72%,transparent);backdrop-filter:blur(12px);font-family:var(--dsw-font-family,"Segoe UI",system-ui,sans-serif);animation:t05fade .22s ease-out}
      .t05-card{width:min(1000px,calc(100vw - 44px));height:min(740px,calc(100vh - 44px));display:flex;flex-direction:column;overflow:hidden;border-radius:22px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);box-shadow:0 34px 100px rgba(0,0,0,.52),0 0 0 1px color-mix(in srgb,var(--dsw-alias-brand-primary) 18%,transparent);animation:t05rise .25s cubic-bezier(.2,.8,.2,1)}
      .t05-head{display:flex;align-items:flex-start;justify-content:space-between;gap:24px;padding:28px 32px 22px;border-bottom:1px solid var(--dsw-alias-border-l1);background:linear-gradient(135deg,color-mix(in srgb,var(--dsw-alias-brand-primary) 9%,var(--dsw-alias-bg-layer-1)),var(--dsw-alias-bg-overlay) 68%)}
      .t05-headmain{min-width:0}
      .t05-kicker{display:flex;align-items:center;gap:10px;font:700 12px/1.2 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:.8px;color:var(--dsw-alias-brand-primary)}
      .t05-dot{width:9px;height:9px;border-radius:50%;background:var(--dsw-alias-state-error-primary);box-shadow:0 0 0 4px color-mix(in srgb,var(--dsw-alias-state-error-primary) 18%,transparent)}
      .t05-dot.t05-live{animation:t05pulse 1.6s ease-in-out infinite}
      .t05-alert{color:var(--dsw-alias-state-error-primary)}
      .t05-title{margin-top:12px;font-size:22px;line-height:1.25;font-weight:650;letter-spacing:-.25px;color:var(--dsw-alias-label-primary)}
      .t05-meta{margin-top:8px;font:500 12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
      .t05-status{flex:none;border-radius:999px;padding:7px 14px;font:700 11px/1.2 ui-monospace,Consolas,monospace;letter-spacing:.5px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-brand-primary)}
      .t05-status-completed{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 45%,var(--dsw-alias-border-l2))}
      .t05-status-error{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,var(--dsw-alias-border-l2))}
      .t05-body{flex:1;min-height:0;display:flex;flex-direction:column;padding:20px 28px 10px}
      .t05-bodyhead{display:flex;align-items:center;justify-content:space-between;padding:0 4px 10px;font:700 10.5px/1.2 ui-monospace,Consolas,monospace;letter-spacing:1px;color:var(--dsw-alias-label-secondary)}
      .t05-id{letter-spacing:0;font-weight:500;opacity:.8}
      .t05-log{flex:1;min-height:0;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;border-radius:14px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);padding:18px 20px;font:500 12.5px/1.62 ui-monospace,SFMono-Regular,Consolas,monospace;color:var(--dsw-alias-label-primary);tab-size:2;outline:none}
      .t05-log:focus-visible{box-shadow:0 0 0 2px var(--dsw-alias-brand-primary)}
      .t05-foot{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px 30px 22px;flex-wrap:wrap}
      .t05-stats{display:flex;gap:8px;flex-wrap:wrap}
      .t05-stat{display:flex;align-items:baseline;gap:7px;border-radius:9px;padding:6px 10px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);font:600 11px/1.2 ui-monospace,Consolas,monospace;color:var(--dsw-alias-label-secondary)}
      .t05-stat b{font-size:12.5px;color:var(--dsw-alias-label-primary);font-weight:700}
      .t05-footright{display:flex;align-items:center;gap:12px}
      .t05-saved{font-size:12px;color:var(--dsw-alias-label-secondary)}
      .t05-dismiss{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border-radius:9px;padding:7px 14px;font:600 12px/1.2 inherit;cursor:pointer}
      .t05-dismiss:hover{border-color:var(--dsw-alias-brand-primary)}
      .t05-dismiss:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
      @keyframes t05pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.45;transform:scale(.82)}}
      @keyframes t05fade{from{opacity:0}to{opacity:1}}
      @keyframes t05rise{from{opacity:0;transform:translateY(10px) scale(.985)}to{opacity:1;transform:translateY(0) scale(1)}}
      @media (prefers-reduced-motion:reduce){.t05-scrim,.t05-card,.t05-dot{animation:none!important}}
    `;
    function Tier05Overlay() {
      const [payload, setPayload] = useState(null);
      const [hidden, setHidden] = useState('');
      const [now, setNow] = useState(Date.now());
      const logRef = useRef(null);
      useEffect(() => {
        let alive = true;
        const load = () => { fetch(TIER05_ENDPOINT, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive) setPayload(j); }).catch(() => {}); };
        load();
        const timer = setInterval(load, 750);
        return () => { alive = false; clearInterval(timer); };
      }, []);
      useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
      const act = payload && payload.activation ? payload.activation : null;
      const activeId = act ? act.id : '';
      const state = act ? act.state : '';
      useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [activeId, act && act.logTail]);
      useEffect(() => {
        if (state !== 'completed') return undefined;
        const timer = setTimeout(() => setHidden(activeId), 9000);
        return () => clearTimeout(timer);
      }, [activeId, state]);
      if (!act || !payload.active || hidden === act.id) return h('div', { 'data-agnostic-harness-tier05': 'ready', role: 'status', style: { display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '2px 8px', borderRadius: '999px', color: 'var(--dsw-alias-label-secondary)', fontSize: '12px', lineHeight: '18px', maxWidth: '100%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } },
        h('span', { 'aria-hidden': true, style: { width: '6px', height: '6px', borderRadius: '999px', background: 'var(--dsw-alias-state-success-primary)', flex: 'none' } }),
        h('strong', { style: { color: 'var(--dsw-alias-label-primary)', fontWeight: 600 } }, 'Tier 0.5 ready'),
        h('span', null, 'Opus 5.6 · Extra high · type /fixme in the main composer to summon it here'));
      const running = state === 'running' || state === 'starting';
      const good = state === 'completed';
      const ended = act.endedAt || now;
      const secs = Math.max(0, Math.floor((ended - act.startedAt) / 1000));
      const clock = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
      const num = (n) => Number(n || 0).toLocaleString('en-US');
      const title = running ? 'Opus 5.6 has taken overarching control — diagnosing the Harness' : good ? 'Controller finished — report saved, panel closing' : 'Controller ended with an error';
      const status = running ? 'IN CONTROL' : good ? 'COMPLETE' : 'ENDED';
      const transcript = String(act.logTail || '').replace(/^\[claude-agent\] /gm, '').replace(/^__USAGE__.*$/gm, '').trim();
      const stat = (label, value) => h('span', { className: 't05-stat', key: label }, label, h('b', null, value));
      return h('div', { className: 't05-scrim' },
        h('style', null, TIER05_CSS),
        h('div', { className: 't05-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Tier 0.5 red-alert controller' },
          h('div', { className: 't05-head' },
            h('div', { className: 't05-headmain' },
              h('div', { className: 't05-kicker' }, h('span', { className: `t05-dot${running ? ' t05-live' : ''}` }), 'TIER 0.5', h('span', null, '·'), h('span', { className: 't05-alert' }, 'RED ALERT CONTROLLER')),
              h('div', { className: 't05-title' }, title),
              h('div', { className: 't05-meta' }, `${act.model}  ·  effort ${act.effort}  ·  direct Anthropic API  ·  ${act.root}`)),
            h('div', { className: `t05-status t05-status-${state}` }, status)),
          h('div', { className: 't05-body' },
            h('div', { className: 't05-bodyhead' }, h('span', null, 'LIVE CONTROLLER TRANSCRIPT'), h('span', { className: 't05-id' }, act.id)),
            h('div', { className: 't05-log', ref: logRef, tabIndex: 0 }, transcript || 'Waiting for the controller to begin…')),
          h('div', { className: 't05-foot' },
            h('div', { className: 't05-stats' }, stat('INPUT', num(act.tokens.input)), stat('OUTPUT', num(act.tokens.output)), stat('THINKING', num(act.tokens.thinking)), stat('STEPS', num(act.steps)), stat('ELAPSED', clock)),
            h('div', { className: 't05-footright' },
              h('span', { className: 't05-saved' }, running ? 'Self-closes when recovery work is complete' : good ? 'Closing automatically' : (act.error || 'See transcript')),
              running ? null : h('button', { className: 't05-dismiss', type: 'button', onClick: () => setHidden(act.id) }, state === 'error' ? 'Dismiss' : 'Close')))));
    }

    // Safe second design: a compact status strip INSIDE the normal composer dock.
    // It occupies only its own row, never a scrim/portal/fixed overlay, so every
    // other control in DSH stays clickable. Cancel is always present while running.
    const TIER05_CANCEL_ENDPOINT = '/api/agnostic-harness/tier05/cancel';
    const TIER05_MESSAGE_ENDPOINT = '/api/agnostic-harness/tier05/message';
    const TIER05_DOCK_CSS = `
      .t05d{width:100%;max-width:min(860px,100%);box-sizing:border-box;display:flex;flex-direction:column;gap:10px;padding:14px 16px 12px;border-radius:16px;border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 24%,var(--dsw-alias-border-l2));background:linear-gradient(135deg,color-mix(in srgb,var(--dsw-alias-brand-primary) 7%,var(--dsw-alias-bg-layer-1)),var(--dsw-alias-bg-layer-1) 62%);color:var(--dsw-alias-label-primary);box-shadow:0 6px 22px color-mix(in srgb,var(--dsw-alias-bg-base) 35%,transparent);font:13px/1.5 var(--dsw-font-family,"Segoe UI",system-ui,sans-serif);text-align:left}
      .t05d *{box-sizing:border-box}
      .t05d-idle{flex-direction:row;align-items:center;gap:8px;width:auto;max-width:100%;padding:5px 11px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);box-shadow:none;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;white-space:nowrap;overflow:hidden}
      .t05d-idle strong{color:var(--dsw-alias-label-primary);font-weight:600}
      .t05d-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}
      .t05d-kicker{display:flex;align-items:center;gap:7px;font:700 10.5px/1.2 ui-monospace,Consolas,monospace;letter-spacing:.8px;color:var(--dsw-alias-state-error-primary)}
      .t05d-dot{width:8px;height:8px;border-radius:999px;background:currentColor;flex:none}
      .t05d-live .t05d-dot{animation:t05dpulse 1.6s ease-in-out infinite;box-shadow:0 0 0 3px color-mix(in srgb,currentColor 16%,transparent)}
      @keyframes t05dpulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.4;transform:scale(.78)}}
      .t05d-title{margin-top:5px;font-size:16px;line-height:1.3;font-weight:650;letter-spacing:-.15px}
      .t05d-meta{margin-top:2px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
      .t05d-headright{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
      .t05d-pill{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 25%,var(--dsw-alias-border-l1));background:color-mix(in srgb,var(--dsw-alias-brand-primary) 8%,var(--dsw-alias-bg-layer-1));font:600 11px/18px ui-monospace,Consolas,monospace;font-variant-numeric:tabular-nums}
      .t05d-ghost{appearance:none;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:3px 9px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;cursor:pointer;transition:background 120ms ease,border-color 120ms ease,color 120ms ease}
      .t05d-ghost:hover{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary)}
      .t05d-ghost:focus-visible,.t05d-send:focus-visible,.t05d-input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
      .t05d-ghost:disabled{opacity:.5;cursor:default}
      .t05d-bars{display:flex;gap:16px;flex-wrap:wrap}
      .t05d-meter{flex:1 1 180px;min-width:0}
      .t05d-meterlabel{display:flex;justify-content:space-between;gap:8px;margin-bottom:4px;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px;font-variant-numeric:tabular-nums}
      .t05d-track{height:4px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}
      .t05d-fill{height:100%;border-radius:inherit;background:var(--dsw-alias-brand-primary);transition:width 300ms ease}
      .t05d-convo{display:flex;flex-direction:column;gap:6px}
      .t05d-you{align-self:flex-end;max-width:88%;padding:6px 10px;border-radius:12px 12px 4px 12px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,var(--dsw-alias-bg-layer-2));border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 22%,var(--dsw-alias-border-l1))}
      .t05d-from{align-self:flex-start;max-width:94%;padding:6px 10px;border-radius:12px 12px 12px 4px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-primary)}
      .t05d-wholabel{display:block;margin-bottom:1px;color:var(--dsw-alias-label-secondary);font-size:10.5px;font-weight:650;letter-spacing:.25px;text-transform:uppercase}
      .t05d-composer{display:flex;align-items:center;gap:7px}
      .t05d-input{flex:1 1 auto;min-width:0;height:36px;padding:6px 11px;border-radius:10px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:22px}
      .t05d-input::placeholder{color:var(--dsw-alias-label-secondary)}
      .t05d-send{appearance:none;flex:none;height:36px;padding:0 13px;border-radius:10px;border:1px solid transparent;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);font:inherit;font-size:12.5px;font-weight:650;cursor:pointer}
      .t05d-send:disabled{opacity:.45;cursor:default}
      .t05d-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:17px}
      .t05d-note{padding:7px 10px;border-radius:9px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);overflow-wrap:anywhere}
      .t05d-err{color:var(--dsw-alias-state-error-primary)}
      .t05d-log{margin:0;max-height:250px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;padding:11px 12px;border-radius:10px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font:11px/1.55 ui-monospace,Consolas,monospace;tab-size:2}
      .t05d-report{margin:0;max-height:260px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;padding:11px 12px;border-radius:10px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:12.5px/1.55 var(--dsw-font-family,"Segoe UI",system-ui,sans-serif)}
      @media (prefers-reduced-motion:reduce){.t05d-live .t05d-dot{animation:none}.t05d-fill{transition:none}}
    `;
    // Polished, persistent card. This is the live client-half UI only; it talks to
    // the Host over the same state/message/cancel endpoints as the original dock.
    function Tier05DockV2() {
      const [payload, setPayload] = useState(null);
      const [logOpen, setLogOpen] = useState(false);
      const [hidden, setHidden] = useState('');
      const [busy, setBusy] = useState(false);
      const [now, setNow] = useState(Date.now());
      const [draft, setDraft] = useState('');
      const [sending, setSending] = useState(false);
      const [sendError, setSendError] = useState('');
      const [attachments, setAttachments] = useState([]);
      const fileInputRef = useRef(null);
      const load = useCallback(() => { fetch(TIER05_ENDPOINT, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => setPayload(j)).catch(() => {}); }, []);
      useEffect(() => { load(); const timer = setInterval(load, 750); return () => clearInterval(timer); }, [load]);
      useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
      const act = payload && payload.activation ? payload.activation : null;
      const state = act ? act.state : '';
      const id = act ? act.id : '';
      useEffect(() => { if (state !== 'completed') return undefined; const timer = setTimeout(() => setHidden(id), 20000); return () => clearTimeout(timer); }, [id, state]);
      if (!act || !payload.active || hidden === act.id) return h('div', { className: 't05d t05d-idle', 'data-agnostic-harness-tier05': 'ready', role: 'status' },
        h('style', null, TIER05_DOCK_CSS),
        h('span', { className: 't05d-dot', 'aria-hidden': true, style: { color: 'var(--dsw-alias-state-success-primary)' } }),
        h('strong', null, 'Tier 0.5 ready'), h('span', null, 'Opus 5.6 · Extra high · type /fixme in the main composer to summon it here'));
      const running = state === 'running' || state === 'starting';
      const good = state === 'completed';
      const secs = Math.max(0, Math.floor(((act.endedAt || now) - act.startedAt) / 1000));
      const clock = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
      const used = Number(act.tokens.input || 0) + Number(act.tokens.output || 0);
      const fmt = (n) => Number(n || 0).toLocaleString('en-US');
      const stepPct = Math.max(running ? 4 : 100, Math.min(100, Math.round((Number(act.steps || 0) / Math.max(1, Number(act.maxSteps || 12))) * 100)));
      const usedPct = Math.max(1, Math.min(100, Math.round((used / Math.max(1, Number(act.budget?.total || 1000000))) * 100)));
      const rawLog = String(act.logTail || '');
      const interims = rawLog.split(/\r?\n/).map((line) => { const m = /^\[claude-agent\] interim text: (.*)$/.exec(line); return m ? m[1] : ''; }).filter(Boolean);
      const activity = interims.length ? interims.slice(-2) : ['Starting the controller and reading the real state on disk…'];
      const messages = Array.isArray(act.messages) ? act.messages : [];
      const addFiles = (fileList) => {
        for (const file of Array.from(fileList || [])) {
          if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > 4.5 * 1024 * 1024) { setSendError('Attach PNG, JPEG, WebP or GIF images up to 4.5 MB each.'); continue; }
          const reader = new FileReader();
          reader.onload = () => { const data = String(reader.result || '').split(',')[1] || ''; setAttachments((prev) => prev.length >= 4 ? prev : [...prev, { name: file.name || 'screenshot', mediaType: file.type, data }]); };
          reader.onerror = () => setSendError('Could not read that image.');
          reader.readAsDataURL(file);
        }
      };
      const cancel = () => { if (busy) return; setBusy(true); fetch(TIER05_CANCEL_ENDPOINT, { method: 'POST' }).then((r) => r.json()).then((j) => setPayload(j)).catch(() => {}).finally(() => setBusy(false)); };
      const sendMessage = (event) => {
        if (event && event.preventDefault) event.preventDefault();
        const text = draft.trim(); if ((!text && !attachments.length) || sending || !act.canMessage) return;
        setSending(true); setSendError('');
        fetch(TIER05_MESSAGE_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, attachments }) })
          .then(async (r) => ({ ok: r.ok, body: await r.json() }))
          .then(({ ok, body }) => { if (ok) { setPayload(body); setDraft(''); setAttachments([]); } else setSendError(body.text || 'Message was not delivered.'); })
          .catch((error) => setSendError(String(error?.message || error))).finally(() => setSending(false));
      };
      const statusLabel = running ? (state === 'starting' ? 'STARTING' : 'IN CONTROL') : good ? 'COMPLETE' : state === 'cancelled' ? 'STOPPED' : state === 'budget-stopped' ? 'BUDGET STOP' : state === 'ui-lost' ? 'INTERRUPTED' : 'NEEDS ATTENTION';
      const title = running ? 'Tier 0.5 is working on the problem' : good ? 'Tier 0.5 finished its pass' : state === 'ui-lost' ? 'Tier 0.5 lost its connection' : state === 'cancelled' ? 'Tier 0.5 was stopped' : 'Tier 0.5 hit an error';
      const stateClass = running ? 't05d-live' : good ? 't05d-good' : 't05d-bad';
      return h('section', { className: `t05d ${stateClass}`, 'data-agnostic-harness-tier05': state, 'aria-label': 'Tier 0.5 controller' },
        h('style', null, TIER05_DOCK_CSS),
        h('div', { className: 't05d-head' },
          h('div', null,
            h('div', { className: 't05d-kicker' }, h('span', { className: 't05d-dot' }), 'TIER 0.5 · RED ALERT CONTROLLER'),
            h('div', { className: 't05d-title' }, title),
            h('div', { className: 't05d-meta' }, `Opus 5.6 · Extra high (xhigh) · direct Anthropic API · ${clock}`)),
          h('div', { className: 't05d-headright' },
            h('span', { className: 't05d-pill' }, statusLabel, running ? (act.unlimited ? ` · step ${act.steps}` : ` ${act.steps}/${act.maxSteps}`) : ''),
            running ? h('button', { type: 'button', className: 't05d-ghost', onClick: cancel, disabled: busy, title: 'Emergency brake only. Your message box is how to steer it.' }, busy ? 'Stopping…' : 'Stop worker') : h('button', { type: 'button', className: 't05d-ghost', onClick: () => setHidden(act.id) }, 'Dismiss'))),
        running && act.unlimited ? h('div', { className: 't05d-bars' }, h('div', { className: 't05d-meter' }, h('div', { className: 't05d-meterlabel' }, h('span', null, 'Unlimited run · no artificial step, token or time cap'), h('span', null, `${fmt(used)} processed`)), h('div', { className: 't05d-track' }, h('div', { className: 't05d-fill', style: { width: '35%', opacity: .75 } })))) : running ? h('div', { className: 't05d-bars' },
          h('div', { className: 't05d-meter' }, h('div', { className: 't05d-meterlabel' }, h('span', null, `Steps · ${act.steps} of ${act.maxSteps}`), h('span', null, `${stepPct}%`)), h('div', { className: 't05d-track', role: 'progressbar', 'aria-label': 'Controller steps', 'aria-valuemin': 0, 'aria-valuemax': act.maxSteps, 'aria-valuenow': act.steps }, h('div', { className: 't05d-fill', style: { width: `${stepPct}%` } }))),
          h('div', { className: 't05d-meter' }, h('div', { className: 't05d-meterlabel' }, h('span', null, 'Tokens processed vs hard budget'), h('span', null, `${fmt(used)} / ${fmt(act.budget?.total)}`)), h('div', { className: 't05d-track', role: 'progressbar', 'aria-label': 'Token budget', 'aria-valuemin': 0, 'aria-valuemax': act.budget?.total || 1000000, 'aria-valuenow': used }, h('div', { className: 't05d-fill', style: { width: `${usedPct}%` } })))) : null,
        running ? h('div', { className: 't05d-convo', 'aria-live': 'polite' },
          messages.slice(-6).map((m, i) => h('div', { className: 't05d-you', key: `h-${m.at}-${i}` }, h('strong', { className: 't05d-wholabel' }, 'You · delivered to controller'), m.text || '', Array.isArray(m.attachments) && m.attachments.length ? ` [${m.attachments.map((a) => a.name || 'screenshot').join(', ')}]` : '')),
          activity.map((line, i) => h('div', { className: 't05d-from', key: `a-${i}` }, h('strong', { className: 't05d-wholabel' }, 'Opus 5.6 · latest update'), line))) : null,
        running && attachments.length ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } }, attachments.map((a, i) => h('span', { key: `${a.name}-${i}`, className: 't05d-pill' }, `${a.name} · ${Math.round(a.data.length * 3 / 4 / 1024)} KB`))) : null,
        running ? h('form', { className: 't05d-composer', onSubmit: sendMessage },
          h('input', { ref: fileInputRef, type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', multiple: true, style: { display: 'none' }, onChange: (e) => { addFiles(e.target.files); e.target.value = ''; } }),
          h('button', { type: 'button', className: 't05d-ghost', onClick: () => fileInputRef.current && fileInputRef.current.click(), disabled: sending || !act.canMessage || attachments.length >= 4, title: 'Attach up to four screenshots (4.5 MB each)' }, 'Attach screenshot'),
          h('input', { className: 't05d-input', type: 'text', value: draft, onChange: (e) => setDraft(e.target.value), onPaste: (e) => { if (e.clipboardData && e.clipboardData.files && e.clipboardData.files.length) addFiles(e.clipboardData.files); }, disabled: sending || !act.canMessage, maxLength: 16000, 'aria-label': 'Talk to the Tier 0.5 controller while it works', placeholder: 'Talk to Opus 5.6 while it works… attach or paste a screenshot, then Send' }),
          h('button', { type: 'submit', className: 't05d-send', disabled: sending || (!draft.trim() && !attachments.length) || !act.canMessage }, sending ? 'Sending…' : 'Send')) : null,
        sendError ? h('div', { className: 't05d-note t05d-err', role: 'alert' }, `Message not delivered: ${sendError}`) : null,
        running ? h('div', { className: 't05d-foot' }, h('span', null, 'Keep using DSH normally. Written messages are steering, not commands to stop. Stop worker is only an emergency brake.'), h('button', { type: 'button', className: 't05d-ghost', 'aria-expanded': logOpen, onClick: () => setLogOpen((v) => !v) }, logOpen ? 'Hide technical log' : 'View technical log')) : null,
        !running ? h('div', { className: `t05d-note ${good ? '' : 't05d-err'}` }, good ? `Finished in ${clock}. ${fmt(act.tokens.input)} input · ${fmt(act.tokens.output)} output processed.` : `Ended after ${clock}: ${act.error || act.why || state}`) : null,
        !running && logOpen ? h('pre', { className: 't05d-log', tabIndex: 0 }, rawLog.trim() || 'No technical log was captured.') : null,
        !running && good && act.report ? h('pre', { className: 't05d-report', tabIndex: 0 }, String(act.report).replace(/\*\*/g, '').replace(/^#{1,6}\s+/gm, '').replace(/^>\s?/gm, '')) : null,
        !running && good && !act.report ? h('div', { className: 't05d-note' }, 'Completed without a final report.') : null,
        running && logOpen ? h('pre', { className: 't05d-log', tabIndex: 0 }, rawLog.trim() || 'Waiting for the controller to begin…') : null);
    }
    function Tier05Dock() {
      const [payload, setPayload] = useState(null);
      const [open, setOpen] = useState(false);
      const [hidden, setHidden] = useState('');
      const [busy, setBusy] = useState(false);
      const [now, setNow] = useState(Date.now());
      const [draft, setDraft] = useState('');
      const [sending, setSending] = useState(false);
      const [sendError, setSendError] = useState('');
      const load = useCallback(() => { fetch(TIER05_ENDPOINT, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => setPayload(j)).catch(() => {}); }, []);
      useEffect(() => { load(); const timer = setInterval(load, 750); return () => clearInterval(timer); }, [load]);
      useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
      const act = payload && payload.activation ? payload.activation : null;
      const state = act ? act.state : '';
      const id = act ? act.id : '';
      useEffect(() => { if (state !== 'completed') return undefined; const timer = setTimeout(() => setHidden(id), 15000); return () => clearTimeout(timer); }, [id, state]);
      if (!act || !payload.active || hidden === act.id) return null;
      const running = state === 'running' || state === 'starting';
      const good = state === 'completed';
      const secs = Math.max(0, Math.floor(((act.endedAt || now) - act.startedAt) / 1000));
      const clock = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
      const used = Number(act.tokens.input || 0) + Number(act.tokens.output || 0);
      const cancel = () => { if (busy) return; setBusy(true); fetch(TIER05_CANCEL_ENDPOINT, { method: 'POST' }).then((r) => r.json()).then((j) => setPayload(j)).catch(() => {}).finally(() => setBusy(false)); };
      const sendMessage = (event) => {
        if (event && event.preventDefault) event.preventDefault();
        const text = draft.trim(); if (!text || sending || !act.canMessage) return;
        setSending(true); setSendError('');
        fetch(TIER05_MESSAGE_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })
          .then(async (r) => ({ ok: r.ok, body: await r.json() }))
          .then(({ ok, body }) => { if (ok) { setPayload(body); setDraft(''); } else { setSendError(body.text || 'Message was not delivered.'); } })
          .catch((error) => setSendError(String(error?.message || error))).finally(() => setSending(false));
      };
      const muted = 'var(--dsw-alias-label-secondary)', border = 'var(--dsw-alias-border-l1)', surface = 'var(--dsw-alias-bg-layer-1)';
      const btn = { border: `1px solid ${border}`, borderRadius: '7px', padding: '2px 9px', background: surface, color: 'var(--dsw-alias-label-primary)', font: 'inherit', fontSize: '12px', lineHeight: '18px', cursor: 'pointer' };
      // Must be declared only after `border` is initialized: evaluating this
      // object before `border` threw a TDZ ReferenceError when active, which
      // unmounted the dock and stopped the heartbeat. Never move it above.
      const inputStyle = { flex: '1 1 280px', minWidth: '180px', boxSizing: 'border-box', padding: '5px 9px', borderRadius: '8px', border: `1px solid ${border}`, background: 'var(--dsw-alias-bg-base)', color: 'var(--dsw-alias-label-primary)', font: 'inherit', fontSize: '12px', lineHeight: '18px' };
      return h('div', { 'data-agnostic-harness-tier05': 'dock', style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '6px', padding: '4px 0 0', maxWidth: '100%', minWidth: 0, fontSize: '12px', lineHeight: '18px', textAlign: 'left' } },
        h('div', { role: 'status', style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '7px', padding: '4px 8px', borderRadius: '10px', border: `1px solid ${border}`, background: surface, color: muted, maxWidth: '100%' } },
          h('span', { 'aria-hidden': true, style: { width: '7px', height: '7px', borderRadius: '999px', background: running ? 'var(--dsw-alias-state-error-primary)' : good ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-warn-primary)' } }),
          h('strong', { style: { fontWeight: 600 } }, 'Tier 0.5'), h('span', null, running ? `Opus 5.6 Extra high · ${state === 'starting' ? 'starting' : `step ${act.steps}/${act.maxSteps}`}` : good ? 'Completed' : state === 'cancelled' ? 'Stopped' : state === 'budget-stopped' ? 'Stopped by budget' : 'Ended with error'),
          h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, `${used.toLocaleString('en-US')} / ${act.budget.total.toLocaleString('en-US')} tokens · ${clock}`),
          h('button', { type: 'button', style: btn, 'aria-expanded': open, onClick: () => setOpen((v) => !v) }, open ? 'Hide log' : 'View log'),
          running ? h('button', { type: 'button', onClick: cancel, disabled: busy, title: 'Emergency stop only — use the message box to steer the controller', 'aria-label': 'Emergency stop controller worker', style: { ...btn, borderColor: border, color: muted } }, busy ? 'Stopping…' : 'Stop worker') : h('button', { type: 'button', style: btn, onClick: () => setHidden(act.id) }, 'Dismiss')),
        running ? h('form', { onSubmit: sendMessage, style: { display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', width: '100%', maxWidth: 'min(860px, 100%)' } },
          h('input', { type: 'text', value: draft, onChange: (e) => setDraft(e.target.value), disabled: sending || !act.canMessage, maxLength: 16000, 'aria-label': 'Talk to the Tier 0.5 controller while it works', placeholder: 'Talk to Opus 5.6 while it works… delivered at its next step', style: inputStyle }),
          h('button', { type: 'submit', disabled: sending || !draft.trim() || !act.canMessage, style: { ...btn, fontWeight: 600, cursor: sending || !draft.trim() ? 'default' : 'pointer' } }, sending ? 'Sending…' : 'Send to controller')) : null,
        running && sendError ? h('span', { role: 'alert', style: { color: 'var(--dsw-alias-state-error-primary)', paddingLeft: '4px' } }, sendError) : null,
        running ? h('span', { style: { color: muted, paddingLeft: '4px' } }, 'Keep using DSH normally. Your message is real steering: the controller receives it at its next step. Stop worker is only an emergency brake.') : null,
        open ? h('div', { style: { width: '100%', maxWidth: 'min(860px, 100%)', boxSizing: 'border-box' } },
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '10px', color: muted, marginBottom: '5px' } }, h('span', null, act.id), h('span', null, `input ${Number(act.tokens.input).toLocaleString('en-US')} · output ${Number(act.tokens.output).toLocaleString('en-US')} · thinking ${Number(act.tokens.thinking).toLocaleString('en-US')}`), act.error ? h('span', { style: { color: 'var(--dsw-alias-state-error-primary)' } }, act.error) : null),
          (act.messages || []).length ? h('div', { style: { marginBottom: '6px', display: 'flex', flexDirection: 'column', gap: '3px' } }, act.messages.slice(-8).map((m, i) => h('div', { key: `${m.at}-${i}`, style: { padding: '4px 8px', borderRadius: '8px', background: 'var(--dsw-alias-bg-layer-2)', color: 'var(--dsw-alias-label-primary)' } }, h('strong', null, 'You → controller: '), m.text))) : null,
          h('pre', { tabIndex: 0, 'aria-label': 'Tier 0.5 controller transcript', style: { margin: 0, maxHeight: '240px', overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: '10px 12px', borderRadius: '8px', border: `1px solid ${border}`, background: 'var(--dsw-alias-bg-base)', color: 'var(--dsw-alias-label-primary)', font: '11px/1.5 ui-monospace,Consolas,monospace' } }, good && act.report ? act.report : String(act.logTail || 'Waiting for the controller to begin…').trim())) : null);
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
        // Tier 0.5 is a normal in-flow dock strip with an always-visible Cancel.
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock', id: 'agnostic-harness-tier05', order: 15, label: 'Tier 0.5 controller',
        }, Tier05DockV2));
      },
    };
    Object.defineProperty(api, '__internals', {
      value: { dictionaries, deriveTiers, defaultTier, shortId, normalizeRoster, normalizeNamed, AgentsMenu, HarnessAgents, HarnessDock, Tier05Overlay, Tier05Dock, Tier05DockV2, AGENTS_CSS, TIER05_CSS, TIER05_DOCK_CSS },
    });
    return api;
  },
});
