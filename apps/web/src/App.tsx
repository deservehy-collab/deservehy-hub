import type { MetaResponse } from '@hub/shared';
import { useCallback, useEffect, useState } from 'react';
import { Layout } from './components/Layout';
import { getAdminSession, getMeta, IS_STATIC_MODE, logoutAdmin } from './lib/api';
import { useRoute } from './lib/router';
import { ThemeProvider } from './lib/theme';
import { AboutPage } from './pages/AboutPage';
import { AdminPage } from './pages/AdminPage';
import { GithubDetailPage } from './pages/GithubDetailPage';
import { GithubPage } from './pages/GithubPage';
import { HomePage } from './pages/HomePage';
import { LandingPage } from './pages/LandingPage';
import { NewsDetailPage } from './pages/NewsDetailPage';
import { NewsPage } from './pages/NewsPage';

export function App() {
  const route = useRoute();
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [adminAuthenticated, setAdminAuthenticated] = useState(false);
  const [adminConfigured, setAdminConfigured] = useState(true);
  const [sessionLoading, setSessionLoading] = useState(true);

  const refreshMeta = useCallback(async (signal?: AbortSignal) => {
    try {
      const next = await getMeta(signal);
      setMeta(next);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refreshMeta(controller.signal);

    if (IS_STATIC_MODE) {
      setAdminAuthenticated(false);
      setAdminConfigured(false);
      setSessionLoading(false);
      return () => controller.abort();
    }

    getAdminSession(controller.signal)
      .then((res) => {
        setAdminAuthenticated(res.authenticated);
        setAdminConfigured(res.configured);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setSessionLoading(false);
        }
      });

    return () => controller.abort();
  }, [refreshMeta]);

  const handleAdminLoginSuccess = useCallback(() => {
    setAdminAuthenticated(true);
    setAdminConfigured(true);
  }, []);

  const handleAdminLogout = useCallback(async () => {
    try {
      const res = await logoutAdmin();
      setAdminAuthenticated(res.authenticated);
      setAdminConfigured(res.configured);
    } catch {
      setAdminAuthenticated(false);
    }
  }, []);

  return (
    <ThemeProvider>
      {route.page === 'landing' ? (
        <LandingPage
          adminAuthenticated={adminAuthenticated}
          adminConfigured={adminConfigured}
          onAdminLoginSuccess={handleAdminLoginSuccess}
          onAdminLogout={handleAdminLogout}
        />
      ) : (
        <Layout
          route={route}
          meta={meta}
          adminAuthenticated={adminAuthenticated}
        >
          {route.page === 'home' ? (
            <HomePage />
          ) : route.page === 'news' ? (
            <NewsPage meta={meta} />
          ) : route.page === 'news-detail' ? (
            <NewsDetailPage id={route.id} />
          ) : route.page === 'github' ? (
            <GithubPage meta={meta} />
          ) : route.page === 'github-detail' ? (
            <GithubDetailPage
              id={route.id}
              adminAuthenticated={adminAuthenticated}
            />
          ) : route.page === 'about' ? (
            <AboutPage meta={meta} />
          ) : (
            <AdminPage
              meta={meta}
              authenticated={adminAuthenticated}
              configured={adminConfigured}
              sessionLoading={sessionLoading}
              onLoginSuccess={handleAdminLoginSuccess}
              onLogout={handleAdminLogout}
              onRefreshMeta={() => refreshMeta()}
            />
          )}
        </Layout>
      )}
    </ThemeProvider>
  );
}
