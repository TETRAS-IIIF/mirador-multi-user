import { type FormEvent, type MouseEvent, useState } from 'react';
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Popover,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import HistoryIcon from '@mui/icons-material/History';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import { useTranslation } from 'react-i18next';
import {
  type ConversationSummary,
  deleteConversation,
  listConversations,
  renameConversation,
} from '../api.ts';

const PAGE_SIZE = 20;

interface AssistantHistoryMenuProps {
  /** The conversation shown in the dock. */
  currentId: number | null;
  /** No switching while an answer is being written. */
  disabled: boolean;
  onOpen: (conversationId: number) => void;
  onRenamed: (conversationId: number, title: string) => void;
  onDeleted: (conversationId: number) => void;
}

/**
 * The header's history button: the user's past conversations (title, date,
 * project), to reopen, rename or delete.
 */
export function AssistantHistoryMenu({
  currentId,
  disabled,
  onOpen,
  onRenamed,
  onDeleted,
}: AssistantHistoryMenuProps) {
  const { t, i18n } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<{ id: number; title: string } | null>(
    null,
  );
  const [deleting, setDeleting] = useState<ConversationSummary | null>(null);

  const load = async (offset: number) => {
    setLoading(true);
    setFailed(false);
    try {
      const page = await listConversations(PAGE_SIZE, offset);
      setConversations((prev) =>
        offset === 0 ? page.conversations : [...prev, ...page.conversations],
      );
      setTotal(page.total);
    } catch (error) {
      console.error(error);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  const open = (event: MouseEvent<HTMLElement>) => {
    setAnchor(event.currentTarget);
    setEditing(null);
    load(0);
  };
  const close = () => {
    setAnchor(null);
    setEditing(null);
  };

  const saveTitle = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const title = editing.title.trim();
    if (!title) return;
    try {
      const renamed = await renameConversation(editing.id, title);
      setConversations((prev) =>
        prev.map((c) => (c.id === renamed.id ? { ...c, title } : c)),
      );
      onRenamed(editing.id, title);
      setEditing(null);
    } catch (error) {
      console.error(error);
      setFailed(true);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    const { id } = deleting;
    setDeleting(null);
    try {
      await deleteConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      setTotal((n) => n - 1);
      onDeleted(id);
    } catch (error) {
      console.error(error);
      setFailed(true);
    }
  };

  const date = (iso: string) =>
    new Date(iso).toLocaleString(i18n.language, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

  return (
    <>
      <Tooltip title={t('assistant.history')}>
        <span>
          <IconButton
            aria-label={t('assistant.history')}
            disabled={disabled}
            onClick={open}
          >
            <HistoryIcon />
          </IconButton>
        </span>
      </Tooltip>
      <Popover
        open={anchor !== null}
        anchorEl={anchor}
        onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <Box
          data-testid="assistant-history"
          sx={{ width: 340, maxHeight: 420, overflowY: 'auto' }}
        >
          <Typography variant="subtitle2" sx={{ px: 2, pt: 1.5, pb: 0.5 }}>
            {t('assistant.history')}
          </Typography>
          {failed && (
            <Typography variant="body2" color="error" sx={{ px: 2, py: 1 }}>
              {t('assistant.unreachable')}
            </Typography>
          )}
          {!loading && !failed && conversations.length === 0 && (
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ px: 2, py: 1 }}
            >
              {t('assistant.historyEmpty')}
            </Typography>
          )}
          <List dense disablePadding>
            {conversations.map((c) =>
              editing?.id === c.id ? (
                <ListItem key={c.id}>
                  <Box
                    component="form"
                    onSubmit={saveTitle}
                    sx={{ width: '100%' }}
                  >
                    <TextField
                      autoFocus
                      fullWidth
                      size="small"
                      label={t('assistant.conversationTitle')}
                      value={editing.title}
                      slotProps={{ htmlInput: { maxLength: 200 } }}
                      onChange={(e) =>
                        setEditing({ id: c.id, title: e.target.value })
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          setEditing(null);
                        }
                      }}
                      onBlur={() => setEditing(null)}
                    />
                  </Box>
                </ListItem>
              ) : (
                <ListItem
                  key={c.id}
                  disablePadding
                  data-testid="assistant-history-item"
                  secondaryAction={
                    <Stack direction="row">
                      <Tooltip title={t('assistant.renameConversation')}>
                        <IconButton
                          size="small"
                          aria-label={t('assistant.renameConversation')}
                          onClick={() =>
                            setEditing({ id: c.id, title: c.title ?? '' })
                          }
                        >
                          <EditOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title={t('assistant.deleteConversation')}>
                        <IconButton
                          size="small"
                          aria-label={t('assistant.deleteConversation')}
                          onClick={() => setDeleting(c)}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </Stack>
                  }
                  sx={{ '& .MuiListItemButton-root': { pr: 10 } }}
                >
                  <ListItemButton
                    selected={c.id === currentId}
                    onClick={() => {
                      close();
                      if (c.id !== currentId) onOpen(c.id);
                    }}
                  >
                    <ListItemText
                      primary={c.title}
                      secondary={`${date(c.updatedAt)} · ${
                        c.projectTitle ?? t('assistant.historyOutsideProjects')
                      }`}
                      slotProps={{
                        primary: { noWrap: true, title: c.title ?? '' },
                        secondary: { noWrap: true },
                      }}
                    />
                  </ListItemButton>
                </ListItem>
              ),
            )}
          </List>
          {loading && (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 1 }}>
              <CircularProgress size={18} />
            </Box>
          )}
          {!loading && conversations.length < total && (
            <Box sx={{ px: 1, pb: 1 }}>
              <Button size="small" onClick={() => load(conversations.length)}>
                {t('assistant.historyMore')}
              </Button>
            </Box>
          )}
        </Box>
      </Popover>
      <Dialog open={deleting !== null} onClose={() => setDeleting(null)}>
        <DialogTitle>{t('assistant.deleteConversationTitle')}</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {t('assistant.deleteConversationText', {
              title: deleting?.title ?? '',
            })}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleting(null)}>
            {t('assistant.cancel')}
          </Button>
          <Button color="error" variant="contained" onClick={confirmDelete}>
            {t('assistant.deleteConversation')}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
