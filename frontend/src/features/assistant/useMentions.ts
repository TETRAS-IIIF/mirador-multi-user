import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getUserAllProjects } from '../projects/api/Project/getUserAllProjects.ts';
import { getMetadataFormat } from '../metadata/api/getMetadataFormat.ts';
import {
  encodeMessage,
  filterCandidates,
  insertMention,
  MAX_MENTIONS,
  type Mention,
  type MentionCandidate,
  mentionQuery,
  removeMentionText,
  uniqueLabel,
} from './mentions.ts';
import {
  type GroupLike,
  libraryCandidates,
  type MediaLike,
  type PersonLike,
  viewerCandidates,
} from './mentionCandidates.ts';
import { loadVisiblePeople } from './mentionPeople.ts';

interface UseMentionsOptions {
  /** The Mirador viewer, when one is open (project page). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mirador viewer instance
  viewer?: any;
  /** The signed-in user, for their projects, metadata formats and groups. */
  userId?: number;
  /** The user's media, already loaded by the page. */
  medias?: MediaLike[];
  /** The user's MMU manifests (Manifests page, where no viewer lists them). */
  manifests?: { id: number; title: string; thumbnailUrl?: string }[];
}

/**
 * The @ picker of the assistant input: what the user is typing after @,
 * the matching MMU elements, and the mentions picked so far.
 */
export function useMentions({
  viewer,
  userId,
  medias,
  manifests,
}: UseMentionsOptions) {
  const [picked, setPicked] = useState<Mention[]>([]);
  const [query, setQuery] = useState<{ start: number; query: string } | null>(
    null,
  );
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [library, setLibrary] = useState<{
    projects?: { id: number; title?: string }[];
    metadataFormats?: { title: string }[];
    groups?: GroupLike[];
    people?: PersonLike[];
  }>({});
  const loading = useRef(false);
  /** Where the @ closed with Escape starts: not reopened until another @. */
  const dismissed = useRef<number | null>(null);

  // Projects, metadata formats, groups and their members: read once, the
  // first time @ is typed.
  const loadLibrary = useCallback(() => {
    if (loading.current || userId === undefined) return;
    loading.current = true;
    Promise.all([
      getUserAllProjects(userId).catch(() => []),
      getMetadataFormat(userId).catch(() => []),
      loadVisiblePeople(userId).catch(() => ({ groups: [], people: [] })),
    ]).then(([projects, metadataFormats, { groups, people }]) =>
      setLibrary({
        projects: Array.isArray(projects) ? projects : [],
        metadataFormats: Array.isArray(metadataFormats) ? metadataFormats : [],
        groups,
        people,
      }),
    );
  }, [userId]);

  const options = useMemo<MentionCandidate[]>(() => {
    if (!query || picked.length >= MAX_MENTIONS) return [];
    return filterCandidates(
      [
        ...viewerCandidates(viewer),
        ...libraryCandidates({ manifests, medias, ...library }),
      ],
      query.query,
      picked,
    );
  }, [query, picked, viewer, manifests, medias, library]);

  useEffect(() => setActive(0), [query?.query]);

  /** Follows the input: opens, narrows or closes the picker. */
  const track = (input: string, at: number) => {
    setCaret(at);
    const query = mentionQuery(input, at);
    // Text after a picked mention's @label is plain text.
    const found =
      query &&
      picked.some(
        (m) => query.query === m.label || query.query.startsWith(`${m.label} `),
      )
        ? null
        : query;
    if (!found || found.start !== dismissed.current) dismissed.current = null;
    if (found && found.start === dismissed.current) {
      setQuery(null);
      return;
    }
    setQuery(found);
    if (found) loadLibrary();
  };

  /** Picks a candidate: returns the new input and caret position. */
  const pick = (candidate: MentionCandidate, input: string) => {
    if (!query) return null;
    const mention: Mention = {
      kind: candidate.kind,
      id: candidate.id,
      ...(candidate.manifestId ? { manifestId: candidate.manifestId } : {}),
      ...(candidate.canvasId ? { canvasId: candidate.canvasId } : {}),
      label: uniqueLabel(candidate, picked),
      detail: candidate.detail,
      thumbnail: candidate.thumbnail,
      href: candidate.href,
    };
    setPicked((prev) => [...prev, mention]);
    setQuery(null);
    return insertMention(input, query.start, caret, mention.label);
  };

  /**
   * Adds a mention from outside the picker (the Media and Manifests panels' "mention to the
   * assistant"): `@label ` at the end of the input. Already there: unchanged.
   */
  const add = (candidate: MentionCandidate, input: string) => {
    const same = picked.find(
      (m) => m.kind === candidate.kind && m.id === candidate.id,
    );
    if (same && input.includes(`@${same.label}`))
      return { text: input, caret: input.length };
    if (picked.length >= MAX_MENTIONS)
      return { text: input, caret: input.length };
    const others = picked.filter((m) => m !== same);
    const mention: Mention = {
      kind: candidate.kind,
      id: candidate.id,
      ...(candidate.manifestId ? { manifestId: candidate.manifestId } : {}),
      ...(candidate.canvasId ? { canvasId: candidate.canvasId } : {}),
      label: uniqueLabel(candidate, others),
      detail: candidate.detail,
      thumbnail: candidate.thumbnail,
      href: candidate.href,
    };
    setPicked((prev) => [
      ...prev.filter((m) => m.kind !== mention.kind || m.id !== mention.id),
      mention,
    ]);
    setQuery(null);
    const text = `${input}${input && !/\s$/.test(input) ? ' ' : ''}@${mention.label} `;
    return { text, caret: text.length };
  };

  /** Removes a picked mention and its @label from the input. */
  const remove = (mention: Mention, input: string) => {
    setPicked((prev) => prev.filter((m) => m !== mention));
    return removeMentionText(input, mention.label);
  };

  // Every element the panel knows, rebuilt when the viewer state changes.
  const known = useRef<{ state: unknown; list: MentionCandidate[] } | null>(
    null,
  );
  /** An element by kind and id, for chips of past messages (preview). */
  const lookup = (kind: Mention['kind'], id: string) => {
    const state = viewer?.store?.getState?.();
    if (!known.current || known.current.state !== state) {
      known.current = { state, list: viewerCandidates(viewer) };
    }
    return (
      known.current.list.find((c) => c.kind === kind && c.id === id) ??
      libraryCandidates({ manifests, medias, ...library }).find(
        (c) => c.kind === kind && c.id === id,
      )
    );
  };

  /** Escape: closes the list for this @. */
  const dismiss = () => {
    dismissed.current = query?.start ?? null;
    setQuery(null);
  };
  /** The field lost the focus. */
  const close = () => setQuery(null);

  /** The message to send and its mentions; clears the picker. */
  const encode = (input: string) => {
    const encoded = encodeMessage(input, picked);
    setPicked([]);
    setQuery(null);
    return encoded;
  };

  return {
    picked,
    options,
    open: query !== null && options.length > 0,
    active,
    setActive,
    track,
    pick,
    add,
    remove,
    close,
    dismiss,
    encode,
    lookup,
  };
}

export type MentionsState = ReturnType<typeof useMentions>;
