import {
  Body,
  Controller,
  Get,
  Logger,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { MetadataService } from './metadata.service';
import { CreateMetadataDto } from './dto/create-metadata.dto';
import { AuthGuard } from '../../auth/auth.guard';
import { ApiOperation } from '@nestjs/swagger';
import { ObjectTypes } from '../../enum/ObjectTypes';
import { ActionType } from '../../enum/actions';
import { MetadataAccessService } from './metadata-access.service';
import { isAssistantRequest } from '../annotation/annotation.utils';
import { ApiTokenAccess } from '../../api-token/api-token.decorators';

@ApiTokenAccess()
@Controller('metadata')
export class MetadataController {
  private readonly logger = new Logger(MetadataController.name);

  constructor(
    private readonly metadataService: MetadataService,
    private readonly access: MetadataAccessService,
  ) {}

  @ApiOperation({ summary: 'InitMetadataForObject' })
  @UseGuards(AuthGuard)
  @Post()
  async create(@Body() createMetadataDto: CreateMetadataDto, @Req() request) {
    const userId = request.user.sub;
    await this.access.check(
      ActionType.UPDATE,
      userId,
      createMetadataDto.objectTypes,
      createMetadataDto.objectId,
    );
    const assistant = isAssistantRequest(request);
    const result = await this.metadataService.create(createMetadataDto, {
      // The assistant may only use the terms of the format.
      strictTerms: assistant,
    });
    if (assistant) {
      this.logger.log(
        `Assistant saved ${createMetadataDto.metadataFormatTitle} metadata of ${createMetadataDto.objectTypes} ${createMetadataDto.objectId}, approved by user ${userId}`,
      );
    }
    return result;
  }

  @ApiOperation({ summary: 'GetMetadataForObject' })
  @UseGuards(AuthGuard)
  @Get('/:objectType/:objectId')
  async getMetadataForObject(
    @Param('objectType') objectType: ObjectTypes,
    @Param('objectId') objectId: number,
    @Req() request,
  ) {
    await this.access.check(
      ActionType.READ,
      request.user.sub,
      objectType,
      objectId,
    );
    return await this.metadataService.getMetadataForObjectId(
      objectType,
      objectId,
    );
  }
}
