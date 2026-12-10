import { HD2LabMark, RunaLogo, RunaMark } from '../brand/Logo';
import { Icon } from '../ui/Icons';
import release from '../data/release.json';

const BASE = import.meta.env.BASE_URL;

const FEATURES = [
  {
    icon: 'zap',
    title: 'Serverless agent runtime',
    body: 'No agent server is installed or operated. The graph runs in this tab and calls only the LLM API you configure.',
  },
  {
    icon: 'layers',
    title: 'Official LangGraph.js',
    body: 'START → LLM → conditional edge → tool execution → LLM → END, compiled with @langchain/langgraph 1.7.7 and a real checkpointer.',
  },
  {
    icon: 'chart',
    title: 'Real-time execution visualization',
    body: 'The inspector draws the compiled graph and highlights nodes and edges from actual runtime events, with tool arguments, token usage and latency.',
  },
  {
    icon: 'folder',
    title: 'Browser workspace',
    body: 'Files, sessions and checkpoints live in IndexedDB. Upload, create, search, export and import a workspace as a ZIP.',
  },
  {
    icon: 'database',
    title: 'Persistent sessions',
    body: 'A checkpoint is written after every step. Reload or close the tab, then resume without running completed tool calls twice.',
  },
  {
    icon: 'key',
    title: 'Bring your own key',
    body: 'Any OpenAI-compatible endpoint. The API key stays in memory for this tab and never enters storage, logs, traces or screenshots.',
  },
] as const;

const STEPS = [
  { title: 'Open the application', body: 'Launch Rúna. Everything is served as static files from GitHub Pages — there is no backend.' },
  { title: 'Connect your provider', body: 'Enter a base URL, API key and model ID. Test the connection, then verify streaming and tool calling with a real request.' },
  { title: 'Ask the agent to work', body: 'Create or open a sample workspace and send a request. Watch the graph, tools, tokens and checkpoint in the inspector.' },
];

export function Landing() {
  return (
    <div className="landing">
      <header className="landing-header">
        <div className="landing-shell landing-header-inner">
          <a className="landing-brand" href={BASE} aria-label="Rúna home">
            <HD2LabMark size={22} />
            <span className="landing-brand-text">HD<sup>2</sup>LAB</span>
            <span className="landing-brand-sub">PKPilot0025</span>
          </a>
          <nav className="landing-nav" aria-label="Primary">
            <a href="#features">Features</a>
            <a href="#architecture">Architecture</a>
            <a href={`${BASE}docs/`}>Docs</a>
            <a href={`${BASE}report/`}>Engineering</a>
            <a href={`${BASE}qa/`}>QA</a>
            <a href={`${BASE}benchmark/`}>Benchmark</a>
            <a href="https://github.com/HyangDan2/PKPilot0025" target="_blank" rel="noreferrer noopener">GitHub ↗</a>
          </nav>
          <a className="btn btn-primary" href={`${BASE}app/`}>
            Launch application <Icon name="external" size={13} />
          </a>
          <a className="btn btn-demo" data-testid="landing-demo-cta" href={`${BASE}app/?mode=mock`}>
            Try demo
          </a>
        </div>
      </header>

      <main>
        <section className="landing-hero landing-shell">
          <div className="hero-copy">
            <p className="landing-eyebrow"><span className="dot dot-ok" /> Hello, World! · Beyond Dimensions!</p>
            <div className="hero-lockup">
              <RunaLogo size={40} productName="Rúna" />
            </div>
            <h1>Browser-Native<br />AI Agent</h1>
            <p className="hero-lede">
              Rúna is a real LangGraph.js agent that runs entirely in your browser tab. It chooses its own tools,
              executes them, keeps a checkpoint of every step and shows you the execution as it happens.
              No agent server. No account. Your key, your endpoint, your browser.
            </p>
            <div className="hero-actions">
              <a className="btn btn-primary btn-lg" data-testid="hero-launch" href={`${BASE}app/`}>
                Launch application <Icon name="chevronRight" size={14} />
              </a>
              <a className="btn btn-lg btn-demo" data-testid="hero-demo" href={`${BASE}app/?mode=mock`}>
                <Icon name="sparkle" size={14} /> Try Demo — No API Key Required
              </a>
            </div>
            <dl className="hero-meta">
              <div><dt>Runtime</dt><dd>@langchain/langgraph 1.7.7</dd></div>
              <div><dt>Release</dt><dd>v{release.version} · {release.date}</dd></div>
              <div><dt>License</dt><dd>MIT</dd></div>
            </dl>
          </div>
          <figure className="hero-visual">
            <div className="hero-frame">
              <img src={`${BASE}screenshots/02-desktop-main.png`} alt="Rúna desktop interface: workspace explorer, conversation and runtime inspector." loading="eager" width="1440" height="900" />
            </div>
            <figcaption>Desktop workspace: file explorer, conversation, and the live LangGraph inspector.</figcaption>
          </figure>
        </section>

        <section className="landing-section landing-shell" id="features">
          <div className="section-head">
            <p className="landing-eyebrow">What it does</p>
            <h2>An agent you can inspect</h2>
            <p>The product is the runtime, not a mock-up. Every claim below is exercised by the QA suite linked at the bottom of this page.</p>
          </div>
          <div className="feature-grid">
            {FEATURES.map((feature) => (
              <article className="feature-card" key={feature.title}>
                <Icon name={feature.icon as never} size={20} />
                <h3>{feature.title}</h3>
                <p>{feature.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-section landing-shell" id="screens">
          <div className="section-head">
            <p className="landing-eyebrow">Product screenshots</p>
            <h2>The working application</h2>
            <p>Captured from the production build during QA. Each image is linked to its evidence file in the engineering dashboard.</p>
          </div>
          <div className="screen-grid">
            <figure>
              <img src={`${BASE}screenshots/05-runtime-inspector.png`} alt="Streaming answer with the agent node active in the runtime inspector." loading="lazy" />
              <figcaption>Streaming response and live node state</figcaption>
            </figure>
            <figure>
              <img src={`${BASE}screenshots/10-workspace-files.png`} alt="Two tool calls executed in sequence with results shown in the inspector." loading="lazy" />
              <figcaption>Multi-tool execution</figcaption>
            </figure>
            <figure>
              <img src={`${BASE}screenshots/09-chart-artifact.png`} alt="CSV analysis with a bar chart rendered from the create_chart tool." loading="lazy" />
              <figcaption>CSV analysis and chart artifact</figcaption>
            </figure>
            <figure>
              <img src={`${BASE}screenshots/04-mobile-main.png`} alt="Rúna mobile layout with collapsible panels and conversation-first layout." loading="lazy" />
              <figcaption>Mobile, conversation-first</figcaption>
            </figure>
          </div>
        </section>

        <section className="landing-section landing-shell" id="architecture">
          <div className="section-head">
            <p className="landing-eyebrow">Architecture</p>
            <h2>Static files, one graph, no server</h2>
            <p>Vite + React + TypeScript on GitHub Pages. The graph, tools, workspace and checkpointer all run in the browser; only the provider API is remote.</p>
          </div>
          <div className="architecture-band">
            <img src={`${BASE}diagrams/01-system-architecture.svg`} alt="System architecture: browser application, LangGraph runtime, tools, IndexedDB and the external LLM provider." loading="lazy" />
            <ul className="architecture-list">
              <li><Icon name="layers" size={15} /><div><strong>Application layer</strong><span>React shell, chat, workspace explorer, runtime inspector, settings.</span></div></li>
              <li><Icon name="zap" size={15} /><div><strong>Agent runtime</strong><span>StateGraph with a conditional edge, an approval breakpoint and a tool node; streaming and cancellation are real.</span></div></li>
              <li><Icon name="terminal" size={15} /><div><strong>Tool registry</strong><span>Eleven built-in tools with input/output schemas. No eval, no Function; external HTTP and overwrites need approval.</span></div></li>
              <li><Icon name="database" size={15} /><div><strong>Persistence</strong><span>IndexedDB workspace plus an IndexedDB checkpointer implementing the official saver contract.</span></div></li>
              <li><Icon name="globe" size={15} /><div><strong>Provider</strong><span>OpenAI-compatible adapter: model listing, capability probe, eight typed error classes.</span></div></li>
            </ul>
          </div>
        </section>

        <section className="landing-section landing-shell" id="quickstart">
          <div className="section-head">
            <p className="landing-eyebrow">Quick start</p>
            <h2>Three steps</h2>
          </div>
          <ol className="quickstart">
            {STEPS.map((step, index) => (
              <li key={step.title}>
                <span className="step-number">{String(index + 1).padStart(2, '0')}</span>
                <div>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="honesty-note">
            <Icon name="info" size={14} />
            Rúna needs an OpenAI-compatible LLM endpoint for Real Mode. With no key, press{' '}
            <a href={`${BASE}app/?mode=mock`}>Try Demo — No API Key Required</a>: a simulated model on the same real graph, tools,
            workspace and checkpointer, with no network calls. Real-provider verification status is published in the{' '}
            <a href={`${BASE}qa/`}>QA dashboard</a> — never assumed.
          </p>
        </section>

        <section className="landing-section landing-shell" id="evidence">
          <div className="section-head">
            <p className="landing-eyebrow">Engineering evidence</p>
            <h2>Inspect the work</h2>
          </div>
          <div className="evidence-grid">
            <a className="evidence-card" href={`${BASE}report/`}>
              <Icon name="chart" size={18} />
              <h3>Engineering dashboard</h3>
              <p>Architecture, modules, runtime spec, design system, benchmark and the full evidence index.</p>
            </a>
            <a className="evidence-card" href={`${BASE}qa/`}>
              <Icon name="shield" size={18} />
              <h3>QA dashboard</h3>
              <p>Pass/fail/blocked scorecard, 20 agent scenarios, browser matrix, visual regression, security and accessibility.</p>
            </a>
            <a className="evidence-card" href={`${BASE}benchmark/`}>
              <Icon name="chart" size={18} />
              <h3>Benchmark</h3>
              <p>30+ task dataset, Pure LLM vs LangGraph agent comparison, environment and limitations.</p>
            </a>
            <a className="evidence-card" href={`${BASE}docs/`}>
              <Icon name="file" size={18} />
              <h3>Documentation</h3>
              <p>Product overview, architecture, runtime and tool specs, user and developer manuals, security.</p>
            </a>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-shell landing-footer-inner">
          <div className="footer-brand">
            <RunaMark size={22} />
            <div>
              <strong>Rúna</strong>
              <span>PKPilot0025 · HD<sup>2</sup>LAB</span>
            </div>
          </div>
          <p className="footer-note">Hello, World! Beyond Dimensions! A browser-native agent built as a reference runtime for HD2Lab.</p>
          <div className="footer-links">
            <a href={`${BASE}docs/`}>Documentation</a>
            <a href={`${BASE}report/`}>Engineering</a>
            <a href={`${BASE}qa/`}>QA</a>
            <a href="https://github.com/HyangDan2/PKPilot0025" target="_blank" rel="noreferrer noopener">GitHub</a>
            <a href="mailto:hyperdimensionaldesignlab@gmail.com">Contact</a>
          </div>
          <p className="footer-legal">© 2026 HD2Lab · MIT License · hyperdimensionaldesignlab@gmail.com</p>
        </div>
      </footer>
    </div>
  );
}
