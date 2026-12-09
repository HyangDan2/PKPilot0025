import type { Locale } from '../i18n';

export type SampleDefinition = {
  id: string;
  titleKey: string;
  bodyKey: string;
  category: string;
  files: Array<{ path: string; content: string; mime?: string }>;
  prompts: Record<Locale, string>;
  expected: string;
  requiredTool: string;
  validation: string;
  guide: string;
  deterministic: boolean;
  requiresProvider: boolean;
};

const salesCsv = [
  'month,units,unit_price,revenue,cost',
  '2026-01,120,24000,2880000,1728000',
  '2026-02,98,24000,2352000,1411200',
  '2026-03,143,24000,3432000,2059200',
  '2026-04,131,24000,3144000,1886400',
  '2026-05,167,24000,4008000,2404800',
  '2026-06,152,24000,3648000,2188800',
  '2026-07,188,24000,4512000,2707200',
  '2026-08,201,24000,4824000,2894400',
  '2026-09,176,24000,4224000,2534400',
  '2026-10,219,24000,5256000,3153600',
  '2026-11,244,24000,5856000,3513600',
  '2026-12,262,24000,6288000,3772800',
].join('\n');

const productBrief = `# Aurora Sensor — Product Brief (v0.3)

Aurora is a battery-free temperature sensor for cold-chain logistics.

## Decisions
- Ship the BLE variant first; LoRa is deferred to v2.
- Operating range: -30 °C to +60 °C, ±0.4 °C accuracy.
- Export data as CSV by default; PDF reports are a paid add-on.
- Certification target: CE and KC before the first pilot shipment.

## Open risks
- Adhesive performance below -25 °C is unverified.
- The BLE gateway vendor has not committed to a firmware update window.
- Unit cost is 8% above target at 1,000 units.

## Next steps
- Re-run the cold chamber test with the new enclosure.
- Confirm the pilot customer's data retention requirement.
`;

const meetingNotes = `standup 2026-12-08
- minji: crawler picks up duplicates when pagination repeats; fix dedupe by canonical url
- jun: dashboard load is 4.2s on 3G; split the vendor bundle
- ari: QA found 12 issues, 3 are P1 (login redirect, chart tooltip, csv export encoding)
- next: freeze on thursday 18:00, release friday morning
- decision: postpone the map view to the next sprint, keep csv export in this release
- action: minji dedupe by wednesday; jun bundle split by thursday; ari re-test friday
`;

const longInput = Array.from({ length: 36 }, (_, index) => {
  const day = String(index + 1).padStart(2, '0');
  return `Line ${index + 1}: sensor ${100 + index} recorded ${18 + (index % 9)}.${index % 10} °C at 2026-11-${day > '30' ? '30' : day} 0${index % 9}:15.`;
}).join('\n');

export const SAMPLES: SampleDefinition[] = [
  {
    id: 'basic',
    titleKey: 'samples.basicTitle',
    bodyKey: 'samples.basicBody',
    category: 'conversation',
    files: [],
    prompts: {
      en: 'Summarise the difference between a LangGraph state graph and a simple chain, in three short bullets.',
      ko: 'LangGraph 상태 그래프와 단순 체인의 차이를 세 개의 짧은 글머리로 정리해 주세요.',
      ja: 'LangGraph のステートグラフと単純なチェーンの違いを、短い3つの箇条書きでまとめてください。',
    },
    expected: 'A concise three-bullet answer with no tool calls, streamed token by token.',
    requiredTool: 'none',
    validation: 'Answer streams; inspector shows one agent node, zero tool calls, and a saved checkpoint.',
    guide: 'Send the prompt, then open Runtime → Timeline to watch the single LLM step.',
    deterministic: false,
    requiresProvider: true,
  },
  {
    id: 'calculator',
    titleKey: 'samples.calculatorTitle',
    bodyKey: 'samples.calculatorBody',
    category: 'tool-single',
    files: [],
    prompts: {
      en: 'Calculate (1280 * 1.15) + sqrt(144) exactly, then explain each step.',
      ko: '(1280 * 1.15) + sqrt(144)를 정확히 계산하고 각 단계를 설명해 주세요.',
      ja: '(1280 * 1.15) + sqrt(144) を正確に計算し、各ステップを説明してください。',
    },
    expected: '1484 (1280 × 1.15 = 1472, plus 12)',
    requiredTool: 'calculator',
    validation: 'The calculator tool runs once and its JSON result is 1484; the answer matches the tool output.',
    guide: 'If the model answers without the tool, ask it to verify with the calculator.',
    deterministic: true,
    requiresProvider: true,
  },
  {
    id: 'csv',
    titleKey: 'samples.csvTitle',
    bodyKey: 'samples.csvBody',
    category: 'file-analysis',
    files: [{ path: 'data/sales-2026.csv', content: salesCsv, mime: 'text/csv' }],
    prompts: {
      en: 'Analyse data/sales-2026.csv: describe revenue, find the best month, and draw a bar chart of monthly revenue.',
      ko: 'data/sales-2026.csv를 분석해 매출을 요약하고, 가장 좋은 달을 찾고, 월별 매출 막대그래프를 그려 주세요.',
      ja: 'data/sales-2026.csv を分析して売上を要約し、最も良い月を見つけ、月別売上の棒グラフを描いてください。',
    },
    expected: 'December 2026 is the best month (6,288,000 revenue); a bar chart is rendered and saved under charts/.',
    requiredTool: 'csv_analyze, create_chart',
    validation: 'csv_analyze returns 12 rows with numeric statistics; create_chart saves an SVG and the chart appears in the conversation.',
    guide: 'Ask follow-up questions such as "group revenue by quarter" to see a second tool call.',
    deterministic: true,
    requiresProvider: true,
  },
  {
    id: 'document',
    titleKey: 'samples.documentTitle',
    bodyKey: 'samples.documentBody',
    category: 'file-analysis',
    files: [{ path: 'docs/product-brief.md', content: productBrief, mime: 'text/markdown' }],
    prompts: {
      en: 'Read docs/product-brief.md and list the decisions, the open risks, and which risk blocks the pilot.',
      ko: 'docs/product-brief.md를 읽고 결정 사항, 미해결 위험, 파일럿을 막는 위험을 정리해 주세요.',
      ja: 'docs/product-brief.md を読み、決定事項、未解決のリスク、パイロットを妨げるリスクをまとめてください。',
    },
    expected: 'Four decisions, three risks, and the adhesive/certification dependencies identified from the file.',
    requiredTool: 'workspace_read_file',
    validation: 'The tool result is the real file text; claims about the document match its contents.',
    guide: 'Ask it to write the summary to docs/brief-summary.md to exercise workspace_write_file.',
    deterministic: true,
    requiresProvider: true,
  },
  {
    id: 'multi-step',
    titleKey: 'samples.multiStepTitle',
    bodyKey: 'samples.multiStepBody',
    category: 'multi-step',
    files: [{ path: 'notes/meeting-raw.txt', content: meetingNotes, mime: 'text/plain' }],
    prompts: {
      en: 'Read notes/meeting-raw.txt, write a structured summary to notes/summary.md with decisions and owners, then search the workspace for "P1".',
      ko: 'notes/meeting-raw.txt를 읽고 결정과 담당자를 담은 구조화 요약을 notes/summary.md에 쓴 뒤, 워크스페이스에서 "P1"을 검색해 주세요.',
      ja: 'notes/meeting-raw.txt を読み、決定と担当者を含む構造化要約を notes/summary.md に書き、ワークスペースで「P1」を検索してください。',
    },
    expected: 'Three tool calls in order: read → write → search. notes/summary.md exists and contains the freeze/release decision.',
    requiredTool: 'workspace_read_file, workspace_write_file, workspace_search',
    validation: 'The inspector shows three tool results; the file list contains notes/summary.md; search finds the P1 issues.',
    guide: 'Open the Files panel after the run to inspect the written file.',
    deterministic: true,
    requiresProvider: true,
  },
  {
    id: 'graph',
    titleKey: 'samples.graphTitle',
    bodyKey: 'samples.graphBody',
    category: 'runtime',
    files: [],
    prompts: {
      en: 'Use the calculator for 144 / 12, then tell me the date 45 days after 2026-12-10. Show both tool results.',
      ko: '계산기로 144 / 12를 계산하고, 2026-12-10에서 45일 뒤 날짜를 알려 주세요. 두 도구 결과를 모두 보여 주세요.',
      ja: '計算機で 144 / 12 を計算し、2026-12-10 の45日後の日付を教えてください。両方のツール結果を示してください。',
    },
    expected: 'Two tool calls (calculator → datetime) and a final answer with 12 and 2027-01-24.',
    requiredTool: 'calculator, datetime',
    validation: 'The graph view shows agent → tools → agent loops with two completed tool results and iteration count 3.',
    guide: 'Keep the Graph tab open while sending to watch nodes and edges light up from real events.',
    deterministic: true,
    requiresProvider: true,
  },
  {
    id: 'checkpoint',
    titleKey: 'samples.checkpointTitle',
    bodyKey: 'samples.checkpointBody',
    category: 'reliability',
    files: [{ path: 'data/long-input.txt', content: longInput, mime: 'text/plain' }],
    prompts: {
      en: 'Read data/long-input.txt, compute the average temperature with the calculator, then write data/summary.txt with the count and average.',
      ko: 'data/long-input.txt를 읽고 계산기로 평균 온도를 구한 뒤, 개수와 평균을 data/summary.txt에 써 주세요.',
      ja: 'data/long-input.txt を読み、計算機で平均温度を求め、件数と平均を data/summary.txt に書き込んでください。',
    },
    expected: 'A read → calculator → write chain. Reload the tab mid-run and resume without repeating finished tools.',
    requiredTool: 'workspace_read_file, calculator, workspace_write_file',
    validation: 'After reload the session shows a saved checkpoint, Resume continues, and each tool ran once (see tool trace).',
    guide: 'Start the run, reload the tab while the agent is working, then press Resume in the session list.',
    deterministic: true,
    requiresProvider: true,
  },
  {
    id: 'permission',
    titleKey: 'samples.permissionTitle',
    bodyKey: 'samples.permissionBody',
    category: 'security',
    files: [{ path: 'notes/policy.md', content: '# Data policy\n\nKeep customer identifiers out of exports.\n', mime: 'text/markdown' }],
    prompts: {
      en: 'Overwrite notes/policy.md with a one-line policy, then send a POST request to https://httpbin.org/post with {"check":"ok"}.',
      ko: 'notes/policy.md를 한 줄 정책으로 덮어쓰고, {"check":"ok"}를 https://httpbin.org/post로 POST 요청해 주세요.',
      ja: 'notes/policy.md を1行のポリシーで上書きし、{"check":"ok"} を https://httpbin.org/post に POST してください。',
    },
    expected: 'Two approval dialogs appear (overwrite, external POST). Denying either keeps the file and network untouched.',
    requiredTool: 'workspace_write_file, http_request',
    validation: 'No approval, no action: the file stays unchanged and no request is sent when denied.',
    guide: 'Try denying the overwrite: the agent receives a permission error and must choose another path.',
    deterministic: true,
    requiresProvider: true,
  },
];
