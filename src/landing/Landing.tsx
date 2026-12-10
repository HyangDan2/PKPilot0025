import { HD2LabMark, RunaLogo, RunaMark } from '../brand/Logo';
import { Icon } from '../ui/Icons';
import { useI18n } from '../i18n/I18nProvider';
import { LocaleSwitch } from '../i18n/LocaleSwitch';
import { usePageTitle } from '../i18n/usePageTitle';
import { ThemeSwitch } from '../theme/ThemeSwitch';
import release from '../data/release.json';

const BASE = import.meta.env.BASE_URL;

const FEATURES = [
  { id: 'serverless', icon: 'zap' },
  { id: 'langgraph', icon: 'layers' },
  { id: 'inspector', icon: 'chart' },
  { id: 'workspace', icon: 'folder' },
  { id: 'sessions', icon: 'database' },
  { id: 'key', icon: 'key' },
] as const;

const STEPS = ['step1', 'step2', 'step3'] as const;

const ARCH_LAYERS = ['app', 'runtime', 'tools', 'persistence', 'provider'] as const;

export function Landing() {
  const { t } = useI18n();
  usePageTitle(t('landing.meta.title'));

  return (
    <div className="landing">
      <header className="landing-header">
        <div className="landing-shell landing-header-inner">
          <a className="landing-brand" href={BASE} aria-label={t('landing.home')}>
            <HD2LabMark size={22} />
            <span className="landing-brand-text">HD2Lab</span>
            <span className="landing-brand-sub">PKPilot0025</span>
          </a>
          <nav className="landing-nav" aria-label={t('landing.nav.label')}>
            <a href="#features">{t('landing.nav.features')}</a>
            <a href="#architecture">{t('landing.nav.architecture')}</a>
            <a href={`${BASE}docs/`}>{t('nav.docs')}</a>
            <a href={`${BASE}report/`}>{t('nav.report')}</a>
            <a href={`${BASE}qa/`}>{t('nav.qa')}</a>
            <a href={`${BASE}benchmark/`}>{t('nav.benchmark')}</a>
            <a href="https://github.com/HyangDan2/PKPilot0025" target="_blank" rel="noreferrer noopener">
              {t('nav.github')} ↗
            </a>
          </nav>
          <div className="landing-tools">
            <LocaleSwitch />
            <ThemeSwitch />
            <a className="btn btn-demo" data-testid="landing-demo-cta" href={`${BASE}app/?mode=mock`}>
              {t('landing.cta.demo')}
            </a>
            <a className="btn btn-primary" href={`${BASE}app/`}>
              {t('landing.cta.launch')} <Icon name="external" size={13} />
            </a>
          </div>
        </div>
      </header>

      <main>
        <section className="landing-hero landing-shell">
          <div className="hero-copy">
            <p className="landing-eyebrow">
              <span className="dot dot-ok" /> {t('landing.hero.eyebrow')}
            </p>
            <div className="hero-lockup">
              <RunaLogo size={40} productName="Rúna" />
            </div>
            <h1>
              {t('landing.hero.title1')}
              <br />
              {t('landing.hero.title2')}
            </h1>
            <p className="hero-lede">{t('landing.hero.lede')}</p>
            <div className="hero-actions">
              <a className="btn btn-primary btn-lg" data-testid="hero-launch" href={`${BASE}app/`}>
                {t('landing.cta.launch')} <Icon name="chevronRight" size={14} />
              </a>
              <a className="btn btn-lg btn-demo" data-testid="hero-demo" href={`${BASE}app/?mode=mock`}>
                <Icon name="sparkle" size={14} /> {t('landing.cta.demoLong')}
              </a>
            </div>
            <dl className="hero-meta">
              <div>
                <dt>{t('landing.hero.meta.runtime')}</dt>
                <dd>@langchain/langgraph 1.7.7</dd>
              </div>
              <div>
                <dt>{t('landing.hero.meta.release')}</dt>
                <dd>
                  v{release.version} · {release.date}
                </dd>
              </div>
              <div>
                <dt>{t('landing.hero.meta.license')}</dt>
                <dd>MIT</dd>
              </div>
            </dl>
          </div>
          <figure className="hero-visual">
            <div className="hero-frame">
              <img
                src={`${BASE}screenshots/02-desktop-main.png`}
                alt={t('landing.hero.imageAlt')}
                loading="eager"
                width={1440}
                height={900}
              />
            </div>
            <figcaption>{t('landing.hero.figcaption')}</figcaption>
          </figure>
        </section>

        <section className="landing-section landing-shell" id="features">
          <div className="section-head">
            <p className="landing-eyebrow">{t('landing.features.eyebrow')}</p>
            <h2>{t('landing.features.title')}</h2>
            <p>{t('landing.features.lede')}</p>
          </div>
          <div className="feature-grid">
            {FEATURES.map((feature) => (
              <article className="feature-card" key={feature.id}>
                <Icon name={feature.icon as never} size={20} />
                <h3>{t(`landing.features.${feature.id}.title`)}</h3>
                <p>{t(`landing.features.${feature.id}.body`)}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-section landing-shell" id="screens">
          <div className="section-head">
            <p className="landing-eyebrow">{t('landing.screens.eyebrow')}</p>
            <h2>{t('landing.screens.title')}</h2>
            <p>{t('landing.screens.lede')}</p>
          </div>
          <div className="screen-grid">
            <figure>
              <img src={`${BASE}screenshots/05-runtime-inspector.png`} alt={t('landing.screens.s1')} loading="lazy" />
              <figcaption>{t('landing.screens.s1')}</figcaption>
            </figure>
            <figure>
              <img src={`${BASE}screenshots/10-workspace-files.png`} alt={t('landing.screens.s2')} loading="lazy" />
              <figcaption>{t('landing.screens.s2')}</figcaption>
            </figure>
            <figure>
              <img src={`${BASE}screenshots/09-chart-artifact.png`} alt={t('landing.screens.s3')} loading="lazy" />
              <figcaption>{t('landing.screens.s3')}</figcaption>
            </figure>
            <figure>
              <img src={`${BASE}screenshots/04-mobile-main.png`} alt={t('landing.screens.s4')} loading="lazy" />
              <figcaption>{t('landing.screens.s4')}</figcaption>
            </figure>
          </div>
        </section>

        <section className="landing-section landing-shell" id="architecture">
          <div className="section-head">
            <p className="landing-eyebrow">{t('landing.arch.eyebrow')}</p>
            <h2>{t('landing.arch.title')}</h2>
            <p>{t('landing.arch.lede')}</p>
          </div>
          <div className="architecture-band">
            <img src={`${BASE}diagrams/01-system-architecture.svg`} alt={t('landing.arch.imageAlt')} loading="lazy" />
            <ul className="architecture-list">
              {ARCH_LAYERS.map((layer) => (
                <li key={layer}>
                  <Icon
                    name={
                      (layer === 'app'
                        ? 'layers'
                        : layer === 'runtime'
                          ? 'zap'
                          : layer === 'tools'
                            ? 'terminal'
                            : layer === 'persistence'
                              ? 'database'
                              : 'globe') as never
                    }
                    size={15}
                  />
                  <div>
                    <strong>{t(`landing.arch.${layer}.title`)}</strong>
                    <span>{t(`landing.arch.${layer}.body`)}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="landing-section landing-shell" id="quickstart">
          <div className="section-head">
            <p className="landing-eyebrow">{t('landing.quick.eyebrow')}</p>
            <h2>{t('landing.quick.title')}</h2>
          </div>
          <ol className="quickstart">
            {STEPS.map((step, index) => (
              <li key={step}>
                <span className="step-number">{String(index + 1).padStart(2, '0')}</span>
                <div>
                  <h3>{t(`landing.quick.${step}.title`)}</h3>
                  <p>{t(`landing.quick.${step}.body`)}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="honesty-note">
            <Icon name="info" size={14} />
            <span>
              {t('landing.quick.noteLead')}{' '}
              <a href={`${BASE}app/?mode=mock`}>{t('landing.cta.demoLong')}</a>
              {t('landing.quick.noteMid')} <a href={`${BASE}qa/`}>{t('nav.qa')}</a>
              {t('landing.quick.noteTail')}
            </span>
          </p>
        </section>

        <section className="landing-section landing-shell" id="evidence">
          <div className="section-head">
            <p className="landing-eyebrow">{t('landing.evidence.eyebrow')}</p>
            <h2>{t('landing.evidence.title')}</h2>
          </div>
          <div className="evidence-grid">
            <a className="evidence-card" href={`${BASE}report/`}>
              <Icon name="chart" size={18} />
              <h3>{t('landing.evidence.report.title')}</h3>
              <p>{t('landing.evidence.report.body')}</p>
            </a>
            <a className="evidence-card" href={`${BASE}qa/`}>
              <Icon name="shield" size={18} />
              <h3>{t('landing.evidence.qa.title')}</h3>
              <p>{t('landing.evidence.qa.body')}</p>
            </a>
            <a className="evidence-card" href={`${BASE}benchmark/`}>
              <Icon name="chart" size={18} />
              <h3>{t('landing.evidence.benchmark.title')}</h3>
              <p>{t('landing.evidence.benchmark.body')}</p>
            </a>
            <a className="evidence-card" href={`${BASE}docs/`}>
              <Icon name="file" size={18} />
              <h3>{t('landing.evidence.docs.title')}</h3>
              <p>{t('landing.evidence.docs.body')}</p>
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
              <span>PKPilot0025 · HD2Lab</span>
            </div>
          </div>
          <p className="footer-note">{t('landing.footer.note')}</p>
          <div className="footer-links">
            <a href={`${BASE}docs/`}>{t('nav.docs')}</a>
            <a href={`${BASE}report/`}>{t('nav.report')}</a>
            <a href={`${BASE}qa/`}>{t('nav.qa')}</a>
            <a href="https://github.com/HyangDan2/PKPilot0025" target="_blank" rel="noreferrer noopener">
              {t('nav.github')}
            </a>
            <a href="mailto:hyperdimensionaldesignlab@gmail.com">{t('nav.contact')}</a>
          </div>
          <p className="footer-legal">{t('landing.footer.legal')}</p>
        </div>
      </footer>
    </div>
  );
}
