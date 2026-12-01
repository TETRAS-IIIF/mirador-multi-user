import { Allow } from 'class-validator';

export class CreateLinkMetadataFormatGroupDto {
  @Allow()
  title: string;

  /** Metadata format definition, stored as sent. */
  @Allow()
  metadata: any;

  @Allow()
  creatorId: number;
}
