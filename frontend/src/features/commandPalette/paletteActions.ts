import { MENU_ELEMENT } from '../../utils/utils.ts';
import { pathOfMenu } from '../../routes/appPaths.ts';
import { requestProjectCreation } from '../projects/projectCreationBridge.ts';
import { requestManifestCreation } from '../library/libraryBridge.ts';
import { annotationsUrl } from '../annotations/annotationSearchUrl.ts';
import { projectReviewUrl } from '../assistant/reviewRoute.ts';
import { requestAssistantJob } from '../assistant/jobDialogBridge.ts';
import { openAssistantDock } from '../assistant/manifestFormBridge.ts';
import { openShortcutHelp } from './helpBridge.ts';
import { SHORTCUTS } from './shortcuts.ts';

/** What decides which actions the user is offered. */
export interface PaletteContext {
  isAdmin: boolean;
  assistantEnabled: boolean;
  /** A project's workspace is open. */
  projectOpen: boolean;
  /** Its id. */
  projectId?: number;
  /** The shortcut help is there to open (item 2.3). */
  helpAvailable: boolean;
  /** Shows an app URL. */
  goTo: (path: string) => void;
}

export interface PaletteAction {
  id: string;
  /** i18n key of its label. */
  labelKey: string;
  /** Its keyboard shortcut, if it has one (see `shortcuts.ts`). */
  shortcut?: string[];
  /** Other words it is found by (i18n key). */
  keywordsKey?: string;
  run: () => void;
}

/** The actions of the search box, for this user and this page. */
export const paletteActions = (context: PaletteContext): PaletteAction[] => {
  const actions: (PaletteAction | false)[] = [
    {
      id: 'new-project',
      labelKey: 'commandPalette.actions.newProject',
      run: requestProjectCreation,
    },
    {
      id: 'new-manifest',
      labelKey: 'commandPalette.actions.newManifest',
      run: requestManifestCreation,
    },
    {
      id: 'review-queue',
      labelKey: 'commandPalette.actions.reviewQueue',
      keywordsKey: 'commandPalette.actions.reviewQueueKeywords',
      // In a project, its docked queue (with the assistant); elsewhere, the
      // Annotations page's "To review" list.
      run: () =>
        context.goTo(
          context.assistantEnabled &&
            context.projectOpen &&
            context.projectId !== undefined
            ? projectReviewUrl(context.projectId, {})
            : annotationsUrl({ tab: 'review' }),
        ),
    },
    context.assistantEnabled &&
      context.projectOpen && {
        id: 'assistant-job',
        labelKey: 'commandPalette.actions.assistantJob',
        run: requestAssistantJob,
      },
    context.assistantEnabled && {
      id: 'open-assistant',
      labelKey: SHORTCUTS.assistant.labelKey,
      shortcut: SHORTCUTS.assistant.keys,
      run: openAssistantDock,
    },
    context.helpAvailable && {
      id: 'shortcut-help',
      labelKey: 'commandPalette.actions.shortcutHelp',
      keywordsKey: 'commandPalette.actions.shortcutHelpKeywords',
      run: openShortcutHelp,
    },
    {
      id: 'settings',
      labelKey: 'commandPalette.actions.settings',
      run: () => context.goTo(pathOfMenu(MENU_ELEMENT.SETTING)),
    },
    context.isAdmin && {
      id: 'admin',
      labelKey: 'commandPalette.actions.admin',
      run: () => context.goTo(pathOfMenu(MENU_ELEMENT.ADMIN)),
    },
  ];
  return actions.filter((action): action is PaletteAction => Boolean(action));
};
