import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

/** The file name the server gives, or a dated default. */
const fileName = (response: Response) =>
  /filename="([^"]+)"/.exec(
    response.headers.get('Content-Disposition') ?? '',
  )?.[1] ?? `mmu-export-${new Date().toISOString().slice(0, 10)}.zip`;

/**
 * Downloads the zip of everything the user owns. The whole file goes through
 * memory before the browser saves it.
 */
export const downloadMyData = async (): Promise<void> => {
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/users/me/export`,
    { headers: { Authorization: `Bearer ${storage.getToken()}` } },
  );
  throwIfNotOk(response, 'Exporting your data');
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName(response);
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    // Let the download start before the URL goes away.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
};
