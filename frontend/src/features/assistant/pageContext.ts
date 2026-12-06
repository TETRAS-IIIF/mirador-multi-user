import type { AssistantPage } from './api.ts';
import { MENU_ELEMENT } from '../../utils/utils.ts';

/** The assistant's page for each section of MMU's menu. */
const PAGE_OF_MENU: Record<string, AssistantPage> = {
  [MENU_ELEMENT.PROJECTS]: 'projects',
  [MENU_ELEMENT.MANIFEST]: 'manifests',
  [MENU_ELEMENT.MEDIA]: 'media',
  [MENU_ELEMENT.GROUPS]: 'groups',
  [MENU_ELEMENT.ANNOTATION]: 'annotations',
  [MENU_ELEMENT.SETTING]: 'settings',
  [MENU_ELEMENT.ADMIN]: 'admin',
};

/** The menu section that shows a page. */
export function menuOfPage(page: AssistantPage): string {
  return (
    Object.keys(PAGE_OF_MENU).find((menu) => PAGE_OF_MENU[menu] === page) ??
    MENU_ELEMENT.PROJECTS
  );
}

/** The page outside a project the user is on, from the menu section shown. */
export function pageOfMenu(selectedContent: string): AssistantPage {
  return PAGE_OF_MENU[selectedContent] ?? 'projects';
}

/**
 * Requests suggested on each page, as translation keys under
 * `assistant.pageSuggestion`. Outside a project the assistant works with the
 * media library and manifests, and explains the rest.
 */
/** Requests suggested beside the manifest form. */
export const FORM_SUGGESTIONS: Record<
  'manifest-create' | 'manifest-edit',
  string[]
> = {
  'manifest-create': ['manifestFromMedia', 'uploadOrLink'],
  'manifest-edit': ['describeThisManifest'],
};

export const PAGE_SUGGESTIONS: Record<AssistantPage, string[]> = {
  projects: ['whatCanYouDo', 'shareProject', 'newProjectFromManifest'],
  manifests: ['manifestFromMedia', 'describeManifests', 'uploadOrLink'],
  media: ['describeMedia', 'manifestFromMedia'],
  groups: ['shareProject', 'groupRights'],
  annotations: ['reviewDrafts', 'whatCanYouDo'],
  settings: ['whatCanYouDo'],
  admin: ['whatCanYouDo'],
};
