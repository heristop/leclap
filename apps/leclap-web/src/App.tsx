import type { ComponentType } from 'react';
import {
  createBrowserRouter,
  createRoutesFromElements,
  RouterProvider,
  Route,
  Navigate,
  useLocation,
} from 'react-router-dom';
import { RootLayout } from '@/presentation/components/RootLayout';
import { RouteError } from '@/presentation/components/RouteError';
import { LOCALE_PREFIXES } from '@/lib/language';
import { NOT_FOUND_HANDLE } from '@/hooks/use-not-found';

// Every page, the landing included, is its own chunk, loaded through the route's `lazy`: the router fetches it
// before it renders the route, so the first render is the page itself (main.tsx waits for it) and a navigation
// keeps the current page on screen until the next one is in, instead of a blank main while a chunk loads. The
// prerendered HTML names each marketing page's chunk and styles in its <head> (scripts/seo-prerender.ts), so the
// fetch starts with the entry's. `page` adapts our named page exports to the route's `Component`.
const page = (factory: () => Promise<Record<string, unknown>>, name: string) => async () => ({
  Component: (await factory())[name] as ComponentType,
});

const home = () => import('@/presentation/pages/Home');
const staticPages = () => import('@/presentation/pages/static-pages');
const doc = () => import('@/presentation/pages/doc');
const references = () => import('@/presentation/pages/doc/References');

const showcaseSample = (sampleId: string) => async () => {
  const { ShowcaseSample } = await import('@/presentation/pages/ShowcaseSample');

  return { element: <ShowcaseSample sampleId={sampleId} /> };
};

const DocsAlias = () => {
  const location = useLocation();

  return (
    <Navigate to={location.pathname.replace(/^\/docs(?=\/|$)/, '/doc') + location.search + location.hash} replace />
  );
};

// Non-English languages are served under a path prefix (/fr, /de, …). Mounting the router under a
// matching basename lets every existing route work unchanged within the active locale — `/fr/studio`
// resolves to the Studio route. English has no prefix (basename undefined). The locale is read from
// the URL once at load; switching language is a full navigation to the new prefix (see LanguagePicker).
function detectBasename(): string | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }

  const segment = window.location.pathname.split('/')[1];

  return LOCALE_PREFIXES.includes(segment as never) ? `/${segment}` : undefined;
}

const router = createBrowserRouter(
  createRoutesFromElements(
    <Route element={<RootLayout />} errorElement={<RouteError />}>
      <Route path="/" lazy={page(home, 'Home')} />
      <Route path="/showcase" lazy={page(() => import('@/presentation/pages/Showcase'), 'Showcase')} />
      <Route path="/showcase/type-impact" lazy={showcaseSample('type-impact')} />
      <Route path="/showcase/html-motion" lazy={showcaseSample('html-motion')} />
      <Route path="/showcase/pr-evidence" lazy={showcaseSample('pr-evidence')} />
      <Route path="/studio" lazy={page(() => import('@/presentation/pages/StudioHome'), 'StudioHome')} />
      <Route path="/studio/new" lazy={page(() => import('@/presentation/pages/Builder'), 'Builder')} />
      <Route
        path="/studio/builder"
        lazy={page(() => import('@/presentation/pages/StudioTemplateBuilderPage'), 'StudioTemplateBuilderPage')}
      />
      {/* Legacy path kept so existing bookmarks/links keep working. */}
      <Route path="/builder" element={<Navigate to="/studio/new" replace />} />
      {/* Retired page: the saved projects live on the studio home now; old links land on them. */}
      <Route path="/projects" element={<Navigate to="/studio#projects" replace />} />
      <Route path="/templates" lazy={page(() => import('@/presentation/pages/Admin'), 'Admin')} />
      <Route
        path="/templates/new"
        lazy={page(() => import('@/presentation/pages/TemplateEditorPage'), 'TemplateEditorPage')}
      />
      <Route
        path="/templates/:id/edit"
        lazy={page(() => import('@/presentation/pages/TemplateEditorPage'), 'TemplateEditorPage')}
      />
      <Route path="/partials" lazy={page(() => import('@/presentation/pages/PartialsPage'), 'PartialsPage')} />
      {/* Legacy path kept so existing bookmarks/links keep working. */}
      <Route path="/admin" element={<Navigate to="/templates" replace />} />
      <Route path="/design" lazy={page(() => import('@/presentation/pages/Design'), 'Design')} />
      <Route path="/docs/*" element={<DocsAlias />} />
      <Route path="/doc" lazy={page(doc, 'DocLayout')}>
        <Route index lazy={page(doc, 'DocOverview')} />
        <Route path="sections" lazy={page(doc, 'DocSections')} />
        <Route path="transitions" lazy={page(doc, 'DocTransitions')} />
        <Route path="looks" lazy={page(doc, 'DocLooks')} />
        <Route path="grade" lazy={page(doc, 'DocGrade')} />
        <Route path="motion" lazy={page(doc, 'DocMotion')} />
        <Route path="audio" lazy={page(doc, 'DocAudio')} />
        <Route path="captions" lazy={page(doc, 'DocCaptions')} />
        <Route path="animations" lazy={page(doc, 'DocAnimations')} />
        <Route path="filters" lazy={page(doc, 'DocFilters')} />
        <Route path="examples" lazy={page(doc, 'DocExamples')} />
        <Route path="schema" lazy={page(doc, 'DocSchema')} />
        <Route path="cli" lazy={page(doc, 'DocCli')} />
        <Route path="mcp" lazy={page(doc, 'DocMcp')} />
        <Route path="webmcp" lazy={page(doc, 'DocWebMcp')} />
        <Route path="reference" lazy={page(references, 'DocReference')} />
        <Route path="effects" lazy={page(references, 'DocEffects')} />
        <Route path="engine" lazy={page(references, 'DocEngine')} />
        <Route path="agents" lazy={page(references, 'DocAgents')} />
        <Route path="creative-direction" lazy={page(references, 'DocCreativeDirection')} />
      </Route>
      <Route path="/about" lazy={page(staticPages, 'About')} />
      <Route
        path="/compare/remotion"
        lazy={page(() => import('@/presentation/pages/compare-remotion'), 'CompareRemotion')}
      />
      <Route path="/evidence" lazy={page(() => import('@/presentation/pages/evidence'), 'Evidence')} />
      <Route path="/autotrim" lazy={page(() => import('@/presentation/pages/autotrim'), 'Autotrim')} />
      {/* Retired page: its story is the home page's agentic section now; old links land there. */}
      <Route path="/use-cases/agentic-development" element={<Navigate to="/#agentic" replace />} />
      <Route path="/legal" lazy={page(staticPages, 'Legal')} />
      <Route path="/privacy" lazy={page(staticPages, 'Privacy')} />
      <Route
        path="*"
        lazy={page(() => import('@/presentation/pages/NotFound'), 'NotFound')}
        handle={NOT_FOUND_HANDLE}
      />
    </Route>
  ),
  { basename: detectBasename() }
);

// The first location's page module, in before the first render: main.tsx mounts once this settles, so the client
// takes the prerendered page over with the page itself rather than with an empty <main> that fills in a moment later
// (the footer jumping up, then down). A chunk that fails to load settles it too, on the route's error element.
export const routerReady = new Promise<void>((resolve) => {
  if (router.state.initialized) {
    resolve();

    return;
  }

  const unsubscribe = router.subscribe((state) => {
    if (!state.initialized) return;

    unsubscribe();
    resolve();
  });
});

function App() {
  return <RouterProvider router={router} />;
}

export default App;
