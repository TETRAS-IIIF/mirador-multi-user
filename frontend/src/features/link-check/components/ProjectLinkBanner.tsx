import { useEffect, useRef, useState } from 'react';
import { Alert, AlertTitle, Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { checkManifestUrl, LinkCheckSummary } from '../api.ts';
import { isBrowserBlocked, linkProblemText } from '../linkProblemText.ts';
import { failedManifestUrls, MiradorStore } from '../failedManifests.ts';

/** A manifest Mirador could not load, and what the backend found. */
export interface FailedManifest {
  url: string;
  title: string | null;
  summary: LinkCheckSummary | null;
}

interface ProjectLinkBannerProps {
  /** The Mirador instance of the open project (null until it starts). */
  viewer: { store?: MiradorStore } | null | undefined;
}

/**
 * Above the workspace: the manifests Mirador could not load, and why (the
 * server is down, or it refuses MMU: CORS). Each URL is checked once.
 */
export const ProjectLinkBanner = ({ viewer }: ProjectLinkBannerProps) => {
  const { t } = useTranslation();
  const [failed, setFailed] = useState<FailedManifest[]>([]);
  const [dismissed, setDismissed] = useState(false);
  const asked = useRef(new Set<string>());

  useEffect(() => {
    const store = viewer?.store;
    if (!store?.subscribe) return;
    let active = true;
    const look = () => {
      for (const url of failedManifestUrls(store.getState())) {
        if (asked.current.has(url)) continue;
        asked.current.add(url);
        checkManifestUrl(url)
          .then((result) => ({
            url,
            title: result?.title ?? null,
            summary: result,
          }))
          .catch(() => ({ url, title: null, summary: null }))
          .then((entry) => {
            if (active) setFailed((list) => [...list, entry]);
          });
      }
    };
    look();
    const unsubscribe = store.subscribe(look);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [viewer]);

  if (dismissed || failed.length === 0) return null;

  const reason = (entry: FailedManifest) => {
    if (!entry.summary) return t('linkCheck.banner.unknown');
    if (!entry.summary.problem) return t('linkCheck.banner.serverOk');
    return linkProblemText(t, entry.summary);
  };
  const blocked = failed.some((f) =>
    isBrowserBlocked(f.summary?.problem ?? null),
  );

  return (
    <Alert
      severity="warning"
      onClose={() => setDismissed(true)}
      sx={{ mb: 1 }}
      data-testid="project-link-banner"
    >
      <AlertTitle>
        {t('linkCheck.banner.title', { count: failed.length })}
      </AlertTitle>
      <Box component="ul" sx={{ m: 0, pl: 2 }}>
        {failed.map((entry) => (
          <li key={entry.url}>
            <strong>{entry.title ?? entry.url}</strong>: {reason(entry)}
          </li>
        ))}
      </Box>
      {blocked && <Box sx={{ mt: 1 }}>{t('linkCheck.corsAdvice')}</Box>}
    </Alert>
  );
};
