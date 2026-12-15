import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ZipFile } from 'yazl';
import { promises as fs } from 'fs';
import { join } from 'path';
import { Writable } from 'stream';
import { User } from '../BaseEntities/users/entities/user.entity';
import { Project } from '../BaseEntities/project/entities/project.entity';
import { Manifest } from '../BaseEntities/manifest/entities/manifest.entity';
import { Media } from '../BaseEntities/media/entities/media.entity';
import { AnnotationPage } from '../BaseEntities/annotation-page/entities/annotation-page.entity';
import { Annotation } from '../BaseEntities/annotation/entities/annotation.entity';
import { Metadata } from '../BaseEntities/metadata/entities/metadata.entity';
import { MetadataFormat } from '../BaseEntities/metadata-format/entities/metadata-format.entity';
import { LinkUserGroup } from '../LinkModules/link-user-group/entities/link-user-group.entity';
import { ObjectTypes } from '../enum/ObjectTypes';
import { mediaOrigin } from '../enum/origins';
import { inUploadFolder } from '../utils/upload-folder';

const README = `Mirador Multi User: export of your data
==========================================

account.json            your account (no password) and the groups you belong to
metadata-formats.json   the metadata formats you created
projects/<id>-<title>/  each project you own:
  project.json            the project, with its Mirador workspace
  annotation-pages.json   its IIIF annotation pages
  annotations.json        its annotations, one row each (drafts included)
  metadata.json           its metadata
manifests/<id>-<title>/ each manifest you created:
  manifest.json           the manifest record (a linked manifest only has its URL)
  metadata.json           its metadata
  files/                  the stored files (manifest JSON...)
media/<id>-<title>/     each media you created (not those in the trash):
  media.json              the media record (a linked media only has its URL)
  metadata.json           its metadata
  files/                  the uploaded file and its thumbnail

Projects, manifests and media shared with you by others are not included:
they belong to their owners.
`;

/** "Ma Thèse : chapitre 1" → "ma-these-chapitre-1": safe in any zip tool. */
export function slug(title: string | null | undefined): string {
  const text = (title ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return text || 'untitled';
}

const json = (value: unknown) => JSON.stringify(value, null, 2);

/** Adds a text file to the zip. */
const add = (zip: ZipFile, content: string, entry: { name: string }) =>
  zip.addBuffer(Buffer.from(content, 'utf8'), entry.name);

/** A zip of everything a user owns, for "Export my data" (settings, Account). */
@Injectable()
export class DataExportService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  /** Writes the zip to `out`. Resolves once the archive is written. */
  async export(userId: number, out: Writable): Promise<void> {
    const zip = new ZipFile();
    const done = new Promise<void>((resolve, reject) => {
      zip.outputStream.on('error', reject);
      out.on('error', reject);
      out.on('close', resolve);
      out.on('finish', resolve);
    });
    zip.outputStream.pipe(out);
    try {
      await this.fill(zip, userId);
    } catch (error) {
      zip.outputStream.unpipe(out);
      throw error;
    }
    zip.end();
    await done;
  }

  private async fill(zip: ZipFile, userId: number) {
    add(zip, README, { name: 'README.txt' });

    const user = await this.db
      .getRepository(User)
      .findOneByOrFail({ id: userId });
    const memberships = await this.db.getRepository(LinkUserGroup).find({
      where: { user: { id: userId } },
      relations: { user_group: true },
    });
    add(
      zip,
      json({
        account: user,
        groups: memberships.map((link) => ({
          id: link.user_group?.id,
          title: link.user_group?.title,
          type: link.user_group?.type,
          rights: link.rights,
        })),
        exportedAt: new Date().toISOString(),
      }),
      { name: 'account.json' },
    );
    add(
      zip,
      json(
        await this.db
          .getRepository(MetadataFormat)
          .find({ where: { creatorId: userId } }),
      ),
      { name: 'metadata-formats.json' },
    );

    const metadataOf = async (objectType: ObjectTypes, objectId: number) =>
      this.db.getRepository(Metadata).find({
        where: { objectType, objectId },
        relations: { metadataFormat: true },
      });

    const projects = await this.db
      .getRepository(Project)
      .find({ where: { ownerId: userId }, order: { id: 'ASC' } });
    for (const project of projects) {
      const dir = `projects/${project.id}-${slug(project.title)}`;
      add(zip, json(project), { name: `${dir}/project.json` });
      add(
        zip,
        json(
          await this.db.getRepository(AnnotationPage).find({
            where: { projectId: project.id },
            order: { id: 'ASC' },
          }),
        ),
        { name: `${dir}/annotation-pages.json` },
      );
      add(
        zip,
        json(
          await this.db.getRepository(Annotation).find({
            where: { projectId: project.id },
            order: { id: 'ASC' },
          }),
        ),
        { name: `${dir}/annotations.json` },
      );
      add(zip, json(await metadataOf(ObjectTypes.PROJECT, project.id)), {
        name: `${dir}/metadata.json`,
      });
    }

    const manifests = await this.db
      .getRepository(Manifest)
      .find({ where: { idCreator: userId }, order: { id: 'ASC' } });
    for (const manifest of manifests) {
      const dir = `manifests/${manifest.id}-${slug(manifest.title)}`;
      add(zip, json(manifest), { name: `${dir}/manifest.json` });
      add(zip, json(await metadataOf(ObjectTypes.MANIFEST, manifest.id)), {
        name: `${dir}/metadata.json`,
      });
      await this.addFolder(zip, manifest.hash, `${dir}/files`);
    }

    const media = await this.db.getRepository(Media).find({
      where: { idCreator: userId },
      order: { id: 'ASC' },
    });
    for (const item of media) {
      const dir = `media/${item.id}-${slug(item.title)}`;
      add(zip, json(item), { name: `${dir}/media.json` });
      add(zip, json(await metadataOf(ObjectTypes.MEDIA, item.id)), {
        name: `${dir}/metadata.json`,
      });
      if (item.origin === mediaOrigin.UPLOAD) {
        await this.addFolder(zip, item.hash, `${dir}/files`);
      }
    }
  }

  /**
   * Regular files under `folder`, recursively. Symbolic links (to a file or
   * a folder) are skipped: they could point out of the upload folder.
   */
  private async addFiles(
    zip: ZipFile,
    folder: string,
    dest: string,
  ): Promise<void> {
    const entries = await fs
      .readdir(folder, { withFileTypes: true })
      .catch(() => []);
    for (const entry of entries) {
      const source = join(folder, entry.name);
      const name = `${dest}/${entry.name}`;
      if (entry.isDirectory()) {
        await this.addFiles(zip, source, name);
      } else if (entry.isFile()) {
        zip.addFile(source, name);
      }
    }
  }

  /** The files of an upload folder (`<UPLOAD_FOLDER>/<hash>`), if it exists. */
  private async addFolder(
    zip: ZipFile,
    hash: string | null | undefined,
    dest: string,
  ) {
    if (!hash) return;
    let folder: string;
    try {
      folder = inUploadFolder(hash);
    } catch {
      return; // A hash that would leave the upload folder: skipped.
    }
    await this.addFiles(zip, folder, dest);
  }
}
