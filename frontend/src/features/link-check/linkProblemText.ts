import type { TFunction } from 'i18next';
import type { LinkCheckSummary, LinkProblem } from './api.ts';

/** Problems the browser causes, though the server answers. */
export const isBrowserBlocked = (problem: LinkProblem | null) =>
  problem === 'cors_blocked' || problem === 'mixed_content';

/** One sentence saying why a link fails, for users. */
export const linkProblemText = (
  t: TFunction,
  summary: Pick<
    LinkCheckSummary,
    'problem' | 'httpStatus' | 'brokenMediaCount'
  >,
): string => {
  const status = summary.httpStatus ?? 0;
  switch (summary.problem) {
    case 'unreachable':
      return t('linkCheck.problem.unreachable');
    case 'http_error':
      if (status === 404 || status === 410) {
        return t('linkCheck.problem.gone', { status });
      }
      if (status === 401 || status === 403) {
        return t('linkCheck.problem.forbidden', { status });
      }
      return t('linkCheck.problem.httpError', { status });
    case 'invalid':
      return t('linkCheck.problem.invalid');
    case 'cors_blocked':
      return t('linkCheck.problem.cors', { origin: window.location.origin });
    case 'mixed_content':
      return t('linkCheck.problem.mixedContent');
    case 'media_unavailable':
      return t('linkCheck.problem.mediaUnavailable', {
        count: summary.brokenMediaCount ?? 1,
      });
    default:
      return t('linkCheck.problem.none');
  }
};
