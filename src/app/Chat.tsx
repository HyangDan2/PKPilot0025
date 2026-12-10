import { useEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { isAIMessage, isHumanMessage, isToolMessage, type BaseMessage } from '@langchain/core/messages';
import { useI18n } from '../i18n/I18nProvider';
import { RunaMark } from '../brand/Logo';
import { Icon } from '../ui/Icons';
import { Markdown, stripMarkdown } from '../ui/Markdown';
import { formatDuration } from './format';
import { ERROR_I18N_KEY, type ErrorKind } from '../agent/errors';
import type { RunEvent } from '../runtime/controller';
import type { ToolTraceEntry } from '../agent/state';
import type { ExecutionMode } from '../agent/executionMode';

type Attachment = { path: string; name: string; size: number };

type ChartArtifact = {
  kind: 'chart';
  spec: { type: string; title: string; categories: string[]; series: Array<{ name: string; values: number[] }> };
  svg: string;
};

function toolCallsOf(message: BaseMessage): Array<{ id?: string; name: string; args: Record<string, unknown> }> {
  if (!isAIMessage(message)) return [];
  return (message.tool_calls ?? []).map((call) => ({ id: call.id, name: call.name, args: (call.args ?? {}) as Record<string, unknown> }));
}

function shortArgs(args: Record<string, unknown>): string {
  const json = JSON.stringify(args);
  return json.length > 120 ? `${json.slice(0, 117)}…` : json;
}

function ChartCard({ artifact }: { artifact: ChartArtifact }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const safe = useMemo(
    () =>
      DOMPurify.sanitize(artifact.svg, {
        USE_PROFILES: { svg: true, svgFilters: true },
        FORBID_TAGS: ['script', 'foreignObject', 'a'],
        FORBID_ATTR: ['onload', 'onclick', 'href', 'xlink:href'],
      }),
    [artifact.svg],
  );
  return (
    <figure className="chart-card">
      <button type="button" className="chart-toggle" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        <Icon name="chart" size={14} />
        <span>{artifact.spec.title}</span>
        <span className="chart-hint">{open ? t('common.hide') : t('common.view')}</span>
      </button>
      {open ? <div className="chart-canvas" role="img" aria-label={artifact.spec.title} dangerouslySetInnerHTML={{ __html: safe }} /> : null}
    </figure>
  );
}

function MessageView({
  message,
  toolTrace,
  isLast,
  running,
  onCopy,
  onRegenerate,
  onOpenApproval,
}: {
  message: BaseMessage;
  toolTrace: ToolTraceEntry[];
  isLast: boolean;
  running: boolean;
  onCopy: (text: string) => void;
  onRegenerate: () => void;
  onOpenApproval: () => void;
}) {
  const { t } = useI18n();
  const [showTool, setShowTool] = useState(false);
  const text = typeof message.content === 'string' ? message.content : JSON.stringify(message.content);

  if (isHumanMessage(message)) {
    const displayText = text.replace(/^\[\[S\d+\]\]\s*/, '');
    return (
      <div className="message message-user">
        <div className="message-body">
          <Markdown content={displayText} />
        </div>
        <span className="message-avatar" aria-hidden="true">
          <Icon name="dot" size={14} />
        </span>
      </div>
    );
  }

  if (isToolMessage(message)) {
    const artifact = (message as unknown as { artifact?: ChartArtifact }).artifact;
    const ok = message.status !== 'error';
    return (
      <div className={`message message-tool ${ok ? '' : 'is-error'}`}>
        <button type="button" className="tool-result" onClick={() => setShowTool((value) => !value)} aria-expanded={showTool}>
          <span className={`dot ${ok ? 'dot-ok' : 'dot-danger'}`} />
          <Icon name="terminal" size={14} />
          <span className="tool-name">{message.name ?? 'tool'}</span>
          <span className="tool-status">{ok ? t('common.success') : t('common.error')}</span>
          <Icon name={showTool ? 'chevronDown' : 'chevronRight'} size={13} />
        </button>
        {artifact?.kind === 'chart' ? <ChartCard artifact={artifact} /> : null}
        {showTool ? (
          <pre className="tool-output" tabIndex={0}>
            {text.length > 4000 ? `${text.slice(0, 4000)}\n…` : text}
          </pre>
        ) : null}
      </div>
    );
  }

  if (!isAIMessage(message)) {
    return <div className="message message-system">{text}</div>;
  }

  const calls = toolCallsOf(message);
  const traceFor = (call: { id?: string; name: string }) => toolTrace.find((entry) => (call.id && entry.id === call.id) || (!call.id && entry.name === call.name));
  return (
    <div className="message message-assistant">
      <span className="message-avatar assistant-avatar" aria-hidden="true">
        <RunaMark size={18} />
      </span>
      <div className="message-body">
        {calls.length ? (
          <div className="tool-calls">
            {calls.map((call) => (
              <div className="tool-call" key={call.id ?? call.name}>
                <Icon name="zap" size={13} />
                <span className="tool-name">{call.name}</span>
                <code className="tool-args">{shortArgs(call.args)}</code>
                {(() => {
                  const result = traceFor(call);
                  return (
                    <span className={`tool-state ${result ? (result.ok ? 'is-ok' : 'is-error') : ''}`}>
                      {result ? formatDuration(result.durationMs) : t('chat.toolCalling')}
                    </span>
                  );
                })()}
              </div>
            ))}
          </div>
        ) : null}
        {text ? <Markdown content={text} /> : null}
        {message.additional_kwargs && (message.additional_kwargs as Record<string, unknown>).approval ? (
          <button type="button" className="inline-action" onClick={onOpenApproval}>
            <Icon name="shield" size={13} /> {t('chat.approvalNeeded')}
          </button>
        ) : null}
        <div className="message-actions">
          <button type="button" className="icon-btn icon-btn-sm" onClick={() => onCopy(text)} aria-label={t('common.copy')} title={t('common.copy')}>
            <Icon name="copy" size={13} />
          </button>
          {isLast && !running ? (
            <button type="button" className="icon-btn icon-btn-sm" onClick={onRegenerate} aria-label={t('chat.regenerate')} title={t('chat.regenerate')}>
              <Icon name="refresh" size={13} />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function Chat({
  messages,
  toolTrace,
  events,
  streamingText,
  running,
  status,
  error,
  draft,
  setDraft,
  attachments,
  onSend,
  onStop,
  onRegenerate,
  onAttach,
  onRemoveAttachment,
  onOpenSettings,
  onOpenSamples,
  onOpenApproval,
  onResume,
  restoreError,
  onNewSession,
  readOnly,
  hasProvider,
  mode,
  pendingApprovalCount,
  lifecycle,
  lockBlocked,
  onRetryRestore,
}: {
  messages: BaseMessage[];
  toolTrace: ToolTraceEntry[];
  events: RunEvent[];
  streamingText: string;
  running: boolean;
  status: string;
  error: { kind: string; message: string } | null;
  draft: string;
  setDraft: (value: string) => void;
  attachments: Attachment[];
  onSend: (text: string) => void;
  onStop: () => void;
  onRegenerate: () => void;
  onAttach: (files: File[]) => void;
  onRemoveAttachment: (path: string) => void;
  onOpenSettings: () => void;
  onOpenSamples: () => void;
  onOpenApproval: () => void;
  onResume: () => void;
  restoreError: boolean;
  onNewSession: () => void;
  readOnly: boolean;
  hasProvider: boolean;
  mode: ExecutionMode;
  pendingApprovalCount: number;
  /** Runtime readiness: a send is refused until the checkpoint has been restored. */
  lifecycle: 'initializing' | 'ready' | 'failed';
  /** Another tab owns the workspace (read-only), as opposed to a transient restore. */
  lockBlocked: boolean;
  onRetryRestore: () => void;
}) {
  const { t } = useI18n();
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  // The Send button turns into Stop the moment a run starts. Without a short
  // arming window a fast double-click would land the second click on Stop and
  // cancel the run the user just started.
  const [arming, setArming] = useState(false);
  const stickToBottom = useRef(true);

  useEffect(() => {
    if (!running) {
      setArming(false);
      return undefined;
    }
    setArming(true);
    const timer = setTimeout(() => setArming(false), 600);
    return () => clearTimeout(timer);
  }, [running]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    if (stickToBottom.current) list.scrollTop = list.scrollHeight;
  }, [messages.length, streamingText, status]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    if (!draft) {
      // An empty composer keeps its one-row height: scrollHeight would include
      // the (wrapped) placeholder and grow the composer before the user types.
      textarea.style.height = '';
      return;
    }
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(200, textarea.scrollHeight)}px`;
  }, [draft]);

  const toolEvents = events.filter((event) => event.type === 'tool_result').slice(-3);
  const lastError = error;

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard can be denied */
    }
  };

  const submit = () => {
    const value = textareaRef.current?.value ?? draft;
    if (value.trim() && !running) onSend(value.trim());
  };

  const visible = messages.filter((message) => !isToolMessage(message) || (message as unknown as { artifact?: unknown }).artifact);
  return (
    <section className="chat-panel" aria-label={t('mobile.chat')}>
      <div
        className="message-list"
        ref={listRef}
        onScroll={(event) => {
          const el = event.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
      >
        {messages.length === 0 && !streamingText ? (
          <div className="welcome">
            <div className="welcome-mark" aria-hidden="true">
              <RunaMark size={48} />
            </div>
            <p className="eyebrow">{t('app.tagline')}</p>
            <h1>{mode === 'mock' ? t('mode.demoWelcomeTitle') : t('chat.welcomeTitle')}</h1>
            <p className="welcome-body">{mode === 'mock' ? t('mode.demoWelcomeBody') : t('chat.welcomeBody')}</p>
            {!hasProvider ? (
              <div className="welcome-actions">
                <button type="button" className="btn btn-primary" onClick={onOpenSettings}>
                  <Icon name="key" size={14} /> {t('onboarding.openSettings')}
                </button>
                <button type="button" className="btn" onClick={onOpenSamples}>
                  <Icon name="sparkle" size={14} /> {t('sidebar.samples')}
                </button>
              </div>
            ) : mode === 'mock' ? null : (
              <div className="welcome-actions">
                <button type="button" className="btn" onClick={() => setDraft('Analyse data/sales-2026.csv and chart monthly revenue.')}>
                  <Icon name="chart" size={14} /> CSV analysis
                </button>
                <button type="button" className="btn" onClick={() => setDraft('What is (1280 * 1.15) + sqrt(144)?')}>
                  <Icon name="zap" size={14} /> Calculator
                </button>
                <button type="button" className="btn" onClick={onOpenSamples}>
                  <Icon name="layers" size={14} /> {t('samples.title')}
                </button>
              </div>
            )}
          </div>
        ) : null}

        {visible.map((message, index) => (
          <MessageView
            key={(message.id as string) ?? `${message.type}-${index}`}
            message={message}
            toolTrace={toolTrace}
            isLast={index === visible.length - 1 && (isAIMessage(message) || index === messages.length - 1)}
            running={running}
            onCopy={copy}
            onRegenerate={onRegenerate}
            onOpenApproval={onOpenApproval}
          />
        ))}

        {streamingText ? (
          <div className="message message-assistant is-streaming">
            <span className="message-avatar assistant-avatar" aria-hidden="true">
              <RunaMark size={18} />
            </span>
            <div className="message-body">
              <Markdown content={streamingText} />
              <span className="stream-caret" aria-hidden="true" />
            </div>
          </div>
        ) : null}

        {running && !streamingText ? (
          <div className="message message-assistant is-thinking" role="status">
            <span className="message-avatar assistant-avatar" aria-hidden="true">
              <RunaMark size={18} />
            </span>
            <div className="message-body">
              <span className="thinking-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="thinking-label">{toolEvents.length ? `${t('chat.toolCalling')}: ${toolEvents[toolEvents.length - 1]?.toolName}` : t('chat.thinking')}</span>
            </div>
          </div>
        ) : null}

        {lastError ? (
          <div className={`message-error ${lastError.kind === 'aborted' ? 'is-warn' : ''}`} role="alert">
            <Icon name={lastError.kind === 'aborted' ? 'info' : 'alert'} size={16} />
            <div>
              <strong>{t(ERROR_I18N_KEY[lastError.kind as ErrorKind] ?? 'errors.generic')}</strong>
              <p>{lastError.message}</p>
            </div>
            <button type="button" className="btn btn-sm" onClick={onOpenSettings}>
              {t('settings.title')}
            </button>
          </div>
        ) : null}

        {restoreError ? (
          <div className="approval-callout is-error" data-testid="restore-error">
            <Icon name="alert" size={16} />
            <span>
              <strong>{t('restore.corruptTitle')}</strong>
              <small>{t('restore.corruptBody')}</small>
            </span>
            <button type="button" className="btn btn-sm" data-testid="restore-new-session" onClick={onNewSession}>
              {t('restore.newSession')}
            </button>
          </div>
        ) : null}

        {status === 'interrupted' ? (
          <button type="button" className="approval-callout" data-testid="resume-run" onClick={onResume}>
            <Icon name="refresh" size={16} />
            <span>
              <strong>{t('restore.title')}</strong>
              <small>{t('restore.body')}</small>
            </span>
            <Icon name="chevronRight" size={14} />
          </button>
        ) : null}

        {status === 'cancelled' && !lastError ? (
          <div className="message-system" role="status">
            <Icon name="stop" size={13} /> {t('chat.cancelled')}
          </div>
        ) : null}

        {pendingApprovalCount > 0 ? (
          <button type="button" className="approval-callout" onClick={onOpenApproval}>
            <Icon name="shield" size={16} />
            <span>
              <strong>{t('chat.approvalNeeded')}</strong>
              <small>{t('approval.body', { count: pendingApprovalCount })}</small>
            </span>
            <Icon name="chevronRight" size={14} />
          </button>
        ) : null}
      </div>

      <div className="composer-wrap">
        {copied ? <span className="copy-flash" role="status">{t('common.copied')}</span> : null}
        {attachments.length ? (
          <div className="attachment-row">
            {attachments.map((attachment) => (
              <span className="attachment-chip" key={attachment.path}>
                <Icon name="file" size={12} />
                <span title={attachment.path}>{attachment.name}</span>
                <button type="button" className="icon-btn icon-btn-sm" onClick={() => onRemoveAttachment(attachment.path)} aria-label={t('chat.removeAttachment')}>
                  <Icon name="close" size={11} />
                </button>
              </span>
            ))}
          </div>
        ) : null}
        {readOnly && lockBlocked ? (
          <p className="composer-notice" data-testid="composer-readonly-note">
            <Icon name="lock" size={12} /> {t('lock.readOnlyReason')} · {t('lock.autoRecover')}
          </p>
        ) : null}
        {lifecycle === 'failed' ? (
          <p className="composer-notice is-error" data-testid="composer-restore-note">
            <Icon name="alert" size={12} /> {t('restore.blocked')}
            <button type="button" className="text-btn" data-testid="retry-runtime" onClick={onRetryRestore}>{t('lock.retry')}</button>
          </p>
        ) : null}
        <div className={`composer ${readOnly ? 'is-locked' : ''}`}>
          <button
            type="button"
            className="icon-btn composer-attach"
            onClick={() => fileRef.current?.click()}
            aria-label={t('chat.attach')}
            title={t('chat.attach')}
            disabled={readOnly || running || lifecycle !== 'ready'}
          >
            <Icon name="plus" />
          </button>
          <textarea
            data-testid="composer-input"
            ref={textareaRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if (!running && draft.trim() && !readOnly && lifecycle === 'ready') submit();
              }
            }}
            placeholder={readOnly ? t('lock.readOnlyReason') : lifecycle === 'initializing' ? t('lock.acquiringHint') : t('chat.placeholder')}
            aria-label={t('chat.placeholder')}
            rows={1}
            disabled={readOnly}
          />
          {running ? (
            <button
              type="button"
              data-testid="stop-button"
              className="btn btn-danger composer-send"
              onClick={onStop}
              aria-label={t('chat.stop')}
              title={t('chat.stop')}
              /* The button keeps its place (so "is a run active?" is still
                 readable), but ignores clicks for a moment after the run
                 starts: a double-click on Send must not cancel the run. */
              disabled={arming}
            >
              <Icon name="stop" size={14} />
              {t('chat.stop')}
            </button>
          ) : (
            <button
              type="button"
              data-testid="send-button" className="btn btn-primary composer-send"
              onClick={submit}
              disabled={!draft.trim() || readOnly || lifecycle !== 'ready'}
              title={readOnly ? t('lock.readOnlyReason') : lifecycle !== 'ready' ? t('lock.acquiringHint') : t('chat.send')}
              aria-label={t('chat.send')}
            >
              <Icon name="send" size={14} />
              {t('chat.send')}
            </button>
          )}
        </div>
        <div className="composer-meta">
          <span>{t('chat.hint')}</span>
          {mode === 'mock' ? (
            <span className="composer-status" data-testid="composer-mode">
              {status === 'running' || running ? (
                <>
                  <span className="dot dot-live" /> {t('chat.streaming')}
                </>
              ) : (
                <>
                  <span className="dot dot-warn" /> {t('mode.mock')} · {t('mode.simulated')}
                </>
              )}
            </span>
          ) : !hasProvider ? (
            <button type="button" className="text-btn" onClick={onOpenSettings}>
              <Icon name="key" size={12} /> {t('chat.noProvider')}
            </button>
          ) : (
            <span className="composer-status">
              {status === 'running' || running ? (
                <>
                  <span className="dot dot-live" /> {t('chat.streaming')}
                </>
              ) : (
                <>
                  <span className="dot dot-ok" /> {t('readiness.ready')}
                </>
              )}
            </span>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            const selected = Array.from(event.target.files ?? []);
            if (selected.length) onAttach(selected);
            event.target.value = '';
          }}
        />
      </div>
    </section>
  );
}

export function lastAssistantMessage(messages: BaseMessage[]): BaseMessage | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (isAIMessage(messages[index])) return messages[index];
  }
  return undefined;
}

export function messageTitle(text: string): string {
  const clean = stripMarkdown(text.replace(/^\[\[S\d+\]\]\s*/, '')).replace(/\s+/g, ' ').trim();
  return clean.length > 44 ? `${clean.slice(0, 44)}…` : clean || 'New session';
}

export function eventDuration(event: RunEvent): string {
  return formatDuration(event.durationMs);
}
