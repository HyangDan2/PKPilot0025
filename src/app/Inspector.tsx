import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import { Icon } from '../ui/Icons';
import { formatDuration } from './format';
import type { GraphStructure, RunEvent, RuntimeSnapshot } from '../runtime/controller';
import { ALL_TOOLS } from '../tools';
import type { SessionRecord } from '../storage/workspaceStore';

type Tab = 'graph' | 'timeline' | 'tools' | 'state' | 'checkpoint';

const EVENT_ICONS: Record<string, string> = {
  user_input: 'chat',
  graph_start: 'play',
  graph_end: 'stop',
  node_start: 'zap',
  node_end: 'check',
  llm_request: 'sparkle',
  stream_start: 'zap',
  tool_call: 'terminal',
  tool_result: 'check',
  checkpoint_save: 'database',
  graph_complete: 'check',
  approval_requested: 'shield',
  approval_decided: 'shield',
  error: 'alert',
  cancelled: 'stop',
};

function nodeStatusClass(status: string | undefined): string {
  if (status === 'active') return 'is-active';
  if (status === 'completed') return 'is-completed';
  if (status === 'failed') return 'is-failed';
  return '';
}

function GraphView({ graph, snapshot }: { graph: GraphStructure | null; snapshot: RuntimeSnapshot }) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<string | null>(null);
  const positions = useMemo(() => {
    const order = ['__start__', 'agent', 'approval', 'tools', 'limit', '__end__'];
    const known = graph?.nodes.map((node) => node.id) ?? order;
    const ids = [...order.filter((id) => known.includes(id)), ...known.filter((id) => !order.includes(id))];
    const map = new Map<string, { x: number; y: number }>();
    ids.forEach((id, index) => {
      map.set(id, { x: id === 'approval' || id === 'limit' ? 200 : 80, y: 26 + index * 62 });
    });
    return map;
  }, [graph]);

  if (!graph || graph.nodes.length === 0) {
    return (
      <div className="empty-state">
        <Icon name="layers" size={18} />
        <p>{t('inspector.noEvents')}</p>
      </div>
    );
  }

  const nodes = graph.nodes;
  const edges = graph.edges;
  const activeNode = snapshot.currentNode;
  const height = 26 + nodes.length * 62 + 20;

  return (
    <div className="graph-wrap">
      <svg viewBox={`0 0 320 ${height}`} className="graph-svg" role="group" aria-label="Compiled LangGraph structure">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 z" fill="currentColor" />
          </marker>
          <marker id="arrow-active" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 z" fill="var(--accent)" />
          </marker>
        </defs>
        <g className="graph-edges">
          {edges.map((edge, index) => {
            const from = positions.get(edge.source);
            const to = positions.get(edge.target);
            if (!from || !to) return null;
            const y1 = from.y + 20;
            const y2 = to.y - 2;
            const midY = (y1 + y2) / 2;
            const x1 = from.x + 44;
            const x2 = to.x + 44;
            const active = snapshot.nodes[edge.source]?.status === 'active' && snapshot.nodes[edge.target]?.status === 'active';
            const completed = snapshot.nodes[edge.source]?.status === 'completed';
            return (
              <g key={`${edge.source}-${edge.target}-${index}`} className={`graph-edge ${active ? 'is-active' : completed ? 'is-completed' : ''} ${edge.conditional ? 'is-conditional' : ''}`}>
                <path
                  d={`M${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={active ? 2 : 1.2}
                  strokeDasharray={edge.conditional ? '4 4' : undefined}
                  markerEnd={active ? 'url(#arrow-active)' : 'url(#arrow)'}
                />
                {edge.label ? <text x={(x1 + x2) / 2} y={midY - 3} textAnchor="middle" className="edge-label">{edge.label}</text> : null}
              </g>
            );
          })}
        </g>
        <g className="graph-nodes">
          {nodes.map((node) => {
            const position = positions.get(node.id);
            if (!position) return null;
            const state = snapshot.nodes[node.id];
            const isActive = activeNode === node.id || state?.status === 'active';
            const isSelected = selected === node.id;
            return (
              <g
                key={node.id}
                transform={`translate(${position.x}, ${position.y})`}
                data-node={node.id} className={`graph-node ${nodeStatusClass(state?.status)} ${isActive ? 'is-active' : ''} ${isSelected ? 'is-selected' : ''} ${node.kind}`}
                onClick={() => setSelected(node.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') setSelected(node.id);
                }}
                aria-label={`${node.id} ${state?.status ?? 'idle'}`}
              >
                <rect width="88" height="40" rx="4" />
                <text x="44" y="17" textAnchor="middle" className="node-label">
                  {node.id === '__start__' ? 'START' : node.id === '__end__' ? 'END' : node.id}
                </text>
                <text x="44" y="31" textAnchor="middle" className="node-status">
                  {state?.status === 'completed' ? `${formatDuration(state.durationMs)}` : state?.status === 'active' ? t('inspector.active') : state?.status === 'failed' ? t('inspector.failed') : ''}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
      <div className="graph-legend">
        <span><i className="legend-box is-active" /> {t('inspector.active')}</span>
        <span><i className="legend-box is-completed" /> {t('inspector.completed')}</span>
        <span><i className="legend-line" /> {t('inspector.pending')}</span>
      </div>
      {selected ? (
        <div className="graph-detail">
          <strong>{selected === '__start__' ? 'START' : selected === '__end__' ? 'END' : selected}</strong>
          <span>{snapshot.nodes[selected]?.status ?? t('inspector.idle')}</span>
          {snapshot.nodes[selected]?.durationMs !== undefined ? <span>{formatDuration(snapshot.nodes[selected].durationMs)}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

function Timeline({ events }: { events: RunEvent[] }) {
  const { t, time } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [events.length]);
  if (!events.length) return <div className="empty-state"><Icon name="clock" size={18} /><p>{t('inspector.noEvents')}</p></div>;
  return (
    <div className="timeline" ref={ref}>
      {events.map((event) => (
        <div className={`timeline-row type-${event.type} ${event.ok === false ? 'is-error' : ''}`} key={event.id}>
          <span className="timeline-time">{time(event.at)}</span>
          <span className="timeline-icon"><Icon name={(EVENT_ICONS[event.type] ?? 'dot') as never} size={13} /></span>
          <span className="timeline-main">
            <span className="timeline-title">
              {event.type === 'node_start' || event.type === 'node_end' ? `${event.node} · ` : ''}
              {t(`event.${event.type === 'node_start' ? 'nodeStart' : event.type === 'node_end' ? 'nodeEnd' : event.type === 'tool_call' ? 'toolCall' : event.type === 'tool_result' ? 'toolResult' : event.type === 'checkpoint_save' ? 'checkpointSave' : event.type === 'graph_start' ? 'graphStart' : event.type === 'graph_end' ? 'graphEnd' : event.type === 'graph_complete' ? 'graphComplete' : event.type === 'llm_request' ? 'llmRequest' : event.type === 'stream_start' ? 'streamingStart' : event.type === 'user_input' ? 'userInput' : event.type === 'approval_requested' ? 'approvalRequested' : event.type === 'approval_decided' ? 'approvalGranted' : event.type === 'cancelled' ? 'cancelled' : event.type === 'error' ? 'error' : 'graphStart'}`)}
            </span>
            {event.toolName ? <span className="timeline-detail">{event.toolName} {event.durationMs ? `· ${formatDuration(event.durationMs)}` : ''}</span> : null}
            {event.detail && !event.toolName ? <span className="timeline-detail">{event.detail.length > 120 ? `${event.detail.slice(0, 120)}…` : event.detail}</span> : null}
            {event.errorKind ? <span className="timeline-detail is-error">{event.errorKind}</span> : null}
          </span>
        </div>
      ))}
    </div>
  );
}

export function Inspector({
  snapshot,
  graph,
  session,
  onExportTrace,
  collapsed,
}: {
  snapshot: RuntimeSnapshot;
  graph: GraphStructure | null;
  session?: SessionRecord;
  onExportTrace: () => void;
  collapsed?: boolean;
}) {
  const { t, n, time } = useI18n();
  const [tab, setTab] = useState<Tab>('graph');
  const tabs: Array<{ id: Tab; label: string; icon: string }> = [
    { id: 'graph', label: t('inspector.graph'), icon: 'layers' },
    { id: 'timeline', label: t('inspector.timeline'), icon: 'clock' },
    { id: 'tools', label: t('inspector.tools'), icon: 'terminal' },
    { id: 'state', label: t('inspector.state'), icon: 'code' },
    { id: 'checkpoint', label: t('inspector.checkpoint'), icon: 'database' },
  ];
  const stateJson = useMemo(
    () =>
      JSON.stringify(
        {
          status: snapshot.status,
          turnId: snapshot.turnId,
          mode: snapshot.mode,
          mock: snapshot.mock,
          currentNode: snapshot.currentNode ?? null,
          iterations: snapshot.iterations,
          messages: snapshot.messages.length,
          tokens: snapshot.tokens,
          metrics: snapshot.metrics,
          checkpoint: snapshot.checkpoint,
          pendingApproval: snapshot.pendingApproval?.map((item) => ({ name: item.name, reason: item.reason })) ?? null,
          pendingNodes: snapshot.pendingNodes,
        },
        null,
        2,
      ),
    [snapshot],
  );

  if (collapsed) return null;

  return (
    <aside className="inspector" aria-label={t('inspector.title')}>
      <div className="inspector-metrics">
        <div className="metric">
          <span className="metric-label">{t('mode.executionMode')}</span>
          <span className={`metric-value ${snapshot.mode === 'mock' ? 'is-mock' : ''}`} data-testid="execution-mode" data-mode={snapshot.mode}>
            {snapshot.mode === 'mock' ? t('mode.mock') : t('mode.real')}
          </span>
        </div>
        <div className="metric">
          <span className="metric-label">{t('inspector.currentNode')}</span>
          <span className="metric-value">{snapshot.currentNode ?? t('inspector.idle')}</span>
        </div>
        <div className="metric">
          <span className="metric-label">{t('inspector.iteration')}</span>
          <span className="metric-value" data-metric="iterations">{snapshot.iterations}</span>
        </div>
        <div className="metric">
          <span className="metric-label">{t('inspector.tokens')}</span>
          <span className="metric-value" data-metric="tokens" title={snapshot.mock ? t('mode.simulatedTokens') : undefined}>
            {snapshot.mock ? t('mode.simulated') : snapshot.tokens.total}
          </span>
        </div>
        <div className="metric">
          <span className="metric-label">{t('inspector.ttft')}</span>
          <span className="metric-value" data-metric="ttft" data-ms={snapshot.metrics.ttftMs ?? ''}>{formatDuration(snapshot.metrics.ttftMs)}</span>
        </div>
        <div className="metric">
          <span className="metric-label">{t('inspector.latency')}</span>
          <span className="metric-value" data-metric="latency" data-ms={snapshot.metrics.totalMs ?? ''}>{formatDuration(snapshot.metrics.totalMs)}</span>
        </div>
        <div className="metric">
          <span className="metric-label">{t('inspector.checkpointStatus')}</span>
          <span className="metric-value">{snapshot.checkpoint.status === 'saved' ? t('inspector.saved') : snapshot.checkpoint.status === 'idle' ? t('inspector.idle') : snapshot.checkpoint.status}</span>
        </div>
      </div>

      <div className="inspector-tabs" role="tablist" aria-label={t('inspector.title')}>
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            data-testid={`tab-${item.id}`} className={`inspector-tab ${tab === item.id ? 'is-active' : ''}`}
            onClick={() => setTab(item.id)}
          >
            <Icon name={item.icon as never} size={13} />
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      <div className="inspector-body" role="tabpanel">
        {tab === 'graph' ? (
          <>
            <GraphView graph={graph} snapshot={snapshot} />
            <div className="inspector-block">
              <h3>{t('inspector.runMetrics')}</h3>
              <dl className="kv">
                <dt>{t('inspector.llmCalls')}</dt><dd>{snapshot.metrics.llmCalls}</dd>
                <dt>{t('inspector.toolCalls')}</dt><dd>{snapshot.metrics.toolCalls}</dd>
                <dt>{t('inspector.tokenInput')}</dt><dd>{snapshot.mock ? t('mode.notAvailable') : n(snapshot.tokens.input)}</dd>
                <dt>{t('inspector.tokenOutput')}</dt><dd>{snapshot.mock ? t('mode.notAvailable') : n(snapshot.tokens.output)}</dd>
                {snapshot.mock ? (
                  <>
                    <dt>{t('mode.streamDelay')}</dt><dd data-metric="simulated-delay">{formatDuration(snapshot.mock.streamDelayMs)}</dd>
                    <dt>{t('mode.realLatency')}</dt><dd data-metric="real-latency">{formatDuration(Math.max(0, (snapshot.metrics.totalMs ?? 0) - snapshot.mock.streamDelayMs))}</dd>
                    <dt>{t('mode.activeScenario')}</dt><dd>{snapshot.mock.scenarioId ?? t('mode.none')}</dd>
                  </>
                ) : null}
                <dt>{t('inspector.lastSaved')}</dt><dd>{snapshot.checkpoint.at ? time(snapshot.checkpoint.at) : '—'}</dd>
              </dl>
            </div>
          </>
        ) : null}

        {tab === 'timeline' ? <Timeline events={snapshot.events} /> : null}

        {tab === 'tools' ? (
          snapshot.toolTrace.length ? (
            <ul className="tool-trace">
              {snapshot.toolTrace.map((entry, index) => (
                <li key={`${entry.id}-${index}`} className={entry.ok ? 'is-ok' : 'is-error'}>
                  <div className="tool-trace-head">
                    <span className={`dot ${entry.ok ? 'dot-ok' : 'dot-danger'}`} />
                    <strong>{entry.name}</strong>
                    <span className="tool-trace-time">{formatDuration(entry.durationMs)}</span>
                  </div>
                  <pre className="tool-trace-args">{JSON.stringify(entry.args, null, 2)}</pre>
                  <pre className="tool-trace-result">{entry.resultPreview}</pre>
                  {entry.approvalReason ? <p className="tool-trace-reason">{entry.approvalReason}</p> : null}
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty-state"><Icon name="terminal" size={18} /><p>{t('inspector.noEvents')}</p></div>
          )
        ) : null}

        {tab === 'state' ? (
          <div className="state-view">
            <dl className="kv">
              <dt>{t('inspector.activeSession')}</dt><dd>{session?.title ?? '—'}</dd>
              <dt>{t('inspector.messageCount')}</dt><dd>{snapshot.messages.length}</dd>
              <dt>{t('inspector.graphIteration')}</dt><dd>{snapshot.iterations}</dd>
              <dt>{t('inspector.runtimeStatus')}</dt><dd>{snapshot.status}</dd>
              <dt>{t('inspector.checkpointId')}</dt><dd className="mono ellipsis">{snapshot.checkpoint.checkpointId ?? '—'}</dd>
              <dt>{t('inspector.availableTools')}</dt><dd>{ALL_TOOLS.length}</dd>
            </dl>
            <h3>{t('inspector.availableTools')}</h3>
            <ul className="tool-list">
              {ALL_TOOLS.map((tool) => (
                <li key={tool.name}>
                  <code>{tool.name}</code>
                  <span className={`badge ${tool.permission === 'external' ? 'badge-warn' : tool.permission === 'write' ? 'badge-accent' : ''}`}>{tool.permission}</span>
                </li>
              ))}
            </ul>
            <h3>{t('inspector.stateSnapshot')}</h3>
            <pre className="json-view" tabIndex={0}>{stateJson}</pre>
          </div>
        ) : null}

        {tab === 'checkpoint' ? (
          <div className="checkpoint-view">
            <dl className="kv">
              <dt>{t('inspector.status')}</dt><dd>{snapshot.checkpoint.status}</dd>
              <dt>{t('inspector.checkpointId')}</dt><dd className="mono ellipsis">{snapshot.checkpoint.checkpointId ?? '—'}</dd>
              <dt>{t('inspector.saveDuration')}</dt><dd data-testid="checkpoint-save-ms">{snapshot.checkpoint.saveMs !== undefined ? formatDuration(snapshot.checkpoint.saveMs) : '—'}</dd>
              <dt>{t('inspector.restoreDuration')}</dt><dd data-testid="checkpoint-restore-ms">{snapshot.checkpoint.restoreMs !== undefined ? formatDuration(snapshot.checkpoint.restoreMs) : '—'}</dd>
              <dt>{t('inspector.lastSaved')}</dt><dd>{snapshot.checkpoint.at ? time(snapshot.checkpoint.at) : '—'}</dd>
            </dl>
            <p className="field-hint">{t('sidebar.storageNotice')}</p>
            <button type="button" className="btn" data-testid="export-trace" onClick={onExportTrace}>
              <Icon name="download" size={14} /> {t('inspector.exportTrace')}
            </button>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
