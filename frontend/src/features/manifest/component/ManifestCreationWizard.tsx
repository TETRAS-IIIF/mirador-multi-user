import { ChangeEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Paper,
  Stack,
  Step,
  StepButton,
  Stepper,
  Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import CheckIcon from '@mui/icons-material/Check';
import ImageIcon from '@mui/icons-material/Image';
import VisibilityIcon from '@mui/icons-material/Visibility';
import toast from 'react-hot-toast';
import { useUnsavedChangesGuard } from '../../../utils/customHooks/useUnsavedChangesGuard.tsx';
import { FieldForm } from '../../../components/elements/FieldForm.tsx';
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import type { CreationProposal } from '../../assistant/manifestProposal.ts';
import { Media } from '../../media/types/types.ts';
import { UserGroup } from '../../user-group/types/types.ts';
import { useUploadMedias } from '../../media/hooks/useUploadMedias.tsx';
import { MediaDropZone } from '../../media/component/MediaDropZone.tsx';
import { VisuallyHiddenInput } from '../../media/component/VisuallyHiddenInput.tsx';
import { DraftChip } from './DraftChip.tsx';
import { ManifestCreationFormThumbnail } from './ManifestCreationFormThumbnail.tsx';
import { CanvasListEditor, type CanvasListT } from './CanvasListEditor.tsx';
import { ManifestWizardMediaPicker } from './ManifestWizardMediaPicker.tsx';
import {
  IIIFCanvases,
  unsafeOrReservedRegex,
  unsafeOrReservedRegexGlobal,
  withoutFormMarks,
} from './ManifestCreationForm.tsx';
import { newCanvasId, withCanvasIds } from '../utils/canvasLayers.ts';
import { detectMedia } from '../utils/detectMedia.ts';
import {
  canvasFromMedia,
  draggedMediaOf,
  labelFromFileName,
} from '../utils/mediaToCanvas.ts';
import { useMediaSizes } from '../hooks/useMediaSizes.ts';
import type {
  CreationInput,
  CreationPreview,
} from '../validation/manifestValidation.ts';
import { useDebouncedCheck } from '../validation/useDebouncedCheck.ts';
import { ManifestChecks } from '../validation/ManifestIssueList.tsx';
import { ManifestSaveErrorDetails } from '../validation/ManifestSaveErrorDetails.tsx';
import { ManifestPreviewDialog } from './ManifestPreviewDialog.tsx';

export interface ManifestCreationWizardProps {
  /** Creates the manifest; rejects when it failed (the wizard keeps all). */
  handleSubmit: (
    manifestThumbnail: string,
    manifestTitle: string,
    manifestCanvases: IIIFCanvases[],
  ) => Promise<void> | void;
  t: CanvasListT;
  /** Values proposed by the assistant, applied once per `key`. */
  proposal?: CreationProposal;
  /** The user's media library (step 1). */
  medias?: Media[];
  /** With both, files and folders can be uploaded from step 1. */
  userId?: number;
  userPersonalGroup?: UserGroup;
  /** Refreshes `medias` (after an upload). */
  fetchMediaForUser?: () => void;
  /** Leaves the wizard ("Cancel"); asks first when something was entered. */
  onCancel?: () => void;
  /**
   * Builds, without saving, the manifest the creation would write: shown in
   * the viewer ("Check" step) and checked (last step). Without it, the
   * wizard shows thumbnails only.
   */
  previewCreation?: (
    input: CreationInput,
    signal: AbortSignal,
  ) => Promise<CreationPreview>;
  /**
   * Media chosen beforehand (the media library's "Create manifest from
   * selection"): one canvas each, in this order; the wizard opens at step 2.
   * Read once, when the wizard mounts.
   */
  initialMedias?: Media[];
}

const STEPS = [
  'manifestWizard.stepMedia',
  'manifestWizard.stepOrder',
  'manifestWizard.stepTitle',
  'manifestWizard.stepPreview',
  'manifestWizard.stepCreate',
] as const;

const MEDIA_STEP = 0;
const ORDER_STEP = 1;
const PREVIEW_STEP = 3;
const CREATE_STEP = 4;

const noPreview = () => Promise.reject(new Error('No preview'));

/** Folder pages are uploaded in any order: sort them by name, naturally. */
const byName = (a: Media, b: Media) =>
  a.title.localeCompare(b.title, undefined, {
    numeric: true,
    sensitivity: 'base',
  });

const firstImageOf = (canvases: IIIFCanvases[]) =>
  canvases
    .flatMap((canvas) => canvas.media)
    .find((media) => media.type === MEDIA_TYPES.IMAGE && media.value)?.value;

/**
 * Creates a manifest step by step: 1. choose media (library, upload, URL),
 * 2. order the canvases, 3. name it, 4. preview, 5. create. Going back keeps
 * everything; leaving with unsaved choices asks first.
 */
export const ManifestCreationWizard = ({
  handleSubmit,
  t,
  proposal,
  medias = [],
  userId,
  userPersonalGroup,
  fetchMediaForUser,
  onCancel,
  previewCreation,
  initialMedias,
}: ManifestCreationWizardProps) => {
  const [step, setStep] = useState(() =>
    initialMedias?.length ? ORDER_STEP : MEDIA_STEP,
  );
  const [manifestTitle, setManifestTitle] = useState('');
  const [manifestThumbnail, setManifestThumbnail] = useState('');
  const [canvases, setCanvases] = useState<IIIFCanvases[]>(() =>
    (initialMedias ?? []).map((media) =>
      canvasFromMedia(draggedMediaOf(media)),
    ),
  );
  const [titleFromAssistant, setTitleFromAssistant] = useState(false);
  const [thumbnailFromAssistant, setThumbnailFromAssistant] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<unknown>(null);
  const createFailed = createError !== null;
  const [previewed, setPreviewed] = useState<object | null>(null);

  const isDirty =
    manifestTitle !== '' || manifestThumbnail !== '' || canvases.length > 0;
  const { requestClose, confirmDialog } = useUnsavedChangesGuard(
    isDirty && !isCreating,
  );
  const pendingSizes = useMediaSizes(canvases, setCanvases);
  // The manifest as MMU would build it, once the sizes are known.
  const dryRun = useDebouncedCheck<CreationInput, CreationPreview>(
    {
      manifestThumbnail,
      title: manifestTitle.trim(),
      canvases: canvases.map(withoutFormMarks),
    },
    previewCreation ?? noPreview,
    {
      enabled:
        previewCreation !== undefined &&
        step >= PREVIEW_STEP &&
        pendingSizes === 0,
    },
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
      setCanvases((prev) => [
        ...prev.filter((c) => !c.fromAssistant && c.media.some((m) => m.value)),
        ...withCanvasIds(proposal.canvases),
      ]);
      // Show the proposed canvases.
      setStep((current) => (current === MEDIA_STEP ? ORDER_STEP : current));
    }
    // Applied once per proposal.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key identifies the proposal
  }, [proposal?.key]);

  const selectedIds = useMemo(
    () =>
      new Set(
        canvases
          .map((canvas) => canvas.sourceMediaId)
          .filter((id): id is number => id !== undefined),
      ),
    [canvases],
  );

  const toggleMedia = (media: Media) =>
    setCanvases((prev) =>
      prev.some((canvas) => canvas.sourceMediaId === media.id)
        ? prev.filter((canvas) => canvas.sourceMediaId !== media.id)
        : [...prev, canvasFromMedia(draggedMediaOf(media))],
    );

  const addUrl = async (url: string) => {
    const id = newCanvasId();
    const title = `media-${id}`;
    const canvas: IIIFCanvases = {
      id,
      label: labelFromFileName(url.split(/[?#]/)[0]),
      media: [{ title, value: url, type: undefined }],
    };
    setCanvases((prev) => [...prev, canvas]);
    const detected = await detectMedia(canvas.media[0], url);
    setCanvases((prev) =>
      prev.map((c) =>
        c.id === id && c.media[0]?.value === url
          ? { ...c, media: [detected, ...c.media.slice(1)] }
          : c,
      ),
    );
  };

  const addUploaded = useCallback(
    (created: Media[]) =>
      setCanvases((prev) => [
        ...prev,
        ...[...created]
          .filter((media) => !prev.some((c) => c.sourceMediaId === media.id))
          .sort(byName)
          .map((media) => canvasFromMedia(draggedMediaOf(media))),
      ]),
    [],
  );

  const canUpload = userId !== undefined && userPersonalGroup !== undefined;
  const refreshMedia = useCallback(
    () => fetchMediaForUser?.(),
    [fetchMediaForUser],
  );
  const {
    uploadFiles,
    isUploading,
    openFilePicker,
    openFolderPicker,
    fileInputProps,
    folderInputProps,
  } = useUploadMedias({
    userId: userId ?? 0,
    userPersonalGroup: userPersonalGroup as UserGroup,
    onUploaded: refreshMedia,
    onCreated: addUploaded,
  });

  const handleTitleChange = (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    let title = e.target.value;
    if (unsafeOrReservedRegex.test(title)) {
      toast.error(t('charactersNotAllowed'));
      title = title.replace(unsafeOrReservedRegexGlobal, '');
    }
    setManifestTitle(title);
    setTitleFromAssistant(false);
  };

  const missingMedia = canvases.some((canvas) => !canvas.media[0]?.value);
  const stepValid = [
    canvases.length > 0,
    canvases.length > 0 && !missingMedia,
    manifestTitle.trim() !== '',
    true,
    true,
  ];
  /** A step can be opened when every step before it is complete. */
  const canOpen = (target: number) => stepValid.slice(0, target).every(Boolean);

  const stepHint = [
    canvases.length === 0 ? t('manifestWizard.chooseOneMedia') : '',
    missingMedia ? t('no_media_error') : '',
    manifestTitle.trim() === '' ? t('manifestWizard.titleRequired') : '',
    '',
    '',
  ][step];

  const create = async () => {
    setIsCreating(true);
    setCreateError(null);
    try {
      await handleSubmit(
        manifestThumbnail,
        manifestTitle.trim(),
        canvases.map(withoutFormMarks),
      );
    } catch (error) {
      setCreateError(error);
    } finally {
      setIsCreating(false);
    }
  };

  const mediaStep = (
    <ManifestWizardMediaPicker
      t={t}
      medias={medias}
      selectedIds={selectedIds}
      onToggle={toggleMedia}
      onAddUrl={(url) => void addUrl(url)}
      upload={
        canUpload
          ? { isUploading, openFilePicker, openFolderPicker }
          : undefined
      }
    />
  );

  const preview = (
    <Stack spacing={2} data-testid="manifest-wizard-preview">
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
        {manifestThumbnail ? (
          <Box
            component="img"
            src={manifestThumbnail}
            alt={t('manifestThumbnail')}
            sx={{ width: 80, height: 80, objectFit: 'contain' }}
          />
        ) : (
          <ImageIcon color="disabled" sx={{ fontSize: 80 }} />
        )}
        <Box>
          <Typography variant="h6" component="p">
            {manifestTitle}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {t('manifestWizard.canvasCount', { count: canvases.length })}
          </Typography>
        </Box>
      </Stack>
      <Box
        component="ol"
        sx={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
          gap: 1,
          listStyle: 'none',
          p: 0,
          m: 0,
        }}
      >
        {canvases.map((canvas, index) => {
          const media = canvas.media[0];
          const image = media?.thumbnailUrl;
          return (
            <Box
              component="li"
              key={canvas.id ?? index}
              data-testid="preview-canvas"
              sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}
            >
              <Box
                sx={{
                  aspectRatio: '1 / 1',
                  bgcolor: 'grey.200',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {image ? (
                  <Box
                    component="img"
                    src={image}
                    alt=""
                    loading="lazy"
                    sx={{ width: '100%', height: '100%', objectFit: 'contain' }}
                  />
                ) : media?.type === MEDIA_TYPES.VIDEO ? (
                  <video
                    src={media.value}
                    preload="metadata"
                    muted
                    style={{ width: '100%', height: '100%' }}
                  />
                ) : null}
              </Box>
              <Typography variant="caption" component="p" sx={{ p: 0.5 }}>
                {index + 1}.{' '}
                {canvas.label ||
                  t('canvasLabelPlaceholder', { index: index + 1 })}
                {canvas.media.length > 1 &&
                  ` · ${t('manifestWizard.layerCount', { count: canvas.media.length })}`}
              </Typography>
            </Box>
          );
        })}
      </Box>
      <Typography variant="body2" color="text.secondary">
        {t('manifestWizard.previewHelp')}
      </Typography>
      {previewCreation && (
        <Stack spacing={1} sx={{ alignItems: 'flex-start' }}>
          <Button
            variant="outlined"
            startIcon={
              dryRun.checking && !dryRun.result ? (
                <CircularProgress size={16} />
              ) : (
                <VisibilityIcon />
              )
            }
            disabled={!dryRun.result}
            onClick={() => setPreviewed(dryRun.result?.manifest ?? null)}
          >
            {t('manifestPreview.open')}
          </Button>
          {dryRun.error !== null && (
            <Alert severity="warning" sx={{ alignSelf: 'stretch' }}>
              {t('manifestPreview.failed')}
              <ManifestSaveErrorDetails
                error={dryRun.error}
                t={t}
                fallback=""
              />
            </Alert>
          )}
        </Stack>
      )}
    </Stack>
  );

  const content = [
    canUpload ? (
      <MediaDropZone onFilesDropped={(files) => void uploadFiles(files)}>
        {mediaStep}
      </MediaDropZone>
    ) : (
      mediaStep
    ),
    <Stack spacing={1}>
      <Typography variant="body2" color="text.secondary">
        {t('manifestWizard.orderHelp')}
      </Typography>
      <CanvasListEditor canvases={canvases} setCanvases={setCanvases} t={t} />
    </Stack>,
    <Stack spacing={3}>
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Box sx={{ flexGrow: 1 }}>
            <FieldForm
              name="manifest-title"
              placeholder={t('manifestTitle')}
              label={t('manifestTitle')}
              value={manifestTitle}
              onChange={handleTitleChange}
            />
          </Box>
          {titleFromAssistant && <DraftChip t={t} />}
        </Stack>
      </Paper>
      <Stack spacing={1}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography variant="subtitle1" component="h3">
            {t('manifestWizard.thumbnailOptional')}
          </Typography>
          {thumbnailFromAssistant && <DraftChip t={t} />}
          <Box sx={{ flexGrow: 1 }} />
          <Button
            disabled={!firstImageOf(canvases)}
            onClick={() => {
              setManifestThumbnail(firstImageOf(canvases) ?? '');
              setThumbnailFromAssistant(false);
            }}
          >
            {t('manifestWizard.useFirstImage')}
          </Button>
        </Stack>
        <ManifestCreationFormThumbnail
          manifestThumbnail={manifestThumbnail}
          setManifestThumbnail={(value: string) => {
            setManifestThumbnail(value);
            setThumbnailFromAssistant(false);
          }}
          t={t}
        />
      </Stack>
    </Stack>,
    preview,
    <Stack spacing={2}>
      <Typography>
        {t('manifestWizard.readyToCreate', {
          title: manifestTitle.trim(),
          count: canvases.length,
        })}
      </Typography>
      {pendingSizes > 0 && (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <CircularProgress size={16} />
          <Typography variant="body2">
            {t('manifestWizard.readingSizes')}
          </Typography>
        </Stack>
      )}
      {previewCreation && (
        <ManifestChecks
          validation={dryRun.result?.validation ?? null}
          checking={dryRun.checking}
          failed={dryRun.error !== null}
          t={t}
        />
      )}
      {createFailed && (
        <Alert severity="error" data-testid="manifest-create-failed">
          {t('manifestWizard.createFailed')}
          <ManifestSaveErrorDetails error={createError} t={t} fallback="" />
        </Alert>
      )}
      <Box>
        <Button
          variant="contained"
          startIcon={
            isCreating ? <CircularProgress size={16} /> : <CheckIcon />
          }
          disabled={isCreating || pendingSizes > 0}
          onClick={() => void create()}
        >
          {createFailed
            ? t('manifestWizard.retry')
            : t('manifestWizard.create')}
        </Button>
      </Box>
    </Stack>,
  ][step];

  return (
    <Stack spacing={3} data-testid="manifest-wizard">
      <Typography variant="h5" component="h2">
        {t('manifestWizard.heading')}
      </Typography>
      <Stepper activeStep={step} nonLinear alternativeLabel>
        {STEPS.map((label, index) => (
          <Step key={label} completed={index < step && stepValid[index]}>
            <StepButton
              onClick={() => setStep(index)}
              disabled={isCreating || !canOpen(index)}
            >
              {t(label)}
            </StepButton>
          </Step>
        ))}
      </Stepper>
      <Box>{content}</Box>
      <Stack
        direction="row"
        spacing={1}
        sx={{
          alignItems: 'center',
          position: 'sticky',
          bottom: 0,
          py: 1,
          bgcolor: 'background.default',
          zIndex: 3,
        }}
      >
        {onCancel && (
          <Button
            color="inherit"
            disabled={isCreating}
            onClick={() => requestClose(onCancel)}
          >
            {t('manifestWizard.cancel')}
          </Button>
        )}
        <Box sx={{ flexGrow: 1 }} />
        {stepHint && (
          <Typography variant="body2" color="text.secondary">
            {stepHint}
          </Typography>
        )}
        <Button
          startIcon={<ArrowBackIcon />}
          disabled={step === MEDIA_STEP || isCreating}
          onClick={() => setStep((current) => current - 1)}
        >
          {t('manifestWizard.back')}
        </Button>
        {step < CREATE_STEP && (
          <Button
            variant="contained"
            endIcon={<ArrowForwardIcon />}
            disabled={!stepValid[step]}
            onClick={() => setStep((current) => current + 1)}
          >
            {t('manifestWizard.next')}
          </Button>
        )}
      </Stack>
      {canUpload && (
        <>
          <VisuallyHiddenInput {...fileInputProps} />
          <VisuallyHiddenInput {...folderInputProps} />
        </>
      )}
      {confirmDialog}
      <ManifestPreviewDialog
        manifest={previewed}
        onClose={() => setPreviewed(null)}
        t={t}
      />
    </Stack>
  );
};
