/**
 * Reading and changing the description of a W3C annotation (its `describing`
 * text body) as plain text, for the in-place editor of the preview panel.
 * The text is turned into HTML as the assistant's draft editor does: a <p>
 * per paragraph (blank line), a <br> per line break.
 */
import { htmlToText, textToHtml } from '../assistant/draftEdit';

type Body = Record<string, any>;

/** Bodies that are not the description: tags, the assistant's note, sources. */
const NOT_DESCRIPTION = ['tagging', 'assessing', 'linking'];

const FORMATS = [undefined, 'text/html', 'text/plain'];

/** Where the description is: index in the body list, -1 for a new one. */
interface DescriptionSlot {
  index: number;
  value: string;
  plain: boolean;
}

const descriptionSlot = (
  content: Record<string, any>,
): DescriptionSlot | null => {
  if (content.bodyValue !== undefined) return null;
  const motivation = ([] as unknown[]).concat(content.motivation ?? []);
  if (motivation.includes('tagging')) return null;
  const body = content.body;
  const bodies: Body[] = Array.isArray(body) ? body : body ? [body] : [];
  const candidates = bodies
    .map((b, index) => ({ b, index }))
    .filter(({ b }) => !NOT_DESCRIPTION.includes(b?.purpose));
  // Annotation with tags only: a description can be added.
  if (candidates.length === 0) return { index: -1, value: '', plain: false };
  // Several texts, an image or a link: only the full editor can tell them apart.
  if (candidates.length > 1) return null;
  const { b, index } = candidates[0];
  if (!b || typeof b !== 'object' || typeof b.value !== 'string') return null;
  if (!FORMATS.includes(b.format)) return null;
  return { index, value: b.value, plain: b.format === 'text/plain' };
};

/** The description as plain text, or null when it can't be edited in place. */
export const descriptionOf = (
  content: Record<string, any>,
): { html: string; text: string } | null => {
  const slot = descriptionSlot(content);
  if (!slot) return null;
  return slot.plain
    ? { html: slot.value, text: slot.value }
    : { html: slot.value, text: htmlToText(slot.value) };
};

/**
 * The annotation with this description. Other bodies (tags, the assistant's
 * note) and every other field stay as they are. The annotation editor's copy
 * (`maeData.textBody`) follows, as the tags do in `withTags`.
 */
export const withDescription = (
  content: Record<string, any>,
  text: string,
): Record<string, any> | null => {
  const slot = descriptionSlot(content);
  if (!slot) return null;
  const value = slot.plain ? text.trim() : textToHtml(text);
  const body = content.body;
  let next: Record<string, any>;
  if (slot.index === -1) {
    const bodies: Body[] = Array.isArray(body) ? body : body ? [body] : [];
    next = {
      ...content,
      body: [
        {
          type: 'TextualBody',
          purpose: 'describing',
          format: 'text/html',
          value,
        },
        ...bodies,
      ],
    };
  } else if (Array.isArray(body)) {
    next = {
      ...content,
      body: body.map((b: Body, i: number) =>
        i === slot.index ? { ...b, value } : b,
      ),
    };
  } else {
    next = { ...content, body: { ...body, value } };
  }
  const textBody = content.maeData?.textBody;
  if (textBody && typeof textBody === 'object' && !Array.isArray(textBody)) {
    next.maeData = {
      ...content.maeData,
      textBody: { ...textBody, value },
    };
  }
  return next;
};
