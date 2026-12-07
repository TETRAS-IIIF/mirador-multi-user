import type { MentionCandidate } from './mentions.ts';
import { showSidePanel } from '../../components/elements/RightSideBar/sideBarStore.ts';

/**
 * "Mention to the assistant" from outside the chat (the Media and Manifests panels' tiles):
 * shows the assistant and adds the element as an @ mention in its message
 * field. Asked before the field exists (the assistant was never opened), it
 * is added once the field is there.
 */
type Insert = (mention: MentionCandidate) => void;

let insert: Insert | null = null;
const pending: MentionCandidate[] = [];

/** Called by the assistant's message field while it is shown. */
export function registerMentionInsert(value: Insert) {
  insert = value;
  pending.splice(0).forEach(value);
  return () => {
    if (insert === value) insert = null;
  };
}

/** Shows the assistant with the element mentioned in its message field. */
export function mentionToAssistant(mention: MentionCandidate) {
  showSidePanel('assistant');
  if (insert) insert(mention);
  else pending.push(mention);
}
