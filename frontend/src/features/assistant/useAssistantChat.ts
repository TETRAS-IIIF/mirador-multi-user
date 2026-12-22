import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  addNote,
  answerConfirm,
  answerViewer,
  type AssistantEvent,
  type ConversationTranscript,
  followRun,
  getCurrentConversation,
  listRuns,
  newConversation,
  openConversation as openConversationRequest,
  type Region,
  stopRun,
  streamChat,
  type AssistantPage,
  OUTSIDE_PROJECTS,
} from './api.ts';
import {
  type Item,
  REVISE_DRAFT_STEP,
  withCitations,
  withRefreshedDrafts,
  withStep,
  withTextDelta,
} from './chatItems.ts';
import { listAnnotations } from '../mirador/api/annotationApi.ts';
import { type Mention, requestMentions } from './mentions.ts';
import {
  activeWindow,
  refreshCanvas,
  addManifestToProject,
  runViewerAction,
  viewerContext,
} from './viewerBridge.ts';
import { isPageAction, runPageAction } from './uiBridge.ts';
import { highlightControl } from './highlight.ts';
import { errorMessage } from '../../utils/errorMessage.ts';

interface UseAssistantChatOptions {
  /**
   * The open project; undefined (or OUTSIDE_PROJECTS) outside projects. It
   * may change during the conversation: each message says where the user is.
   */
  projectId?: number;
  /** Outside projects: the page the user is on. */
  page?: AssistantPage | 'manifest-create' | 'manifest-edit';
  /** In the manifest form: the manifest being edited. */
  mmuManifestId?: number;
  /** The assistant saved a manifest (after the user approved). */
  onManifestSaved?: (mmuManifestId: number) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mirador viewer instance
  viewer: any;
  language: string;
  /** Model picked by the user, for careful answers. */
  model: string | null;
  showDrafts: () => boolean;
  /** The selected region for a message on this canvas, if any. */
  regionFor: (canvasId: string | undefined) => Region | undefined;
  /** Follows a background job found running when the panel opens. */
  followJob: (runId: string, title: string) => void;
  /** Turns the input into the message to send and its @ mentions. */
  encodeInput?: (input: string) => { message: string; mentions: Mention[] };
}

/**
 * The conversation with the assistant: the user's current conversation,
 * whatever the page or project, streamed answers (SSE), an answer still
 * running when the panel opens, notes, stop, "New chat" and reopening a
 * conversation of the history.
 */
export function useAssistantChat({
  projectId: openProjectId,
  page,
  mmuManifestId,
  onManifestSaved,
  viewer,
  language,
  model,
  showDrafts,
  regionFor,
  followJob,
  encodeInput,
}: UseAssistantChatOptions) {
  const { t } = useTranslation();
  const projectId =
    openProjectId === OUTSIDE_PROJECTS ? undefined : openProjectId;
  const [items, setItems] = useState<Item[]>([]);
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [title, setTitle] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [runId, setRunId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [costUsd, setCostUsd] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  // Latest callback, for events handled by the stable onEvent.
  const onManifestSavedRef = useRef(onManifestSaved);
  onManifestSavedRef.current = onManifestSaved;
  const runIdRef = useRef<string | null>(null);
  const runningRef = useRef(false);
  // The project the running answer was asked in (its drafts belong to it).
  const draftProjectRef = useRef<number | undefined>(undefined);
  // Where the user is now: events of an answer started elsewhere (another
  // page or project) act on what is open when they arrive.
  const placeRef = useRef({ viewer, projectId, showDrafts });
  placeRef.current = { viewer, projectId, showDrafts };

  // The current conversation, once: it follows the user from page to page.
  useEffect(() => {
    getCurrentConversation()
      .then((current) => {
        // The user may have sent a message (or opened a conversation) first.
        setConversationId((id) => id ?? current.conversationId);
        setTitle((was) => was ?? current.title);
        setItems((prev) => [...transcriptItems(current), ...prev]);
      })
      .catch(() => undefined);
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const onEvent = useCallback((event: AssistantEvent) => {
    switch (event.type) {
      case 'run':
        runIdRef.current = event.runId;
        setRunId(event.runId);
        // A full conversation is continued in a new one.
        if (event.conversationId) setConversationId(event.conversationId);
        setItems((prev) => [
          ...prev,
          {
            kind: 'run',
            model: event.model,
            ...(event.keySource === 'user' ? { ownKey: true } : {}),
          },
        ]);
        break;
      case 'text':
        setItems((prev) => withTextDelta(prev, event.delta));
        break;
      case 'step':
        setItems((prev) => withStep(prev, { kind: 'step', ...event }));
        // revise_draft sends no draft event: reload the drafts it may change.
        if (event.status === 'done' && event.label === REVISE_DRAFT_STEP) {
          const { viewer, projectId, showDrafts } = placeRef.current;
          const project = draftProjectRef.current ?? projectId;
          if (project !== undefined) {
            listAnnotations({ projectId: project, status: 'draft' })
              .then((rows) =>
                setItems((prev) => withRefreshedDrafts(prev, rows)),
              )
              .catch(console.error);
            const { canvasId } = viewerContext(viewer);
            if (project === projectId && canvasId)
              refreshCanvas(viewer, project, canvasId, showDrafts).catch(
                console.error,
              );
          }
        }
        break;
      case 'draft': {
        const { viewer, projectId, showDrafts } = placeRef.current;
        setItems((prev) => [
          ...prev,
          {
            kind: 'draft',
            // Its project: the user may leave it before deciding.
            draft: { ...event, projectId: draftProjectRef.current },
            state: 'pending',
          },
        ]);
        if (projectId !== undefined && projectId === draftProjectRef.current)
          refreshCanvas(viewer, projectId, event.canvasId, showDrafts).catch(
            console.error,
          );
        break;
      }
      case 'viewer': {
        const { viewer, projectId } = placeRef.current;
        const runId = runIdRef.current;
        const answer = (result: unknown) => {
          if (runId)
            answerViewer(runId, event.callId, result).catch(console.error);
        };
        if (isPageAction(event.action)) {
          // MMU's pages: navigate, filters, show a control.
          runPageAction(event.action, event.args)
            .then(answer)
            .catch((error) => answer(`The page action failed: ${error}`));
        } else if (event.action === 'add_manifest') {
          // Approved by the user (confirm card) before the backend asks.
          answer(addManifestToProject(viewer, projectId, event.args));
        } else {
          answer(runViewerAction(viewer, event.action, event.args));
        }
        break;
      }
      case 'confirm':
        setItems((prev) => [
          ...prev,
          {
            kind: 'confirm',
            callId: event.callId,
            message: event.message,
            costUsd: event.estimate.costUsd,
            changes: event.changes,
          },
        ]);
        break;
      case 'manifest_diff':
        setItems((prev) => [...prev, { kind: 'manifest', diff: event }]);
        break;
      case 'publish_plan':
        // Only shown: the card publishes with the user's click.
        setItems((prev) => [...prev, { kind: 'publish_plan', plan: event }]);
        break;
      case 'manifest_saved':
        setItems((prev) => [
          ...prev,
          { kind: 'saved', changes: event.changes },
        ]);
        onManifestSavedRef.current?.(event.mmuManifestId);
        break;
      case 'highlight':
        // Shown only if the control is on screen; unknown ids are ignored.
        highlightControl(event.target, event.message);
        break;
      case 'suggestions':
        setSuggestions(event.actions);
        break;
      case 'citations':
        setItems((prev) => withCitations(prev, event.citations));
        break;
      case 'usage':
        setCostUsd(event.costUsd);
        break;
      case 'error':
        setItems((prev) => [
          ...prev,
          { kind: 'error', message: event.message },
        ]);
        break;
      case 'done':
        if (runIdRef.current) {
          const answered = runIdRef.current;
          setItems((prev) => [...prev, { kind: 'feedback', runId: answered }]);
        }
        break;
    }
  }, []);

  const send = async (
    message: string,
    mode: 'careful' | 'quick' = 'careful',
    mentions: Mention[] = [],
  ) => {
    const text = message.trim();
    if (!text || runningRef.current) return;
    runningRef.current = true;
    draftProjectRef.current = projectId;
    setInput('');
    setSuggestions([]);
    setCostUsd(0);
    setItems((prev) => [...prev, { kind: 'user', text }]);
    setRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;
    const window = projectId !== undefined ? activeWindow(viewer) : undefined;
    const selected = window
      ? viewer.store.getState().windows?.[window.id]?.selectedAnnotationId
      : undefined;
    const context = viewerContext(viewer);
    const region = regionFor(context.canvasId);
    try {
      await streamChat(
        {
          message: text,
          mode,
          // "Quick" tasks keep the instance's fast model.
          ...(mode === 'careful' && model ? { model } : {}),
          ...(conversationId !== null ? { conversationId } : {}),
          context:
            projectId === undefined
              ? {
                  ...(page ? { page } : {}),
                  ...(mmuManifestId !== undefined ? { mmuManifestId } : {}),
                  language,
                }
              : {
                  projectId,
                  ...context,
                  ...(region ? { region } : {}),
                  ...(selected ? { annotationId: selected } : {}),
                  language,
                },
          ...(mentions.length ? { mentions: requestMentions(mentions) } : {}),
        },
        onEvent,
        controller.signal,
      );
    } catch (error) {
      if (!controller.signal.aborted) {
        setItems((prev) => [
          ...prev,
          { kind: 'error', message: t('assistant.unreachable') },
        ]);
        console.error(error);
      }
    } finally {
      runningRef.current = false;
      setRunning(false);
      setRunId(null);
      runIdRef.current = null;
    }
  };

  /** Takes over an answer still running (e.g. the panel was closed meanwhile). */
  const resume = async (resumedRunId: string) => {
    if (runningRef.current) return;
    runningRef.current = true;
    draftProjectRef.current = projectId;
    setRunning(true);
    setRunId(resumedRunId);
    runIdRef.current = resumedRunId;
    setItems((prev) => [
      ...prev,
      {
        kind: 'step',
        id: `resumed-${resumedRunId}`,
        label: t('assistant.resumed'),
        status: 'done',
      },
    ]);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await followRun(resumedRunId, 0, onEvent, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) console.error(error);
    } finally {
      runningRef.current = false;
      setRunning(false);
      setRunId(null);
      runIdRef.current = null;
    }
  };

  // On open and in each project: follow the project's running jobs, and an
  // answer still running (e.g. after a reload).
  useEffect(() => {
    let cancelled = false;
    listRuns(projectId ?? OUTSIDE_PROJECTS)
      .then((runs) => {
        if (cancelled) return;
        if (projectId !== undefined)
          runs
            .filter((run) => run.kind === 'job' && !run.finished)
            .forEach((run) => followJob(run.runId, run.title));
        const answer = runs.find((run) => run.kind === 'chat' && !run.finished);
        if (answer) resume(answer.runId);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per project; the functions only use refs and setters
  }, [projectId]);

  const stop = () => {
    if (runId) stopRun(runId).catch(() => abortRef.current?.abort());
    else abortRef.current?.abort();
  };

  /** Sends the input, or adds it as a note to the answer being written. */
  const submit = () => {
    if (running) {
      if (runId && input.trim()) {
        // Mentions stay as @[label](kind:id) tokens: the assistant reads the
        // kind and id, and opens the element with its tools if needed.
        const note = encodeInput ? encodeInput(input).message : input;
        const typed = input;
        addNote(runId, note.trim()).catch((error) => {
          console.error(error);
          // Give the text back, so the user can send it again.
          setInput((current) => current || typed);
          setItems((prev) => [
            ...prev,
            {
              kind: 'error',
              message: `${t('assistant.noteFailed')} ${errorMessage(error, t)}`,
            },
          ]);
        });
        setItems((prev) => [...prev, { kind: 'user', text: note.trim() }]);
        setInput('');
      }
      return;
    }
    if (encodeInput) {
      const { message, mentions } = encodeInput(input);
      send(message, 'careful', mentions);
    } else {
      send(input);
    }
  };

  /** The user's answer to a confirmation asked by the running answer. */
  const answerConfirmAt = (index: number, approved: boolean) => {
    const item = items[index];
    if (item?.kind !== 'confirm') return;
    if (runId) {
      answerConfirm(runId, item.callId, approved).catch((error) => {
        console.error(error);
        // Show the buttons again, so the user can answer once more.
        setItems((prev) => [
          ...prev.map((i, j) => (j === index ? { ...item } : i)),
          {
            kind: 'error',
            message: `${t('assistant.answerFailed')} ${errorMessage(error, t)}`,
          },
        ]);
      });
    }
    setItems((prev) =>
      prev.map((i, j) => (j === index ? { ...item, answer: approved } : i)),
    );
  };

  const showConversation = (conversation: ConversationTranscript) => {
    setConversationId(conversation.conversationId);
    setTitle(conversation.title);
    setItems(transcriptItems(conversation));
    setSuggestions([]);
    setCostUsd(0);
  };

  const newChat = async () => {
    try {
      showConversation(await newConversation());
    } catch (error) {
      console.error(error);
      setItems((prev) => [
        ...prev,
        { kind: 'error', message: t('assistant.unreachable') },
      ]);
    }
  };

  /** Reopens a conversation of the history: the next messages continue it. */
  const openConversation = async (id: number) => {
    if (runningRef.current) return;
    try {
      showConversation(await openConversationRequest(id));
    } catch (error) {
      console.error(error);
      setItems((prev) => [
        ...prev,
        { kind: 'error', message: t('assistant.unreachable') },
      ]);
    }
  };

  /** The current conversation was deleted: start from an empty one. */
  const forgetConversation = () =>
    showConversation({ conversationId: null, title: null, messages: [] });

  return {
    conversationId,
    title,
    setTitle,
    openConversation,
    forgetConversation,
    items,
    setItems,
    input,
    setInput,
    runId,
    running,
    suggestions,
    costUsd,
    send,
    stop,
    submit,
    answerConfirmAt,
    newChat,
  };
}

/** The chat items of a stored conversation. */
function transcriptItems(conversation: ConversationTranscript): Item[] {
  return conversation.messages.map(
    (m) => ({ kind: m.role, text: m.text }) as Item,
  );
}
