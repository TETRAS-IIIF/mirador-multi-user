import { Box, Link, Typography } from '@mui/material';
import { AnnotationSource, sourceLabel, webUrl } from '../sources';

interface SourceLinksProps {
  title: string;
  sources: AnnotationSource[];
  testId?: string;
}

/** Titled list of web pages, each opening in a new tab. */
export const SourceLinks = ({ title, sources, testId }: SourceLinksProps) => {
  const links = sources.filter((s) => webUrl(s.url));
  if (links.length === 0) return null;
  return (
    <Box data-testid={testId} sx={{ mb: 1 }}>
      <Typography variant="overline" color="text.secondary" component="p">
        {title}
      </Typography>
      <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
        {links.map((source) => (
          <li key={source.url}>
            <Link
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              title={source.url}
              variant="body2"
              sx={{ wordBreak: 'break-word' }}
            >
              {sourceLabel(source)}
            </Link>
          </li>
        ))}
      </Box>
    </Box>
  );
};
