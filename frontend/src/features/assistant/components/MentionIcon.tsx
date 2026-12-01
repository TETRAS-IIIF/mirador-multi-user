import DescriptionIcon from '@mui/icons-material/Description';
import ImageIcon from '@mui/icons-material/Image';
import CommentIcon from '@mui/icons-material/Comment';
import PermMediaIcon from '@mui/icons-material/PermMedia';
import FolderIcon from '@mui/icons-material/Folder';
import ListAltIcon from '@mui/icons-material/ListAlt';
import type { MentionKind } from '../mentions.ts';

const ICONS = {
  manifest: DescriptionIcon,
  canvas: ImageIcon,
  annotation: CommentIcon,
  media: PermMediaIcon,
  project: FolderIcon,
  metadataFormat: ListAltIcon,
} satisfies Record<MentionKind, unknown>;

/** Icon of a kind of MMU element, in mention chips and the @ picker. */
export function MentionIcon({ kind }: { kind: MentionKind }) {
  const Icon = ICONS[kind];
  return <Icon fontSize="small" />;
}
