import { ChangeEvent, useEffect, useState } from 'react';
import { useUnsavedChangesGuard } from '../../../utils/customHooks/useUnsavedChangesGuard.tsx';
import Grid from '@mui/material/Grid';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import { FieldForm } from '../../../components/elements/FieldForm.tsx';
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import { ManifestCreationFormCanvases } from './ManifestCreationFormCanvases.tsx';
import { ManifestCreationFormThumbnail } from './ManifestCreationFormThumbnail.tsx';
import toast from 'react-hot-toast';
import type { CreationProposal } from '../../assistant/manifestProposal.ts';
import { DraftChip } from './DraftChip.tsx';

// Characters a manifest title cannot hold: it becomes part of a URL.
const unsafeOrReservedRegex = /[<>{}|\\^`"[\]@:?#!$&'()*+,;=]/;
const unsafeOrReservedRegexGlobal = new RegExp(
  unsafeOrReservedRegex.source,
  'g',
);

export interface MediaField {
  title: string;
  value: string;
  type: MEDIA_TYPES | undefined;
  thumbnailUrl?: string;
  duration?: number;
  height?: number;
  width?: number;
  /** Layer label, used when the canvas has several layers. */
  label?: string;
}

export interface IIIFCanvases {
  label?: string;
  /** Filled in by the assistant (shown as a draft; not sent to MMU). */
  fromAssistant?: boolean;
  /** One media, or several image layers; the first is the default layer. */
  media: MediaField[];
}

interface IManifestCreationFormProps {
  handleSubmit: (
    manifestThumbnail: string,
    manifestTitle: string,
    manifestCanvases: IIIFCanvases[],
  ) => void;
  t: (key: string) => string;
  /** Values proposed by the assistant, applied once per `key`. */
  proposal?: CreationProposal;
}

const withoutAssistantMark = (canvas: IIIFCanvases): IIIFCanvases => {
  const copy = { ...canvas };
  delete copy.fromAssistant;
  return copy;
};

export const ManifestCreationForm = ({
  handleSubmit,
  t,
  proposal,
}: IManifestCreationFormProps) => {
  const [manifestTitle, setManifestTitle] = useState<string>('');
  const [manifestThumbnail, setManifestThumbnail] = useState<string>('');
  const [manifestCanvases, setManifestCanvases] = useState<IIIFCanvases[]>([]);
  // Parts filled in by the assistant and not edited since: shown as drafts.
  const [titleFromAssistant, setTitleFromAssistant] = useState(false);
  const [thumbnailFromAssistant, setThumbnailFromAssistant] = useState(false);
  // The form lives in component state only: ask before leaving the page.
  useUnsavedChangesGuard(
    manifestTitle !== '' ||
      manifestThumbnail !== '' ||
      manifestCanvases.length > 0,
  );

  useEffect(() => {
    if (!proposal) return;
    if (proposal.title) {
      setManifestTitle(
        proposal.title.replace(unsafeOrReservedRegexGlobal, '').slice(0, 255),
      );
      setTitleFromAssistant(true);
    }
    if (proposal.thumbnail) {
      setManifestThumbnail(proposal.thumbnail);
      setThumbnailFromAssistant(true);
    }
    if (proposal.canvases.length) {
      // A new proposal replaces the assistant's earlier canvases and keeps
      // those the user built.
      setManifestCanvases((prev) => [
        ...prev.filter(
          (c) => !c.fromAssistant && c.media.some((m) => m.value),
        ),
        ...proposal.canvases,
      ]);
    }
    // Applied once per proposal.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key identifies the proposal
  }, [proposal?.key]);

  const handleManifestTitleChange = (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    // we don't want to allow the user to use [ or ] in the title

    let manifestTitle = e.target.value;

    /**
     * Check if the url has unsafe or reserved characters
     * @param url
     */
    function hasUnsafeOrReservedChars(url: string) {
      return unsafeOrReservedRegex.test(url);
    }

    if (hasUnsafeOrReservedChars(manifestTitle)) {
      toast.error(t('charactersNotAllowed'));
      // remove unsafe char
      manifestTitle = manifestTitle.replace(unsafeOrReservedRegex, '');
    }
    setManifestTitle(manifestTitle);
    setTitleFromAssistant(false);
  };

  return (
    <Grid container sx={{ flexDirection: 'column' }} spacing={4}>
      <Grid container>
        <Paper elevation={3} style={{ padding: '20px', width: '100%' }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Grid sx={{ flexGrow: 1 }}>
              <FieldForm
                name="manifest-title"
                placeholder={t('manifestTitle')}
                label={t('manifestTitle')}
                value={manifestTitle}
                onChange={handleManifestTitleChange}
              />
            </Grid>
            {titleFromAssistant && <DraftChip t={t} />}
          </Stack>
        </Paper>
      </Grid>
      {thumbnailFromAssistant && (
        <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
          <DraftChip t={t} />
        </Stack>
      )}
      <ManifestCreationFormThumbnail
        manifestThumbnail={manifestThumbnail}
        setManifestThumbnail={(value: string) => {
          setManifestThumbnail(value);
          setThumbnailFromAssistant(false);
        }}
        t={t}
      />
      <ManifestCreationFormCanvases
        canvases={manifestCanvases}
        t={t}
        setCanvases={setManifestCanvases}
      />
      <Grid>
        <Button
          variant="contained"
          color="primary"
          onClick={() =>
            handleSubmit(
              manifestThumbnail,
              manifestTitle,
              // `fromAssistant` is for display only.
              manifestCanvases.map(withoutAssistantMark),
            )
          }
          disabled={manifestCanvases.length < 1}
        >
          {t('actionsDial.create')}
        </Button>
      </Grid>
    </Grid>
  );
};
