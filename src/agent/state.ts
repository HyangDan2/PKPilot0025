import { Annotation, messagesStateReducer } from '@langchain/langgraph';
import type { BaseMessage } from '@langchain/core/messages';

export type ApprovalDecision = {
  toolCallId: string;
  approved: boolean;
  note?: string;
};

export type ToolTraceEntry = {
  id: string;
  name: string;
  title: string;
  args: unknown;
  ok: boolean;
  durationMs: number;
  resultPreview: string;
  error?: string;
  errorKind?: string;
  denied?: boolean;
  approvalReason?: string;
  artifactKind?: string;
  at: number;
};

export type PendingApprovalState = {
  id: string;
  name: string;
  title: string;
  args: unknown;
  reason: string;
  permission: string;
};

export type AgentStatus =
  | 'idle'
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'cancelled'
  | 'failed'
  | 'interrupted'
  | 'max_iterations';

export const AgentState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: messagesStateReducer,
    default: () => [],
  }),
  iterations: Annotation<number>({
    reducer: (_left: number, right: number) => right,
    default: () => 0,
  }),
  toolTrace: Annotation<ToolTraceEntry[]>({
    reducer: (left: ToolTraceEntry[], right: ToolTraceEntry[]) => left.concat(right),
    default: () => [],
  }),
  approvals: Annotation<ApprovalDecision[]>({
    reducer: (_left: ApprovalDecision[], right: ApprovalDecision[]) => right,
    default: () => [],
  }),
  pendingApprovals: Annotation<PendingApprovalState[]>({
    reducer: (_left: PendingApprovalState[], right: PendingApprovalState[]) => right,
    default: () => [],
  }),
  status: Annotation<AgentStatus>({
    reducer: (_left: AgentStatus, right: AgentStatus) => right,
    default: () => 'idle',
  }),
});

export type AgentStateType = typeof AgentState.State;
