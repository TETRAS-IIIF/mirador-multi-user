/***********************************************************
 * File helpers of the manifest image service migration: JSON layout,
 * atomic writes and backups.
 **********************************************************/
import { createHash, randomBytes } from 'crypto';
import { constants, promises as fsp } from 'fs';
import { basename, dirname, join, resolve, sep } from 'path';

/** How a JSON file is laid out, to write it back the same way. */
export interface JsonStyle {
  indent: string | undefined;
  finalNewline: boolean;
  bom: boolean;
}

/** Layout of a JSON text: indentation (none when on one line), final newline. */
export function jsonStyle(text: string): JsonStyle {
  const bom = text.startsWith('﻿');
  const body = bom ? text.slice(1) : text;
  const indent = body.match(/^[{[][ \t]*\r?\n([ \t]+)\S/)?.[1];
  return { indent, finalNewline: /\n$/.test(body), bom };
}

/** Parses a JSON text, ignoring a leading byte order mark. */
export function parseJson(text: string): any {
  return JSON.parse(text.startsWith('﻿') ? text.slice(1) : text);
}

/** JSON text of a value, laid out as `style` says. */
export function formatJson(value: unknown, style: JsonStyle): string {
  const text = JSON.stringify(value, null, style.indent);
  return `${style.bom ? '﻿' : ''}${text}${style.finalNewline ? '\n' : ''}`;
}

export const sha256 = (data: Buffer | string) =>
  createHash('sha256').update(data).digest('hex');

/** Absolute path of `relative` inside `root`; throws when it leaves it. */
export function insideRoot(root: string, relative: string): string {
  const absoluteRoot = resolve(root);
  const absolute = resolve(absoluteRoot, relative);
  if (!absolute.startsWith(absoluteRoot + sep)) {
    throw new Error(`Path outside ${root}: ${relative}`);
  }
  return absolute;
}

export async function exists(path: string): Promise<boolean> {
  try {
    await fsp.access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Replaces a file atomically: the new content goes to a temporary file in
 * the same folder, then is renamed over the target. Keeps the file mode.
 */
export async function writeFileAtomic(
  path: string,
  data: string | Buffer,
): Promise<void> {
  const temporary = join(
    dirname(path),
    `.${basename(path)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`,
  );
  let mode: number | undefined;
  try {
    mode = (await fsp.stat(path)).mode & 0o7777;
  } catch {
    mode = undefined;
  }
  try {
    await fsp.writeFile(temporary, data, mode === undefined ? {} : { mode });
    if (mode !== undefined) await fsp.chmod(temporary, mode);
    await fsp.rename(temporary, path);
  } catch (error) {
    await fsp.rm(temporary, { force: true });
    throw error;
  }
}

/**
 * Copies `source` to `backup` unless a backup already exists: the first
 * backup holds the file as it was before any migration run.
 */
export async function backupOnce(source: string, backup: string) {
  await fsp.mkdir(dirname(backup), { recursive: true });
  try {
    await fsp.copyFile(source, backup, constants.COPYFILE_EXCL);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}

/** Every file below a folder, as paths relative to it. */
export async function listFiles(root: string, prefix = ''): Promise<string[]> {
  let entries: import('fs').Dirent[];
  try {
    entries = await fsp.readdir(join(root, prefix), { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const files: string[] = [];
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...(await listFiles(root, relative)));
    else if (entry.isFile()) files.push(relative);
  }
  return files.sort();
}
