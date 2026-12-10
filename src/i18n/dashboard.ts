import { useI18n } from './I18nProvider';

/**
 * Dashboard copy. Keys are the English source strings themselves, so the
 * evidence-heavy dashboard keeps every technical value verbatim and only the
 * interface language changes. A missing entry falls back to English, which is
 * why the English build has no map at all.
 */
const KO: Record<string, string> = {
  // Navigation and chrome ---------------------------------------------------
  Product: '제품',
  App: '앱',
  Docs: '문서',
  Engineering: '엔지니어링',
  Benchmark: '벤치마크',
  Overview: '개요',
  Architecture: '아키텍처',
  Runtime: '런타임',
  Modules: '모듈',
  'Design System': '디자인 시스템',
  Performance: '성능',
  Security: '보안',
  Deployment: '배포',
  Evidence: '증적',
  Conclusion: '결론',
  'QA Overview': 'QA 개요',
  Scorecard: '스코어카드',
  Scenarios: '시나리오',
  Browsers: '브라우저',
  Visual: '시각 회귀',
  Reliability: '신뢰성',
  Accessibility: '접근성',
  Dataset: '데이터셋',
  Results: '결과',
  Comparison: '비교',
  Environment: '환경',
  Limitations: '한계',
  'Print / PDF': '인쇄·PDF',
  'Repository ↗': '레포지토리 ↗',
  open: '열기',
  Close: '닫기',
  'Launch application': '애플리케이션 열기',
  'QA dashboard': 'QA 대시보드',
  Documentation: '문서',
  'Full QA dashboard': '전체 QA 대시보드',
  'Not measured yet': '아직 측정되지 않음',
  'No measured data yet.': '측정된 데이터가 아직 없습니다.',
  'No run timeline recorded yet.': '기록된 실행 타임라인이 아직 없습니다.',

  // Section titles ----------------------------------------------------------
  'System architecture': '시스템 아키텍처',
  Layers: '계층 구조',
  Graph: '그래프',
  'Built-in tools': '내장 도구',
  'Execution event flow': '실행 이벤트 흐름',
  'HD2Lab design system': 'HD2Lab 디자인 시스템',
  'Brand assets': '브랜드 자산',
  'Benchmark status': '벤치마크 현황',
  'Comparison groups': '비교 그룹',
  'QA scorecard': 'QA 스코어카드',
  'Agent scenarios (S01–S20)': '에이전트 시나리오(S01–S20)',
  Budgets: '성능 예산',
  Bundle: '번들',
  'Runtime metrics': '런타임 지표',
  'Security guarantees': '보안 보장',
  'Security checks': '보안 점검',
  'Publication structure': '공개 구조',
  Pipeline: '배포 파이프라인',
  'Smoke test': '스모크 테스트',
  Screenshots: '스크린샷',
  'Diagrams & charts': '다이어그램과 차트',
  'Evidence index': '증적 색인',
  Verdict: '판정',
  Implemented: '구현 완료 항목',
  'Known limitations & unresolved': '알려진 한계와 미해결 항목',
  'What was built': '구현한 것',
  'Verdict inputs': '판정 입력값',
  'Test scorecard — Real Mode vs Mock Mode': '테스트 스코어카드 — Real 모드 대 Mock 모드',
  'Mock Mode scenarios (M01–M12)': 'Mock 모드 시나리오(M01–M12)',
  'Mock Mode benchmark': 'Mock 모드 벤치마크',
  'Requirement traceability': '요구사항 추적성',
  'Agent scenarios': '에이전트 시나리오',
  'Browser matrix': '브라우저 매트릭스',
  'Visual regression': '시각 회귀',
  'Evaluation dataset': '평가 데이터셋',
  'Results by group': '그룹별 결과',

  // Section notes -----------------------------------------------------------
  'Two provider adapters, one runtime. The rows are kept separate so a simulated-model PASS is never counted as a real-LLM PASS.':
    '공급자 어댑터는 두 개지만 런타임은 하나입니다. 시뮬레이션 모델의 PASS가 실제 LLM의 PASS로 계산되지 않도록 행을 분리해 두었습니다.',
  'Each scenario executes real tools against the isolated demo workspace; the answer quotes the actual tool output.':
    '각 시나리오는 격리된 데모 워크스페이스에서 실제 도구를 실행하며, 답변은 실제 도구 출력을 인용합니다.',
  'Warm-up 1 + 3 measured runs × 6 scenarios in the production build. Simulated streaming delay is measured separately and excluded from the real-runtime column.':
    '프로덕션 빌드에서 워밍업 1회에 측정 3회를 더해 시나리오 6종을 실행했습니다. 시뮬레이션 스트리밍 지연은 따로 측정해 실제 런타임 열에서 제외했습니다.',
  'Every item is implemented in the repository linked below; none is a placeholder screen.':
    '모든 항목은 아래에 링크된 레포지토리에 실제로 구현되어 있으며, 자리만 채우는 화면은 없습니다.',
  'Release PASS requires every line to be PASS. BLOCKED is never counted as PASS.':
    '릴리스 PASS는 모든 줄이 PASS여야 성립합니다. BLOCKED는 PASS로 계산하지 않습니다.',
  'Vite/React/TypeScript static app; the agent graph, tools, workspace and checkpointer run in the browser.':
    'Vite·React·TypeScript 정적 앱이며, 에이전트 그래프와 도구, 워크스페이스, 체크포인터가 모두 브라우저에서 실행됩니다.',
  'Each layer maps to source files listed in the Modules tab.':
    '각 계층은 모듈 탭에 정리된 소스 파일과 대응합니다.',
  'Compiled from src/agent/graph.ts. The inspector renders the same node and edge list returned by graph.getGraphAsync().':
    'src/agent/graph.ts에서 컴파일됩니다. 인스펙터는 graph.getGraphAsync()가 돌려준 노드·엣지 목록을 그대로 그립니다.',
  'Eleven tools with input and output schemas. External and write operations are governed by the permission policy.':
    '입력·출력 스키마를 갖춘 도구 11종입니다. 외부 호출과 쓰기 작업은 권한 정책의 지배를 받습니다.',
  "The inspector's timeline is fed by these events, not by animation.":
    '인스펙터 타임라인은 애니메이션이 아니라 실제 이벤트로 채워집니다.',
  'Generated from the source tree by scripts/build-manifest.mjs; line counts are real.':
    'scripts/build-manifest.mjs가 소스 트리에서 생성하며, 줄 수는 실제 값입니다.',
  'Tokens come from HyangDan2/ApplicationHub css/style.css at commit e19d0a2a; brand marks from HyangDan2.github.io at commit 9ae4fd94.':
    '토큰은 HyangDan2/ApplicationHub의 css/style.css(커밋 e19d0a2a)에서, 브랜드 마크는 HyangDan2.github.io(커밋 9ae4fd94)에서 가져왔습니다.',
  "The official HD2Lab mark is used unchanged; Rúna's mark is new work that keeps the same hard-edged geometry.":
    '공식 HD2Lab 마크는 그대로 사용하고, Rúna의 마크는 같은 직선형 기하 구조를 유지한 새 작업입니다.',
  'Pure LLM vs official LangGraph.js agent on the same task set. Fixture results are labelled and never mixed with a real model.':
    '같은 작업 집합에서 Pure LLM과 공식 LangGraph.js 에이전트를 비교합니다. 픽스처 결과는 따로 표시하며 실제 모델 결과와 섞지 않습니다.',
  'Statuses are PASS / FAIL / BLOCKED / NOT RUN. A screenshot alone never counts as a PASS.':
    '상태는 PASS / FAIL / BLOCKED / NOT RUN입니다. 스크린샷만으로는 PASS가 되지 않습니다.',
  'Targets are from WO-BNA-01-A §24. Actual values are measured on the production build.':
    '목표값은 WO-BNA-01-A §24에서 가져왔고, 실제 값은 프로덕션 빌드에서 측정했습니다.',
  'Enforced in code, not only documented.': '문서로만 두지 않고 코드로 강제합니다.',
  '.github/workflows/pages.yml — build, test gate, upload artifact, deploy.':
    '.github/workflows/pages.yml — 빌드, 테스트 게이트, 산출물 업로드, 배포 순서로 실행됩니다.',
  'Captured from the production build with Playwright; no mockups or generated images.':
    'Playwright로 프로덕션 빌드에서 캡처했습니다. 목업이나 생성 이미지는 쓰지 않았습니다.',
  'Requirement → test → evidence → verdict. SHA-256 is recorded for each artifact.':
    '요구사항 → 테스트 → 증적 → 판정 순으로 연결하고, 산출물마다 SHA-256을 기록합니다.',
  'PASS is only declared when every release gate is PASS.':
    '모든 릴리스 게이트가 PASS일 때만 PASS를 선언합니다.',
  'Every row links a requirement to a test method, an evidence file and a verdict.':
    '모든 행이 요구사항을 테스트 방법, 증적 파일, 판정과 연결합니다.',
  'S01–S20 executed against the production build with a scripted OpenAI-compatible server, separated from real-LLM results.':
    'S01–S20은 스크립트로 만든 OpenAI 호환 서버를 붙여 프로덕션 빌드에서 실행했고, 실제 LLM 결과와 분리해 두었습니다.',
  'Chromium, Firefox and WebKit on desktop and mobile viewports. Blocked rows state the host reason.':
    '데스크톱과 모바일 뷰포트에서 Chromium, Firefox, WebKit을 확인합니다. 차단된 행은 호스트 사유를 함께 적습니다.',
  'Six viewports × themes × three locales, compared against committed baselines.':
    '뷰포트 6종 × 테마 × 언어 3종을 커밋된 기준 이미지와 비교합니다.',
  '100× session CRUD, 100× tool execution, long history, multi-tab, reload mid-run, network and storage failures, checkpoint corruption, SW invalidation.':
    '세션 CRUD 100회, 도구 실행 100회, 긴 대화 이력, 다중 탭, 실행 중 새로고침, 네트워크·저장소 장애, 체크포인트 손상, 서비스 워커 무효화를 확인합니다.',
  'axe-core automated checks plus a keyboard-only run and reduced-motion pass.':
    'axe-core 자동 점검에 키보드만 사용하는 실행과 모션 감소 설정 통과를 더했습니다.',
  'At least 30 tasks across eight categories. Tool-required tasks are marked so a Pure LLM capability gap is not misread as reasoning skill.':
    '8개 분류에 걸쳐 30개 이상의 작업을 사용합니다. 도구가 필요한 작업을 표시해 Pure LLM의 기능 격차가 추론 능력 차이로 오해되지 않게 했습니다.',
  'Same model, temperature and prompts for both groups; fixture runs are labelled as fixtures.':
    '두 그룹에 같은 모델·온도·프롬프트를 사용하며, 픽스처 실행은 픽스처로 표시합니다.',
  'A blocked or unmeasured metric is reported as N/A/BLOCKED, never estimated.':
    '차단되었거나 측정하지 않은 지표는 N/A 또는 BLOCKED로 적고, 추정하지 않습니다.',

  // Table heads -------------------------------------------------------------
  Area: '영역',
  Asset: '자산',
  Path: '경로',
  'Source / commit': '출처·커밋',
  Browser: '브라우저',
  Version: '버전',
  Note: '비고',
  Check: '점검',
  Requirement: '요구사항',
  Status: '상태',
  Method: '방법',
  File: '파일',
  Raw: '원본',
  Kind: '종류',
  Gate: '게이트',
  'Real Mode': 'Real 모드',
  'Mock Mode': 'Mock 모드',
  Group: '그룹',
  Tools: '도구',
  'What it measures': '측정 항목',
  Artifact: '산출물',
  Category: '분류',
  Prompt: '프롬프트',
  Expected: '기대값',
  Page: '페이지',
  Tool: '도구',
  Violations: '위반 수',
  Actual: '실제값',
  Scenario: '시나리오',
  Duration: '소요 시간',
  Viewport: '뷰포트',
  Theme: '테마',
  Locale: '언어',
  Screen: '화면',
  Layer: '계층',
  Responsibility: '책임',
  Source: '소스',
  Metric: '지표',
  Target: '목표',
  Measured: '측정값',
  Package: '패키지',
  License: '라이선스',
  Role: '역할',
  Lines: '줄 수',
  Purpose: '목적',
  Route: '경로',
  Content: '내용',
  Task: '작업',
  Success: '성공',
  'Tool select': '도구 선택',
  'Tool exec': '도구 실행',
  Correct: '정답',
  Latency: '지연',
  Tokens: '토큰',
  'LLM calls': 'LLM 호출',
  Permission: '권한',

  // Overview ----------------------------------------------------------------
  'Browser-Native AI Agent on the official LangGraph.js runtime. One-shot build: implementation, QA, visual engineering documentation and release evidence. Every number below comes from a measured artifact; blocked items stay blocked.':
    '공식 LangGraph.js 런타임 위에서 동작하는 브라우저 네이티브 AI 에이전트입니다. 구현, QA, 시각 엔지니어링 문서, 릴리스 증적을 한 번에 만들었습니다. 아래 수치는 모두 측정된 산출물에서 가져왔으며, 차단된 항목은 차단된 그대로 둡니다.',
  Release: '릴리스',
  Date: '날짜',
  Commit: '커밋',
  'QA artifact': 'QA 산출물',
  Stack: '스택',
  'not generated': '생성되지 않음',
  'QA pass rate': 'QA 통과율',
  'Checks recorded': '기록된 점검 수',
  'Initial app JS (gzip)': '초기 앱 JS(gzip)',
  Diagrams: '다이어그램',
  'Real LLM': '실제 LLM',
  'Static, unit, integration, E2E, security, a11y': '정적 검사·단위·통합·E2E·보안·접근성',
  'Budget: ≤ 1 MB gzip': '예산: 1MB gzip 이하',
  'Captured from the production build': '프로덕션 빌드에서 캡처',
  'Mermaid sources + rendered SVG': 'Mermaid 원본 + 렌더링된 SVG',
  '3/3 tool tasks on a live endpoint': '실 엔드포인트에서 도구 작업 3/3',
  'Agent runtime': '에이전트 런타임',
  Provider: '공급자',
  Workspace: '워크스페이스',
  Checkpointer: '체크포인터',
  'Production build': '프로덕션 빌드',
  'Unit / integration / E2E': '단위·통합·E2E',
  'Real LLM tool calling': '실제 LLM 도구 호출',
  'Workspace / checkpoint persistence': '워크스페이스·체크포인트 지속성',
  'Secret leakage': '비밀 정보 유출',
  'GitHub Pages deployment': 'GitHub Pages 배포',
  'no live evidence': '라이브 증적 없음',

  // Runtime ---------------------------------------------------------------
  'Runtime guarantees': '런타임 보장',
  "Tool choice is entirely the model's; there is no regex or keyword intent router.":
    '도구 선택은 전적으로 모델의 몫입니다. 정규식이나 키워드로 의도를 가르는 라우터는 없습니다.',
  'Every tool call is validated against its Zod schema and its output against an output schema.':
    '모든 도구 호출은 Zod 스키마로, 출력은 출력 스키마로 검증합니다.',
  'A tool failure returns an error ToolMessage and the agent continues; it is not swallowed.':
    '도구가 실패하면 오류 ToolMessage를 반환하고 에이전트는 계속 진행합니다. 오류를 삼키지 않습니다.',
  'The same call repeated three times is refused (loop guard), and the graph has a hard iteration cap.':
    '같은 호출이 세 번 반복되면 거부하며(루프 가드), 그래프에는 하드 반복 상한이 있습니다.',
  'Cancellation aborts the request and the node; the last checkpoint stays resumable.':
    '취소하면 요청과 노드가 중단되고, 마지막 체크포인트는 그대로 이어서 실행할 수 있습니다.',
  'Approval is single-use: decisions are cleared after the tools node.':
    '승인은 1회용입니다. 도구 노드가 끝나면 결정이 지워집니다.',

  // Design ----------------------------------------------------------------
  Layout: '레이아웃',
  'Type & motion': '타이포그래피와 모션',
  '4/8px spacing scale (--space-1 … --space-16)': '4/8px 간격 스케일(--space-1 … --space-16)',
  'Header 52px; resizable 200–420px sidebar, 200–520px inspector': '헤더 52px, 사이드바 200–420px·인스펙터 200–520px 크기 조절',
  'Desktop body scroll removed; every panel scrolls independently': '데스크톱 본문 스크롤을 없애고 패널마다 따로 스크롤',
  'Mobile drawers, 100dvh, safe-area insets, 44px touch targets': '모바일 드로어, 100dvh, 안전 영역, 44px 터치 타깃',
  'Arial / Noto Sans KR, monospace for technical labels': 'Arial·Noto Sans KR, 기술 라벨은 고정폭 글꼴',
  '10–46px scale; 1.25/1.55/1.75 leading': '10–46px 스케일, 줄 간격 1.25/1.55/1.75',
  'Reduced-motion respected; no decorative animation': '모션 감소 설정을 따르고 장식용 애니메이션은 없음',
  'Focus-visible ring on every control; tooltips on icon buttons': '모든 컨트롤에 포커스 링, 아이콘 버튼에는 툴팁',
  Background: '배경',
  Surface: '표면',
  Raised: '상승면',
  Accent: '액센트',
  'Accent text': '액센트 텍스트',
  Ink: '잉크',
  Body: '본문',
  Muted: '보조 텍스트',
  Border: '테두리',

  // Benchmark -------------------------------------------------------------
  'Tasks across 8 categories': '8개 분류의 작업',
  'Task success (LangGraph)': '작업 성공률(LangGraph)',
  'Task success (Pure LLM)': '작업 성공률(Pure LLM)',
  'No live provider credential': '실 공급자 자격 증명 없음',
  'See results': '결과 보기',
  'Percent of tasks correct': '정답 작업 비율',
  'Same model, no tools': '같은 모델, 도구 없음',
  'Open benchmark dashboard': '벤치마크 대시보드 열기',
  'Pure LLM': 'Pure LLM',
  'Official LangGraph.js Agent': '공식 LangGraph.js 에이전트',
  AGCore: 'AGCore',
  'None': '없음',
  '11 built-in tools': '내장 도구 11종',
  'N/A': 'N/A',
  'Same model and prompts without tools; tool-required tasks are reported as capability differences.':
    '도구 없이 같은 모델과 프롬프트를 사용하며, 도구가 필요한 작업은 기능 차이로 보고합니다.',
  'Tool selection, multi-step execution, recovery, token use and end-to-end latency.':
    '도구 선택, 다단계 실행, 복구, 토큰 사용량, 종단 지연을 측정합니다.',
  'Named as a future comparison candidate; no AGPilot/HDAI repository was modified.':
    '향후 비교 후보로만 적어 두었고 AGPilot/HDAI 레포지토리는 수정하지 않았습니다.',
  'required': '필수',
  'optional': '선택',
  'yes': '예',
  'no': '아니오',
  'Not run': '미실행',
  'Not run yet': '아직 실행하지 않음',

  // QA --------------------------------------------------------------------
  checks: '개 점검',
  'Passing checks per area. Areas with zero checks appear at 0 until the suite runs.':
    '영역별 통과 점검 수입니다. 점검이 없는 영역은 스위트가 돌 때까지 0으로 표시됩니다.',

  // Performance -----------------------------------------------------------
  'JavaScript chunks, gzip bytes. Total {a} gzip / {b} raw.': 'JavaScript 청크의 gzip 크기입니다. 합계 {a} gzip / {b} 원본.',
  'Latency rows above are measured values (P50/P95). No per-run sample series is published, so no derived trend chart is drawn — a synthetic curve would be invented data.':
    '위 지연 값은 실측값(P50/P95)입니다. 실행별 표본 시계열을 공개하지 않으므로 추세 차트는 그리지 않습니다. 합성 곡선은 지어낸 데이터가 되기 때문입니다.',
  'TTFT P50': '첫 토큰 P50',
  'Total response P50': '전체 응답 P50',
  'Checkpoint save P50': '체크포인트 저장 P50',
  'Checkpoint restore P50': '체크포인트 복원 P50',

  // Security --------------------------------------------------------------
  'HTTP(S) and mixed content': 'HTTP(S)와 혼합 콘텐츠',
  'The model is simulated: these numbers describe graph overhead, state transitions, tool execution, checkpoint save and memory — never model intelligence.':
    '모델은 시뮬레이션입니다. 이 수치는 그래프 오버헤드, 상태 전이, 도구 실행, 체크포인트 저장, 메모리를 설명할 뿐 모델 지능을 뜻하지 않습니다.',
  'API key lives in a module-level map; nothing writes it to localStorage, IndexedDB, traces or reports.':
    'API 키는 모듈 수준 맵에만 있고 localStorage, IndexedDB, 트레이스, 리포트 어디에도 기록하지 않습니다.',
  'Trace export and error messages run through a redactor that removes registered secrets and Bearer tokens.':
    '트레이스 내보내기와 오류 메시지는 등록된 비밀 값과 Bearer 토큰을 지우는 마스킹을 거칩니다.',
  'Model output is parsed as Markdown with raw HTML escaped, then sanitized with DOMPurify; links are restricted to http(s)/mailto.':
    '모델 출력은 원시 HTML을 이스케이프해 Markdown으로 파싱한 뒤 DOMPurify로 정리하며, 링크는 http(s)·mailto로 제한합니다.',
  'Workspace paths reject .., absolute paths, backslashes and control characters.':
    '워크스페이스 경로는 .., 절대 경로, 역슬래시, 제어 문자를 거부합니다.',
  'ZIP import rejects manifest-less archives, expansion bombs and unsafe paths as a whole archive.':
    'ZIP 가져오기는 매니페스트 없는 압축, 압축 폭탄, 안전하지 않은 경로를 아카이브 전체 단위로 거부합니다.',
  'HTTP tool blocks loopback/private addresses, URL credentials, manual redirects and oversized bodies.':
    'HTTP 도구는 루프백·사설 주소, URL 자격 증명, 수동 리다이렉트, 과대 본문을 차단합니다.',
  'Approval is computed from the tool call, not model text; instructions inside files or tool output cannot approve anything.':
    '승인은 모델 텍스트가 아니라 도구 호출에서 계산합니다. 파일이나 도구 출력 속 지시로는 아무것도 승인할 수 없습니다.',
  'Web Locks keeps one writer per workspace; a second tab is read-only.':
    'Web Locks로 워크스페이스마다 쓰기 주체를 하나로 유지하며, 두 번째 탭은 읽기 전용입니다.',
  'GitHub Pages is HTTPS. A local LLM served over HTTP (for example http://localhost:1234) is blocked by the browser as mixed content; the app detects this before the request and reports mixed_content. Choose an HTTPS endpoint or a tunnel that terminates TLS.':
    'GitHub Pages는 HTTPS입니다. HTTP로 서비스하는 로컬 LLM(예: http://localhost:1234)은 브라우저가 혼합 콘텐츠로 차단하며, 앱은 요청 전에 이를 감지해 mixed_content로 알려 드립니다. HTTPS 엔드포인트나 TLS를 종료하는 터널을 사용하세요.',

  // Deployment ------------------------------------------------------------
  'Product landing': '제품 랜딩',
  Application: '애플리케이션',
  'Benchmark dashboard': '벤치마크 대시보드',
  'Engineering dashboard': '엔지니어링 대시보드',
  'the pushed commit (main or beta)': '푸시된 커밋(main 또는 beta)',
  'locked dependency graph': '잠긴 의존성 그래프',
  'production bundle': '프로덕션 번들',
  'unit + integration': '단위 + 통합',
  'github-pages environment': 'github-pages 환경',
  'Rollback policy: if a deployed defect is critical, redeploy the last good artifact; a first deployment with a defect is withdrawn rather than left live.':
    '롤백 정책: 배포된 결함이 치명적이면 마지막 정상 산출물을 다시 배포합니다. 첫 배포에 결함이 있으면 라이브에 두지 않고 철회합니다.',
  'The route table is written by scripts/smoke-deployed.mjs once Pages serves the site.':
    '경로 표는 Pages가 사이트를 서비스한 뒤 scripts/smoke-deployed.mjs가 기록합니다.',
  'JS/CSS asset paths': 'JS·CSS 자산 경로',
  'Asset paths are checked with the deployed smoke.': '자산 경로는 배포 스모크에서 함께 확인합니다.',
  'IndexedDB + provider + agent run': 'IndexedDB + 공급자 + 에이전트 실행',
  'The agent run is verified locally in docs/qa/ until the deployed smoke records it.':
    '배포 스모크가 기록되기 전까지 에이전트 실행은 docs/qa/에서 로컬로 검증합니다.',
  'HTTP 200 for the published routes': '공개 경로 HTTP 200',
  'No live smoke evidence yet; the local production build is the only record.':
    '라이브 스모크 증적이 아직 없습니다. 로컬 프로덕션 빌드가 유일한 기록입니다.',

  // Conclusion ------------------------------------------------------------
  'FAIL — defects remain': 'FAIL — 결함이 남아 있음',
  'BLOCKED — release gates incomplete': 'BLOCKED — 릴리스 게이트 미완료',
  'Fix the {n} failing check(s) before release.': '릴리스 전에 실패한 점검 {n}건을 고쳐야 합니다.',
  'Real-provider tool calling is BLOCKED in this environment (no live credential).':
    '이 환경에서는 실제 공급자의 도구 호출이 BLOCKED입니다(라이브 자격 증명 없음).',
  'The public deployment has not been smoke-tested yet.': '공개 배포는 아직 스모크 테스트하지 않았습니다.',
  'Single LangGraph runtime with streaming, tool loop, iteration cap, cancellation, failure recovery, trace and human approval.':
    '스트리밍, 도구 루프, 반복 상한, 취소, 장애 복구, 트레이스, 사람 승인을 갖춘 단일 LangGraph 런타임입니다.',
  'OpenAI-compatible provider adapter with model listing, manual registration, capability probe and readiness separation.':
    '모델 목록 조회, 수동 등록, 기능 탐색, 준비 상태 분리를 지원하는 OpenAI 호환 공급자 어댑터입니다.',
  'Eleven built-in tools with schemas, permission policy and no dynamic code execution.':
    '스키마와 권한 정책을 갖추고 동적 코드 실행이 없는 내장 도구 11종입니다.',
  'IndexedDB workspace, official-contract checkpointer, ZIP export/import, storage warnings, multi-tab lock.':
    'IndexedDB 워크스페이스, 공식 규격 체크포인터, ZIP 내보내기·가져오기, 저장 공간 경고, 다중 탭 잠금입니다.',
  'HD2Lab UI with dark/light/system themes, three resizable panels, graph/timeline/state/checkpoint inspector.':
    '다크·라이트·시스템 테마, 크기 조절 가능한 3개 패널, 그래프·타임라인·상태·체크포인트 인스펙터를 갖춘 HD2Lab UI입니다.',
  'Onboarding, eight sample workspaces, interactive tutorial, EN/KO/JA localization, PWA shell.':
    '온보딩, 샘플 워크스페이스 8종, 대화형 튜토리얼, EN/KO/JA 다국어, PWA 셸을 제공합니다.',
  'Landing page, five publication routes, engineering/QA/benchmark dashboards, 10 diagrams, 12 screenshots, 10 charts.':
    '랜딩 페이지, 공개 경로 5종, 엔지니어링·QA·벤치마크 대시보드, 다이어그램 10종, 스크린샷 12장, 차트 10종입니다.',
  'Real LLM verification passed with 3/3 tool tasks on a public anonymous endpoint; fixture runs are still labelled separately.':
    '공개 익명 엔드포인트에서 도구 작업 3/3으로 실제 LLM 검증을 통과했습니다. 픽스처 실행은 여전히 따로 표시합니다.',
  'Firefox/WebKit E2E is blocked in this container by missing GTK/WebKit host libraries; Chromium is verified locally and on the live deployment.':
    '이 컨테이너에서는 GTK·WebKit 호스트 라이브러리가 없어 Firefox/WebKit E2E가 차단되어 있습니다. Chromium은 로컬과 라이브 배포에서 검증했습니다.',
  'GitHub Pages deployment and the live smoke test are not verified yet.':
    'GitHub Pages 배포와 라이브 스모크 테스트는 아직 검증되지 않았습니다.',
  "LangGraph 1.7's interrupt() needs AsyncLocalStorage (absent in browsers), so approval uses the official compile-time breakpoint plus state update.":
    'LangGraph 1.7의 interrupt()는 AsyncLocalStorage(브라우저에 없음)를 필요로 하므로, 승인은 공식 컴파일 타임 중단점과 상태 갱신으로 처리합니다.',
  'Workspace data can be evicted by the browser; export a ZIP for durable storage.':
    '브라우저가 워크스페이스 데이터를 비울 수 있으니, 오래 보관하려면 ZIP으로 내보내세요.',

  // Fallbacks -------------------------------------------------------------
  'No live provider credential in this environment, so real-model benchmark rows are BLOCKED.':
    '이 환경에는 실제 공급자 자격 증명이 없어 실제 모델 벤치마크 행이 BLOCKED입니다.',
  'Fixture results exercise the graph and tool pipeline deterministically; they do not measure an LLM.':
    '픽스처 결과는 그래프와 도구 파이프라인을 결정적으로 검증할 뿐 LLM을 측정하지 않습니다.',
  'AGCore is a comparison candidate only; its repositories were not modified.':
    'AGCore는 비교 후보일 뿐이며 해당 레포지토리는 수정하지 않았습니다.',

  'LOCAL PASS · not verified live': '로컬 통과 · 라이브 미검증',
  'HTTP 200 for the published URLs': '공개 URL HTTP 200',
  Dependencies: '의존성',
  'Runtime tab': '런타임 탭',
  'Provider guide': '공급자 가이드',
  'Tool checks': '도구 점검',
  'Persistence checks': '영속성 점검',
  'Persistence spec': '영속성 명세',
  'Design tab': '디자인 탭',
  'Deployment tab': '배포 탭',
  'checks pass': '점검 통과',
  'stay BLOCKED and are not counted as PASS': '건은 BLOCKED로 남아 PASS에 포함되지 않습니다',
  Blocked: '차단',
  'The live smoke is recorded as {status}.': '라이브 스모크 상태는 {status}입니다.',
  'is generated by the QA scripts and written into': '항목은 QA 스크립트가 생성해',
  '. Until then this view reports N/A rather than inventing numbers.': '에 기록합니다. 그전까지 이 화면은 수치를 지어내지 않고 N/A로 표시합니다.',
  'There is no agent server. The page calls only the OpenAI-compatible endpoint the user configures. A graph step writes a checkpoint to IndexedDB before the next step begins; a tool result is written as a pending write, which is how a resumed run avoids executing the same tool twice. Sensitive calls pause at a compile-time breakpoint after the approval node and resume once the user decision is written into the checkpoint with graph.updateState().':
    '에이전트 서버는 없습니다. 페이지는 사용자가 설정한 OpenAI 호환 엔드포인트만 호출합니다. 그래프의 한 단계는 다음 단계가 시작되기 전에 체크포인트를 IndexedDB에 기록하고, 도구 결과는 대기 중인 쓰기로 남겨 이어서 실행할 때 같은 도구를 두 번 실행하지 않습니다. 민감한 호출은 승인 노드 뒤의 컴파일 타임 중단점에서 멈추고, 사용자의 결정이 graph.updateState()로 체크포인트에 기록된 뒤 재개됩니다.',

  // Misc ------------------------------------------------------------------
  'Toggle theme': '테마 전환',
  'Report an issue': '문제 신고',
  'open ↗': '열기 ↗',
  "The public deployment is live at {url}; the last recorded live smoke ({run}) saw {n} published URLs at 200 and {errors} console errors.":
    '공개 배포가 {url}에서 라이브입니다. 마지막 라이브 스모크({run})에서 공개 URL {n}개가 200을 반환했고 콘솔 오류는 {errors}건이었습니다.',
};

const JA: Record<string, string> = {
  Product: '製品',
  App: 'アプリ',
  Docs: 'ドキュメント',
  Engineering: 'エンジニアリング',
  Benchmark: 'ベンチマーク',
  Overview: '概要',
  Architecture: 'アーキテクチャ',
  Runtime: 'ランタイム',
  Modules: 'モジュール',
  'Design System': 'デザインシステム',
  Performance: 'パフォーマンス',
  Security: 'セキュリティ',
  Deployment: 'デプロイ',
  Evidence: 'エビデンス',
  Conclusion: '結論',
  'QA Overview': 'QA 概要',
  Scorecard: 'スコアカード',
  Scenarios: 'シナリオ',
  Browsers: 'ブラウザ',
  Visual: 'ビジュアル回帰',
  Reliability: '信頼性',
  Accessibility: 'アクセシビリティ',
  Dataset: 'データセット',
  Results: '結果',
  Comparison: '比較',
  Environment: '環境',
  Limitations: '制約',
  'Print / PDF': '印刷・PDF',
  'Repository ↗': 'リポジトリ ↗',
  open: '開く',
  Close: '閉じる',
  'Launch application': 'アプリケーションを開く',
  'QA dashboard': 'QA ダッシュボード',
  Documentation: 'ドキュメント',
  'Full QA dashboard': 'QA ダッシュボード全体',
  'Not measured yet': 'まだ測定されていません',
  'No measured data yet.': '測定データはまだありません。',
  'No run timeline recorded yet.': '実行タイムラインの記録はまだありません。',
  'System architecture': 'システムアーキテクチャ',
  Layers: 'レイヤー構成',
  Graph: 'グラフ',
  'Built-in tools': '組み込みツール',
  'Execution event flow': '実行イベントの流れ',
  'HD2Lab design system': 'HD2Lab デザインシステム',
  'Brand assets': 'ブランドアセット',
  'Benchmark status': 'ベンチマーク状況',
  'Comparison groups': '比較グループ',
  'QA scorecard': 'QA スコアカード',
  'Agent scenarios (S01–S20)': 'エージェントシナリオ(S01–S20)',
  Budgets: 'パフォーマンス予算',
  Bundle: 'バンドル',
  'Runtime metrics': 'ランタイム指標',
  'Security guarantees': 'セキュリティ保証',
  'Security checks': 'セキュリティチェック',
  'Publication structure': '公開構成',
  Pipeline: 'デプロイパイプライン',
  'Smoke test': 'スモークテスト',
  Screenshots: 'スクリーンショット',
  'Diagrams & charts': 'ダイアグラムとチャート',
  'Evidence index': 'エビデンス索引',
  Verdict: '判定',
  Implemented: '実装済み項目',
  'Known limitations & unresolved': '既知の制約と未解決事項',
  'What was built': '実装したもの',
  'Verdict inputs': '判定の入力',
  'Test scorecard — Real Mode vs Mock Mode': 'テストスコアカード — Real モード対 Mock モード',
  'Mock Mode scenarios (M01–M12)': 'Mock モードシナリオ(M01–M12)',
  'Mock Mode benchmark': 'Mock モードベンチマーク',
  'Requirement traceability': '要件トレーサビリティ',
  'Agent scenarios': 'エージェントシナリオ',
  'Browser matrix': 'ブラウザマトリクス',
  'Visual regression': 'ビジュアル回帰',
  'Evaluation dataset': '評価データセット',
  'Results by group': 'グループ別の結果',
  Area: '領域',
  Asset: 'アセット',
  Path: 'パス',
  'Source / commit': '出典・コミット',
  Browser: 'ブラウザ',
  Version: 'バージョン',
  Note: '備考',
  Check: 'チェック',
  Requirement: '要件',
  Status: '状態',
  Method: '方法',
  File: 'ファイル',
  Raw: '元サイズ',
  Kind: '種類',
  Gate: 'ゲート',
  'Real Mode': 'Real モード',
  'Mock Mode': 'Mock モード',
  Group: 'グループ',
  Tools: 'ツール',
  'What it measures': '測定項目',
  Artifact: '成果物',
  Category: '分類',
  Prompt: 'プロンプト',
  Expected: '期待値',
  Page: 'ページ',
  Tool: 'ツール',
  Violations: '違反数',
  Actual: '実測値',
  Scenario: 'シナリオ',
  Duration: '所要時間',
  Viewport: 'ビューポート',
  Theme: 'テーマ',
  Locale: '言語',
  Screen: '画面',
  Layer: 'レイヤー',
  Responsibility: '責務',
  Source: 'ソース',
  Metric: '指標',
  Target: '目標',
  Measured: '測定値',
  Package: 'パッケージ',
  License: 'ライセンス',
  Role: '役割',
  Lines: '行数',
  Purpose: '目的',
  Route: 'パス',
  Content: '内容',
  Task: 'タスク',
  Success: '成功',
  'Tool select': 'ツール選択',
  'Tool exec': 'ツール実行',
  Correct: '正解',
  Latency: 'レイテンシ',
  Tokens: 'トークン',
  'LLM calls': 'LLM 呼び出し',
  Permission: '権限',
  Release: 'リリース',
  Date: '日付',
  Commit: 'コミット',
  'QA artifact': 'QA 成果物',
  Stack: 'スタック',
  'not generated': '未生成',
  'QA pass rate': 'QA 合格率',
  'Checks recorded': '記録されたチェック数',
  'Initial app JS (gzip)': '初期アプリ JS(gzip)',
  Diagrams: 'ダイアグラム',
  'Real LLM': '実 LLM',
  Agent: 'エージェント',
  'Agent runtime': 'エージェントランタイム',
  Provider: 'プロバイダー',
  Workspace: 'ワークスペース',
  Checkpointer: 'チェックポインタ',
  'Production build': 'プロダクションビルド',
  'Unit / integration / E2E': '単体・統合・E2E',
  'Real LLM tool calling': '実 LLM ツール呼び出し',
  'Workspace / checkpoint persistence': 'ワークスペース・チェックポイント永続化',
  'Secret leakage': 'シークレット漏洩',
  'GitHub Pages deployment': 'GitHub Pages デプロイ',
  'no live evidence': 'ライブ証跡なし',
  'Runtime guarantees': 'ランタイム保証',
  Layout: 'レイアウト',
  'Type & motion': 'タイポグラフィとモーション',
  Background: '背景',
  Surface: 'サーフェス',
  Raised: '浮上面',
  Accent: 'アクセント',
  'Accent text': 'アクセント文字',
  Ink: 'インク',
  Body: '本文',
  Muted: '補助文字',
  Border: '境界線',
  'HTTP(S) and mixed content': 'HTTP(S) と混合コンテンツ',
  'TTFT P50': '初回トークン P50',
  'Total response P50': '応答全体 P50',
  'Checkpoint save P50': 'チェックポイント保存 P50',
  'Checkpoint restore P50': 'チェックポイント復元 P50',
  'Product landing': '製品ランディング',
  Application: 'アプリケーション',
  'Benchmark dashboard': 'ベンチマークダッシュボード',
  'Engineering dashboard': 'エンジニアリングダッシュボード',
  'JS/CSS asset paths': 'JS・CSS アセットパス',
  Service: 'サービス',
  'Toggle theme': 'テーマ切り替え',
  checks: '件のチェック',
};

const MAPS: Record<string, Record<string, string>> = { ko: KO, ja: JA };

/** Translate a dashboard string by its English source text. */
export function translateDash(locale: string, text: string | undefined | null): string {
  if (!text) return '';
  const map = MAPS[locale];
  return map?.[text] ?? text;
}

export function useDashT() {
  const { locale } = useI18n();
  return (text: string | undefined | null) => translateDash(locale, text);
}
