// File and Directory Entries API, used to read folders dropped in the page.
// Typed locally: the DOM lib types do not cover the reader callbacks we use.
type Entry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (success: (file: File) => void, error: (err: unknown) => void) => void;
  createReader?: () => {
    readEntries: (
      success: (entries: Entry[]) => void,
      error: (err: unknown) => void,
    ) => void;
  };
};

const readFile = (entry: Entry) =>
  new Promise<File>((resolve, reject) => entry.file!(resolve, reject));

/**
 * The dropped folder each file came from. Files read from a dropped folder
 * have no `webkitRelativePath`, unlike files picked with the folder input.
 */
const droppedFolders = new WeakMap<File, string>();

/**
 * The name of the folder a file was uploaded from (the folder picked or
 * dropped, not its subfolders), or null for a single file.
 */
export const folderNameOf = (file: File): string | null => {
  const relative = file.webkitRelativePath;
  if (relative && relative.includes('/')) return relative.split('/')[0];
  return droppedFolders.get(file) ?? null;
};

const readAllEntries = async (directory: Entry) => {
  const reader = directory.createReader!();
  const entries: Entry[] = [];
  // readEntries returns the content in batches: call it until it is empty.
  for (;;) {
    const batch = await new Promise<Entry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (batch.length === 0) return entries;
    entries.push(...batch);
  }
};

const collectFromEntry = async (
  entry: Entry,
  topFolder: string | null = null,
): Promise<File[]> => {
  if (entry.isFile) {
    // A file the browser cannot read is skipped, not fatal for the drop.
    return readFile(entry).then(
      (file) => {
        if (topFolder) droppedFolders.set(file, topFolder);
        return [file];
      },
      () => [],
    );
  }
  if (!entry.isDirectory) return [];
  // Hidden folders (".git"...) are skipped as a whole.
  if (entry.name.startsWith('.')) return [];
  const children = await readAllEntries(entry);
  const nested = await Promise.all(
    children.map((child) => collectFromEntry(child, topFolder ?? entry.name)),
  );
  return nested.flat();
};

/** True when the drag carries files or folders from the computer. */
export const isFileDrag = (dataTransfer: DataTransfer | null) =>
  !!dataTransfer && Array.from(dataTransfer.types).includes('Files');

/**
 * Returns every file of a drop, walking dropped folders and their subfolders.
 * Must be called synchronously from the drop handler: the browser empties the
 * DataTransfer once the event handler returns.
 */
export const collectDroppedFiles = (
  dataTransfer: DataTransfer,
): Promise<File[]> => {
  const items = Array.from(dataTransfer.items ?? []);
  const entries = items
    .filter((item) => item.kind === 'file')
    .map(
      (item) => (item.webkitGetAsEntry?.() as unknown as Entry | null) ?? null,
    );

  if (entries.length === 0 || entries.some((entry) => entry === null)) {
    // No entry support: plain files only.
    return Promise.resolve(Array.from(dataTransfer.files));
  }
  return Promise.all((entries as Entry[]).map((e) => collectFromEntry(e))).then(
    (files) => files.flat(),
  );
};
