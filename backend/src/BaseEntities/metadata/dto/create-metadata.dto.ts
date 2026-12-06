import { Allow } from 'class-validator';
import { ObjectTypes } from '../../../enum/ObjectTypes';

export class CreateMetadataDto {
  @Allow()
  objectTypes: ObjectTypes;

  @Allow()
  objectId: number;

  @Allow()
  metadataFormatTitle: string;

  /** Free metadata values, stored as sent. */
  @Allow()
  metadata: any;

  @Allow()
  ownerId: number;
}
