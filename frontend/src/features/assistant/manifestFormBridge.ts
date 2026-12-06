import { useSyncExternalStore } from 'react';
import type { ManifestDiff } from './manifestProposal.ts';

/**
 * The Manifests page and the assistant dock (root_repo_claude#30, step 6).
 * The page says which manifest form is open with the assistant (creating,
 * or editing one manifest) and how to put a proposal in it; the dock's
 * conversation reads it, sends it as context and fills the form.
 */
export interface ManifestForm {
  page: 'manifest-create' | 'manifest-edit';
  /** The manifest being edited. */
  mmuManifestId?: number;
  /** Its title, for the context bar. */
  title?: string;
  /** Puts a proposal in the form; the user reviews and saves it. */
  onProposal: (diff: ManifestDiff) => void;
  /** The assistant saved a manifest (after the user approved). */
  onSaved?: (mmuManifestId: number) => void;
  /** A proposal already in the form (handed over by a project's assistant). */
  initialProposal?: ManifestDiff | null;
}

/** The Manifests page, while it is shown. */
export interface ManifestPage {
  /** Opens the creation form with a proposal in it. */
  openCreation: (diff: ManifestDiff) => void;
}

let form: ManifestForm | null = null;
let page: ManifestPage | null = null;
let openDock: (() => void) | null = null;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

/** The open form, or null when none is open with the assistant. */
export function setManifestForm(value: ManifestForm | null) {
  form = value;
  notify();
}

export const getManifestForm = () => form;

/** Called by the Manifests page while it is shown. */
export function registerManifestPage(value: ManifestPage) {
  page = value;
  notify();
  return () => {
    if (page === value) {
      page = null;
      notify();
    }
  };
}

export const getManifestPage = () => page;

/** Called by the dock: how to open it. */
export function registerDockOpener(open: () => void) {
  openDock = open;
  return () => {
    if (openDock === open) openDock = null;
  };
}

/** Opens the assistant dock (e.g. "Edit with the assistant"). */
export function openAssistantDock() {
  openDock?.();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The open manifest form, re-rendering when it changes. */
export function useManifestForm() {
  return useSyncExternalStore(subscribe, getManifestForm);
}

/** The Manifests page, while it is shown. */
export function useManifestPage() {
  return useSyncExternalStore(subscribe, getManifestPage);
}
