import { Allow, ArrayMaxSize, IsArray } from 'class-validator';

/** At most this many media per request (one canvas, or a few new ones). */
export const MAX_CANVAS_MEDIA = 100;

/**
 * Media to put on canvases of a manifest stored in MMU (canvas editor):
 * the same fields as a media of the creation form. Each item is checked by
 * `canvasMediaFromBody`.
 */
export class ResolveCanvasMediaDto {
  @IsArray()
  @ArrayMaxSize(MAX_CANVAS_MEDIA)
  @Allow()
  media: unknown[];
}
