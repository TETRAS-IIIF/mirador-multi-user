import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { PublishPolicyService } from '../publish-policy/publish-policy.service';
import { ExploreService } from './explore.service';
import { parseExploreQuery } from './explore-query';
import {
  SnapshotCardService,
  THUMBNAIL_SOURCE_MAX_BYTES,
} from './snapshot-card.service';
import { UpdateSnapshotCardDto } from './dto/update-snapshot-card.dto';
import { SetSnapshotListingDto } from './dto/set-snapshot-listing.dto';
import { SnapshotThumbnailUrlDto } from './dto/snapshot-thumbnail-url.dto';
import { Public } from '../auth/public.decorator';

const MINUTE = 60_000;

/**
 * Explore (root_repo_claude#37): the public listing of published snapshots,
 * and the routes their owners use to edit a snapshot's card, list it and
 * set its thumbnail. The snapshot itself and its public thumbnail are
 * served by SnapshotPublicController (`/snapshots/:hash`).
 */
@Controller('explore')
export class ExploreController {
  constructor(
    private readonly exploreService: ExploreService,
    private readonly cardService: SnapshotCardService,
    private readonly publishPolicy: PublishPolicyService,
  ) {}

  @ApiOperation({
    summary: 'Published snapshots listed in Explore (public, paged)',
  })
  @Throttle({ default: { limit: 60, ttl: MINUTE } })
  @Header('Cache-Control', 'public, max-age=60')
  @Public()
  @Get()
  async list(@Query() query: Record<string, unknown>) {
    // 404, like every hidden public resource, while Explore is off.
    if (!(await this.publishPolicy.isExploreEnabled())) {
      throw new NotFoundException();
    }
    return this.exploreService.list(parseExploreQuery(query));
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: "Read a snapshot's Explore card (owner)" })
  @UseGuards(AuthGuard)
  @Get('snapshots/:snapshotId/card')
  getCard(@Param('snapshotId') snapshotId: string, @Req() req) {
    return this.cardService.getCard(req.user.sub, snapshotId);
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: "Edit a snapshot's Explore card (owner)" })
  @UseGuards(AuthGuard)
  @Patch('snapshots/:snapshotId/card')
  updateCard(
    @Param('snapshotId') snapshotId: string,
    @Body() dto: UpdateSnapshotCardDto,
    @Req() req,
  ) {
    return this.cardService.updateCard(req.user.sub, snapshotId, dto);
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: 'List a snapshot in Explore, or not (owner)' })
  @UseGuards(AuthGuard)
  @Put('snapshots/:snapshotId/listing')
  setListing(
    @Param('snapshotId') snapshotId: string,
    @Body() dto: SetSnapshotListingDto,
    @Req() req,
  ) {
    return this.cardService.setListing(req.user.sub, snapshotId, dto);
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: "Upload a snapshot's thumbnail (owner)" })
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 20, ttl: MINUTE } })
  @Post('snapshots/:snapshotId/thumbnail')
  @HttpCode(200)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: THUMBNAIL_SOURCE_MAX_BYTES, files: 1 },
      fileFilter: (req, file, callback) => {
        if (/^image\//.test(file.mimetype ?? '')) return callback(null, true);
        callback(new BadRequestException('Only images are accepted'), false);
      },
    }),
  )
  setThumbnailFromFile(
    @Param('snapshotId') snapshotId: string,
    @UploadedFile() file: { buffer?: Buffer } | undefined,
    @Req() req,
  ) {
    return this.cardService.setThumbnailFromFile(
      req.user.sub,
      snapshotId,
      file,
    );
  }

  @ApiBearerAuth()
  @ApiOperation({
    summary: "Set a snapshot's thumbnail from one of its project's images",
  })
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 20, ttl: MINUTE } })
  @Post('snapshots/:snapshotId/thumbnail/url')
  @HttpCode(200)
  setThumbnailFromUrl(
    @Param('snapshotId') snapshotId: string,
    @Body() dto: SnapshotThumbnailUrlDto,
    @Req() req,
  ) {
    return this.cardService.setThumbnailFromUrl(
      req.user.sub,
      snapshotId,
      dto.url,
    );
  }

  @ApiBearerAuth()
  @ApiOperation({ summary: "Preview a snapshot's thumbnail (owner)" })
  @UseGuards(AuthGuard)
  @Get('snapshots/:snapshotId/thumbnail')
  async getThumbnail(
    @Param('snapshotId') snapshotId: string,
    @Req() req,
    @Res() res: Response,
  ) {
    const image = await this.cardService.getThumbnail(req.user.sub, snapshotId);
    res
      .set({
        'Content-Type': 'image/webp',
        'Cache-Control': 'private, max-age=60',
      })
      .send(image);
  }
}
