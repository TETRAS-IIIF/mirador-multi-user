import { ApiProperty } from '@nestjs/swagger';
import { Allow } from 'class-validator';

export class CreateSnapshotDto {
  @ApiProperty()
  @Allow()
  title: string;

  /** Set by the server; a value sent by the client is dropped. */
  @ApiProperty()
  hash: string;

  /** Set by the server; a value sent by the client is dropped. */
  @ApiProperty()
  creator?: string;

  /** Set by the server from the token; a value sent by the client is dropped. */
  @ApiProperty()
  creatorId?: number;

  @ApiProperty()
  @Allow()
  projectId: number;
}
