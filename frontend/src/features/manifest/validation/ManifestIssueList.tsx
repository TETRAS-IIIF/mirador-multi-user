import {
  Alert,
  Box,
  CircularProgress,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Stack,
  Typography,
} from '@mui/material';
import type { CanvasListT } from '../component/CanvasListEditor.tsx';
import type {
  ManifestIssue,
  ManifestIssueSeverity,
  ManifestValidation,
} from './manifestValidation.ts';
import { issueLocation, issueText } from './issueText.ts';

const SEVERITIES: ManifestIssueSeverity[] = ['error', 'warning'];

interface ManifestIssueListProps {
  issues: ManifestIssue[];
  t: CanvasListT;
  /** Makes each issue a button showing its place (JSON editor). */
  onSelectPath?: (pointer: string) => void;
  /** Lists only the errors (a refused save). */
  errorsOnly?: boolean;
}

/** The issues of a manifest, errors first, each with where it is. */
export const ManifestIssueList = ({
  issues,
  t,
  onSelectPath,
  errorsOnly = false,
}: ManifestIssueListProps) => (
  <Stack spacing={1} data-testid="manifest-issues">
    {SEVERITIES.filter((s) => !errorsOnly || s === 'error').map((severity) => {
      const group = issues.filter((issue) => issue.severity === severity);
      if (group.length === 0) return null;
      return (
        <Box key={severity} data-testid={`manifest-issues-${severity}`}>
          <Typography
            variant="subtitle2"
            component="h4"
            color={severity === 'error' ? 'error' : 'warning.main'}
          >
            {t(`manifestIssues.${severity}s`, { count: group.length })}
          </Typography>
          <List dense disablePadding>
            {group.map((issue, index) => {
              const text = (
                <ListItemText
                  primary={issueText(t, issue)}
                  secondary={
                    <>
                      {issueLocation(t, issue.path)}
                      {issue.path && (
                        <Box
                          component="code"
                          sx={{ ml: 1, fontSize: '0.75rem' }}
                        >
                          {issue.path}
                        </Box>
                      )}
                    </>
                  }
                />
              );
              const key = `${issue.code}-${issue.path}-${index}`;
              return onSelectPath ? (
                <ListItemButton
                  key={key}
                  onClick={() => onSelectPath(issue.path)}
                  title={t('manifestIssues.showInEditor')}
                >
                  {text}
                </ListItemButton>
              ) : (
                <ListItem key={key}>{text}</ListItem>
              );
            })}
          </List>
        </Box>
      );
    })}
  </Stack>
);

export interface ManifestCheckState {
  validation: ManifestValidation | null;
  checking: boolean;
  /** The check itself failed (network, server). */
  failed: boolean;
}

interface ManifestChecksProps extends ManifestCheckState {
  t: CanvasListT;
  onSelectPath?: (pointer: string) => void;
}

/** Live result of the IIIF check: checking, no problem, or the issues. */
export const ManifestChecks = ({
  validation,
  checking,
  failed,
  t,
  onSelectPath,
}: ManifestChecksProps) => {
  if (failed) {
    return (
      <Alert severity="info" data-testid="manifest-checks">
        {t('manifestIssues.checkFailed')}
      </Alert>
    );
  }
  if (!validation) {
    return checking ? (
      <Stack
        direction="row"
        spacing={1}
        sx={{ alignItems: 'center' }}
        data-testid="manifest-checks"
      >
        <CircularProgress size={16} />
        <Typography variant="body2">{t('manifestIssues.checking')}</Typography>
      </Stack>
    ) : null;
  }
  return (
    <Stack spacing={1} data-testid="manifest-checks">
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Alert
          severity={
            !validation.valid
              ? 'error'
              : validation.issues.length
                ? 'warning'
                : 'success'
          }
          sx={{ flex: 1 }}
        >
          {!validation.valid
            ? t('manifestIssues.summaryErrors', {
                version: validation.version,
              })
            : validation.issues.length
              ? t('manifestIssues.summaryWarnings', {
                  version: validation.version,
                })
              : t('manifestIssues.summaryValid', {
                  version: validation.version,
                })}
        </Alert>
        {checking && <CircularProgress size={16} />}
      </Stack>
      {validation.issues.length > 0 && (
        <ManifestIssueList
          issues={validation.issues}
          t={t}
          onSelectPath={onSelectPath}
        />
      )}
    </Stack>
  );
};
