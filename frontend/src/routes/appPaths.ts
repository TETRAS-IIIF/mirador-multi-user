import { MENU_ELEMENT } from '../utils/utils.ts';

/** Where the app lands: the projects list. */
export const HOME_PATH = '/app/projects';

/** The URL segment under `/app/` of each section of the menu. */
const SEGMENT_OF_MENU: Record<string, string> = {
  [MENU_ELEMENT.PROJECTS]: 'projects',
  [MENU_ELEMENT.MANIFEST]: 'manifests',
  [MENU_ELEMENT.MEDIA]: 'media',
  [MENU_ELEMENT.ANNOTATION]: 'annotations',
  [MENU_ELEMENT.GROUPS]: 'groups',
  [MENU_ELEMENT.SETTING]: 'settings',
  [MENU_ELEMENT.ADMIN]: 'admin',
};

export interface AppRoute {
  /** The menu section shown (`MENU_ELEMENT`). */
  content: string;
  /** The project whose workspace is open: `/app/projects/:projectId`. */
  projectId?: number;
  /** The manifest whose edit window is open: `/app/manifests/:manifestId`. */
  manifestId?: number;
}

/** The URL of a menu section. */
export const pathOfMenu = (content: string): string =>
  `/app/${SEGMENT_OF_MENU[content] ?? SEGMENT_OF_MENU[MENU_ELEMENT.PROJECTS]}`;

export const projectPath = (projectId: number): string =>
  `${pathOfMenu(MENU_ELEMENT.PROJECTS)}/${projectId}`;

export const manifestPath = (manifestId: number): string =>
  `${pathOfMenu(MENU_ELEMENT.MANIFEST)}/${manifestId}`;

const parseId = (value: string): number | undefined =>
  /^[1-9]\d*$/.test(value) ? Number(value) : undefined;

/**
 * The view a URL under `/app/` shows, or `null` when it shows none (unknown
 * section, malformed id, extra segments).
 */
export const parseAppPath = (pathname: string): AppRoute | null => {
  const segments = pathname.split('/').filter(Boolean);
  if (segments[0] !== 'app' || segments.length < 2 || segments.length > 3) {
    return null;
  }
  const content = Object.keys(SEGMENT_OF_MENU).find(
    (menu) => SEGMENT_OF_MENU[menu] === segments[1],
  );
  if (!content) return null;
  if (segments.length === 2) return { content };

  const id = parseId(segments[2]);
  if (id === undefined) return null;
  if (content === MENU_ELEMENT.PROJECTS) return { content, projectId: id };
  if (content === MENU_ELEMENT.MANIFEST) return { content, manifestId: id };
  return null;
};

/** The view the current URL shows. */
export const currentAppRoute = (pathname: string): AppRoute =>
  parseAppPath(pathname) ?? { content: MENU_ELEMENT.PROJECTS };
