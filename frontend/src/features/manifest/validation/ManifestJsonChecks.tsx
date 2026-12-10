import type { CanvasListT } from '../component/CanvasListEditor.tsx';
import { ManifestChecks } from './ManifestIssueList.tsx';
import {
  validateManifest,
  type ManifestValidation,
} from './manifestValidation.ts';
import { useDebouncedCheck } from './useDebouncedCheck.ts';

interface Props {
  json: unknown;
  t: CanvasListT;
  /** Opens the editor at an issue's place. */
  onSelectPath?: (pointer: string) => void;
  /** Checks a manifest; MMU's check by default. */
  check?: (json: unknown, signal: AbortSignal) => Promise<ManifestValidation>;
}

/**
 * IIIF check of the JSON being edited, run by MMU shortly after each
 * change. Only informs: saving never waits for it (MMU refuses an invalid
 * manifest itself when MANIFEST_VALIDATION=reject).
 */
export const ManifestJsonChecks = ({
  json,
  t,
  onSelectPath,
  check = validateManifest,
}: Props) => {
  const { result, checking, error } = useDebouncedCheck(json, check);
  return (
    <ManifestChecks
      validation={result}
      checking={checking}
      failed={error !== null}
      t={t}
      onSelectPath={onSelectPath}
    />
  );
};
