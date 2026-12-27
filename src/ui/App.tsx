import { Component, lazy, type ReactNode, Suspense, useEffect, useRef, useState } from 'react';
import { Loading } from './components/bits';
import { StudyLock } from './components/StudyLock';
import { Gear, Mark } from './components/icons';
import { onAnnounce } from './lib/announce';
import { parseRoute, type Route, to, useHash } from './lib/router';
import { CoursePage } from './screens/Course';
import { HomePage } from './screens/Home';
import { Missing } from './screens/Missing';
import { SettingsPage } from './screens/Settings';
import { DrillPage, LearnPage } from './screens/Train';

// Training is the daily path, so it ships up front; these load when they're opened.
const ChoicesPage = lazy(() => import('./screens/Choices').then((m) => ({ default: m.ChoicesPage })));
const EditorPage = lazy(() => import('./screens/Editor').then((m) => ({ default: m.EditorPage })));
const ImportPage = lazy(() => import('./screens/Import').then((m) => ({ default: m.ImportPage })));
const MapPage = lazy(() => import('./screens/Map').then((m) => ({ default: m.MapPage })));
const RepertoirePage = lazy(() => import('./screens/Repertoire').then((m) => ({ default: m.RepertoirePage })));
const ReviewPage = lazy(() => import('./screens/Import').then((m) => ({ default: m.ReviewPage })));

export function App() {
  const hash = useHash();
  const route = parseRoute(hash);
  const main = useRef<HTMLElement>(null);
  // Stepping through the editor changes the address but isn't a new page.
  const page = route.name === 'edit' ? `edit/${route.id}/${route.chapterId}` : hash;
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
    // Tell screen readers and keyboards where they are. Screens that load first are caught by the observer.
    const focusTitle = () => {
      const active = document.activeElement;
      if (active && active !== main.current && main.current?.contains(active)) return true;
      const title = main.current?.querySelector('h1');
      title?.focus({ preventScroll: true });
      return Boolean(title);
    };
    if (focusTitle() || !main.current) return;
    const observer = new MutationObserver(() => focusTitle() && observer.disconnect());
    observer.observe(main.current, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [page]);

  const training = route.name === 'learn' || route.name === 'drill';
  return (
    <StudyLock>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); main.current?.focus(); }}>Skip to content</a>
      {!training && (
        <nav className="top" aria-label="Main">
          <a className="brand" href={to.home()}><Mark />Opening Trainer</a>
          <a className="top-text" href={to.repertoire()}>Repertoire</a>
          <a className="top-link" href={to.settings()} aria-label="Settings"><Gear /></a>
        </nav>
      )}
      <main id="main" ref={main} tabIndex={-1} className={`page page-${route.name}`}>
        <Boundary key={page}>
          <Suspense fallback={<Loading what="this screen" />}><Screen route={route} /></Suspense>
        </Boundary>
      </main>
      <Announcer />
    </StudyLock>
  );
}

function Screen({ route }: { route: Route }) {
  switch (route.name) {
    case 'home': return <HomePage />;
    case 'import': return <ImportPage />;
    case 'review': return <ReviewPage />;
    case 'repertoire': return <RepertoirePage />;
    case 'settings': return <SettingsPage />;
    case 'course': return <CoursePage key={route.id} id={route.id} />;
    case 'choices': return <ChoicesPage key={route.id} id={route.id} />;
    // Keyed by line and step so each run starts from freshly loaded progress.
    case 'learn': return <LearnPage key={`${route.lineId}/${route.mode}`} id={route.id} lineId={route.lineId} mode={route.mode} />;
    case 'drill': return <DrillPage key={`${route.id}/${route.kind}`} id={route.id} kind={route.kind} />;
    case 'map': return <MapPage key={route.id} id={route.id} />;
    case 'edit': return <EditorPage key={`${route.id}/${route.chapterId}`} id={route.id} chapterId={route.chapterId} nodeId={route.nodeId} />;
    case 'missing': return <Missing />;
  }
}

function Announcer() {
  const [message, setMessage] = useState({ text: '', n: 0 });
  useEffect(() => {
    onAnnounce((text) => setMessage((m) => ({ text, n: m.n + 1 })));
    return () => onAnnounce(null);
  }, []);
  // The alternating trailing space makes a repeated message count as new.
  return <div className="sr" aria-live="polite">{message.text}{message.n % 2 ? '\u00a0' : ''}</div>;
}

class Boundary extends Component<{ children: ReactNode }, { error?: Error }> {
  override state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <section className="empty">
        <h1>Something broke on this screen</h1>
        <p>Your saved progress is still in this browser. {this.state.error.message}</p>
        <button type="button" className="btn btn-main" onClick={() => window.location.reload()}>Reload</button>
      </section>
    );
  }
}
