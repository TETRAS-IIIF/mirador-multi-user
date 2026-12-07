import ManifestListTools from 'mirador-mltools-plugin-mmu';
import editorPlugins from 'mirador-annotation-editor';
import MMUAdapter from './adapter/MMUAdapter';
import { Project } from 'features/projects/types/types';
import { User } from 'features/auth/export';
import Mirador from 'mirador';
import { draftsPlugins } from './plugins/draftsPlugins.tsx';
import { liveRefreshPlugin } from './plugins/liveRefreshPlugin.tsx';
import { DRAFT_MARKER, getShowDrafts } from '../assistant/draftsState.ts';

/**
 * This file gather all stuff related to Mirador configuration and plugins management, to avoid having this logic spread in the codebase and make it easier to maintain and update Mirador and its plugins versions in the future
 */

function getViewPlugins() {
  return [];
}

function getEditionPlugins() {
  return [
    ...editorPlugins,
    ManifestListTools,
    ...draftsPlugins,
    liveRefreshPlugin,
  ];
}

export enum MiradorMode {
  MANIFEST = 'manifest',
  SNAPSHOT = 'snapshot',
  WORKSPACE_EDITOR = 'workspace_editor',
  WORKSPACE_READER = 'workspace_reader',
  PREVIEW = 'preview',
}

/**
 * Get the default Mirador config to show a manifest from a project snapshot
 * @param refId the id of the div hosting the Mirador viewer
 * @param language
 */
export function getDefaultMiradorSnapshotConfig(
  refId: string,
  language: string = 'en',
) {
  return {
    id: refId,
    annotation: {
      exportLocalStorageAnnotations: false, // display annotation JSON export button
    },
    annotations: {
      htmlSanitizationRuleSet: 'liberal',
    },
    language: language,
  };
}

/**
 * Get the default Mirador config to show a manifest from a project snapshot
 * Design to be used with READER mode plugins
 * @param refId the id of the div hosting the Mirador viewer
 * @param manifestURL url of the manifest to display in the viewer
 * @param language
 */
export function getDefaultMiradorManifestConfig(
  refId: string,
  manifestURL: string,
  language: string = 'en',
) {
  return {
    id: refId,
    catalog: [
      {
        manifestId: manifestURL,
      },
    ],
    windows: [
      {
        imageToolsEnabled: true,
        imageToolsOpen: true,
        manifestId: manifestURL,
      },
    ],
    annotations: {
      htmlSanitizationRuleSet: 'liberal',
    },
    language: language,
  };
}

/**
 * Config of a read-only preview of a manifest not saved yet: its JSON is
 * given to Mirador (never fetched), one window that cannot be closed, no
 * workspace controls and no plugin, so nothing can be edited or saved.
 * @param refId the id of the div hosting the Mirador viewer
 * @param manifestId id under which Mirador keeps the manifest
 * @param manifest the IIIF JSON to show
 * @param language
 */
export function getMiradorPreviewConfig(
  refId: string,
  manifestId: string,
  manifest: object,
  language: string = 'en',
) {
  return {
    id: refId,
    windows: [{ manifestId, manifest }],
    window: {
      allowClose: false,
      allowMaximize: false,
    },
    workspace: { type: 'mosaic', allowNewWindows: false },
    workspaceControlPanel: { enabled: false },
    annotations: {
      htmlSanitizationRuleSet: 'liberal',
    },
    language,
  };
}

// TODO not perfect to use username and not userid
export function getDefaultMiradorWorkspaceConfig(
  refId: string,
  language: string,
  project: Project,
  userName: string,
) {
  return {
    id: refId,
    tags: project.tags,
    annotation: {
      adapter: (canvasId: string) =>
        new MMUAdapter(project.id, `${canvasId}/annotationPage`, userName, {
          showDrafts: () => getShowDrafts(project.id),
        }),
      exportLocalStorageAnnotations: false,
      commentTemplates: project.noteTemplate ?? [],
      tagsSuggestions: project.tags ?? [],
      allowTargetShapesStyling: true,
    },
    // Drafts (suggestions waiting for review) are drawn and listed apart.
    annotations: {
      htmlSanitizationRuleSet: 'liberal',
      draftMarker: DRAFT_MARKER,
    },
    workspace: { isWorkspaceAddVisible: true, removeResourceButton: true },
    language,
    projectId: project.id,
  };
}

export type MiradorViewerAdditionalProps = {
  project?: Project;
  user?: User;
  manifestURL?: string;
  /** PREVIEW: the manifest JSON to show. */
  manifest?: object;
};

/**
 * Get a Mirador viewer instance with the right config and plugins according to the mode
 * @param mode
 * @param containerId
 * @param language
 * @param params
 */
export function getMiradorViewer(
  mode: MiradorMode,
  containerId: string,
  language: string,
  params: MiradorViewerAdditionalProps | undefined,
): any {
  switch (mode) {
    case MiradorMode.MANIFEST:
      return Mirador.viewer(
        getDefaultMiradorManifestConfig(
          containerId,
          params!.manifestURL!,
          language,
        ),
        [...getViewPlugins()],
      );
    case MiradorMode.PREVIEW: {
      const manifest = params!.manifest!;
      const id =
        (manifest as { id?: unknown; '@id'?: unknown }).id ??
        (manifest as { '@id'?: unknown })['@id'];
      return Mirador.viewer(
        getMiradorPreviewConfig(
          containerId,
          typeof id === 'string' && id ? id : 'mmu-manifest-preview',
          manifest,
          language,
        ),
        [],
      );
    }
    case MiradorMode.SNAPSHOT:
      return Mirador.viewer(
        getDefaultMiradorSnapshotConfig(containerId, language),
        [...getViewPlugins()],
      );
    case MiradorMode.WORKSPACE_EDITOR:
      return Mirador.viewer(
        getDefaultMiradorWorkspaceConfig(
          containerId,
          language,
          params!.project!,
          params!.user!.name,
        ),
        getEditionPlugins(),
      );
    case MiradorMode.WORKSPACE_READER:
      return Mirador.viewer(
        getDefaultMiradorWorkspaceConfig(
          containerId,
          language,
          params!.project!,
          params!.user!.name,
        ),
        getViewPlugins(),
      );
    default:
      throw new Error(`Unknown Mirador mode: ${mode}`);
  }
}
