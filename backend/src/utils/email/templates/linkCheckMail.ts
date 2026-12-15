import { escapeHtml } from '../../escape-html';
import { Language } from '../utils';
import type { UserMail } from './userMails';
import type { LinkProblem } from '../../../link-check/link-check.types';

/** One item of the digest. */
export interface LinkMailItem {
  kind: 'manifest' | 'media';
  title: string;
  url: string;
  problem: LinkProblem | null;
  httpStatus: number | null;
  brokenMediaCount?: number | null;
}

const instance = () => process.env.INSTANCE_NAME ?? '';

function reason(item: LinkMailItem, fr: boolean): string {
  const code = item.httpStatus ? ` (HTTP ${item.httpStatus})` : '';
  switch (item.problem) {
    case 'unreachable':
      return fr ? 'le serveur ne répond pas' : 'the server does not answer';
    case 'http_error':
      if (item.httpStatus === 404 || item.httpStatus === 410) {
        return fr
          ? `le serveur ne sert plus cette ressource${code}`
          : `the server no longer serves it${code}`;
      }
      if (item.httpStatus === 401 || item.httpStatus === 403) {
        return fr ? `accès refusé${code}` : `access refused${code}`;
      }
      return fr ? `erreur du serveur${code}` : `server error${code}`;
    case 'invalid':
      return fr
        ? "le contenu n'est plus celui attendu"
        : 'the content is not what was expected';
    case 'cors_blocked':
      return fr
        ? "le serveur répond mais n'autorise pas MMU à charger la ressource (CORS)"
        : 'the server answers but does not allow MMU to load it (CORS)';
    case 'mixed_content':
      return fr
        ? 'adresse en http:// bloquée par le navigateur sur une page https://'
        : 'http:// address blocked by the browser on an https:// page';
    case 'media_unavailable':
      return fr
        ? `${item.brokenMediaCount ?? 1} média(s) utilisé(s) ne sont plus disponibles`
        : `${item.brokenMediaCount ?? 1} media it uses are no longer available`;
    default:
      return '';
  }
}

function kindLabel(kind: LinkMailItem['kind'], fr: boolean): string {
  if (kind === 'manifest') return 'Manifest';
  return fr ? 'Média' : 'Media';
}

/**
 * Daily digest of the links of one user that broke, or work again, since
 * the previous run.
 */
export function linkCheckMail(data: {
  name: string;
  language: string;
  broken: LinkMailItem[];
  recovered: LinkMailItem[];
  appUrl: string;
}): UserMail {
  const fr = data.language === Language.FRENCH;
  const site = instance();
  const t = fr
    ? {
        subject: data.broken.length
          ? 'Liens cassés dans vos manifests ou médias'
          : 'Vos liens fonctionnent à nouveau',
        greeting: `Bonjour ${data.name},`,
        brokenIntro:
          'Les liens suivants ne fonctionnent plus. Les projets qui les utilisent risquent de ne plus les afficher :',
        recoveredIntro: 'Ces liens fonctionnent à nouveau :',
        cors: "Pour un problème CORS, demandez au propriétaire du serveur d'autoriser l'origine de MMU, ou importez une copie de la ressource.",
        open: `Ouvrir ${site}`,
        optOut:
          'Vous pouvez désactiver ces e-mails dans vos paramètres (onglet Notifications).',
        team: `L'équipe ${site}`,
      }
    : {
        subject: data.broken.length
          ? 'Broken links in your manifests or media'
          : 'Your links work again',
        greeting: `Hello ${data.name},`,
        brokenIntro:
          'The following links no longer work. Projects that use them may no longer show them:',
        recoveredIntro: 'These links work again:',
        cors: "For a CORS problem, ask the server's owner to allow MMU's origin, or import a copy of the resource.",
        open: `Open ${site}`,
        optOut:
          'You can turn these emails off in your settings (Notifications tab).',
        team: `The ${site} team`,
      };
  const hasCors = data.broken.some(
    (i) => i.problem === 'cors_blocked' || i.problem === 'mixed_content',
  );

  const htmlList = (items: LinkMailItem[]) =>
    `<ul>${items
      .map(
        (i) =>
          `<li><strong>${escapeHtml(kindLabel(i.kind, fr))} « ${escapeHtml(i.title)} »</strong>${
            i.url
              ? `<br/><span style="color:#555;word-break:break-all;">${escapeHtml(i.url)}</span>`
              : ''
          }${reason(i, fr) ? `<br/>${escapeHtml(reason(i, fr))}` : ''}</li>`,
      )
      .join('')}</ul>`;
  const textList = (items: LinkMailItem[]) =>
    items
      .map((i) =>
        [
          `- ${kindLabel(i.kind, fr)} "${i.title}"`,
          i.url ? `  ${i.url}` : '',
          reason(i, fr) ? `  ${reason(i, fr)}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      )
      .join('\n');

  const appUrl = escapeHtml(data.appUrl);
  const html = `<!DOCTYPE html>
<html lang="${fr ? 'fr' : 'en'}">
  <head>
    <meta charset="UTF-8" />
    <title>${escapeHtml(t.subject)}</title>
  </head>
  <body style="font-family: Arial, sans-serif; line-height: 1.6;">
    <div style="max-width: 600px; margin: auto;">
      <p>${escapeHtml(t.greeting)}</p>
      ${data.broken.length ? `<p>${escapeHtml(t.brokenIntro)}</p>${htmlList(data.broken)}` : ''}
      ${hasCors ? `<p>${escapeHtml(t.cors)}</p>` : ''}
      ${data.recovered.length ? `<p>${escapeHtml(t.recoveredIntro)}</p>${htmlList(data.recovered)}` : ''}
      ${data.appUrl ? `<p><a href="${appUrl}" style="color: #1a73e8;">${escapeHtml(t.open)}</a></p>` : ''}
      <p style="font-size: 12px; color: gray;">${escapeHtml(t.optOut)}</p>
      <p>${escapeHtml(t.team)}</p>
    </div>
  </body>
</html>
`;
  const text = [
    t.greeting,
    '',
    ...(data.broken.length ? [t.brokenIntro, textList(data.broken), ''] : []),
    ...(hasCors ? [t.cors, ''] : []),
    ...(data.recovered.length
      ? [t.recoveredIntro, textList(data.recovered), '']
      : []),
    ...(data.appUrl ? [data.appUrl, ''] : []),
    t.optOut,
    '',
    t.team,
    '',
  ].join('\n');
  return { subject: t.subject, html, text };
}
