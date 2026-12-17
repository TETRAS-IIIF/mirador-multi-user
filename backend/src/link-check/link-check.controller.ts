import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard } from '../auth/auth.guard';
import { SettingsService } from '../BaseEntities/setting/setting.service';
import { CustomLogger } from '../utils/Logger/CustomLogger.service';
import { LinkCheckService } from './link-check.service';
import { LinkResource } from './link-check.types';
import { LinkCheckPreferencesDto } from './dto/link-check-preferences.dto';
import { CheckUrlDto } from './dto/check-url.dto';

/**
 * Broken link detection of linked manifests and media. Login sessions only:
 * personal access tokens are refused (no `@ApiTokenAccess()`).
 */
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('link-check')
export class LinkCheckController {
  private readonly logger = new CustomLogger();

  constructor(
    private readonly linkCheck: LinkCheckService,
    private readonly settingsService: SettingsService,
  ) {}

  private async assertAdmin(request): Promise<void> {
    if (!(await this.settingsService.isAdmin(Number(request.user.sub)))) {
      throw new ForbiddenException('Only administrators can do this');
    }
  }

  @ApiOperation({
    summary: 'Broken links among the manifests and media you can read, by id',
  })
  @Get('problems')
  problems(@Req() request) {
    return this.linkCheck.problemsFor(Number(request.user.sub));
  }

  @ApiOperation({ summary: 'Check the link of a manifest you can read, now' })
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @Post('manifest/:id/check')
  checkManifest(@Param('id', ParseIntPipe) id: number, @Req() request) {
    return this.linkCheck.checkNow(
      LinkResource.MANIFEST,
      id,
      Number(request.user.sub),
    );
  }

  @ApiOperation({
    summary:
      'Check the linked manifest you can read at this URL, now (Mirador could not load it)',
  })
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @Post('manifest/check-url')
  checkManifestUrl(@Body() body: CheckUrlDto, @Req() request) {
    return this.linkCheck.checkManifestUrl(body.url, Number(request.user.sub));
  }

  @ApiOperation({ summary: 'Check the link of a media you can read, now' })
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @Post('media/:id/check')
  checkMedia(@Param('id', ParseIntPipe) id: number, @Req() request) {
    return this.linkCheck.checkNow(
      LinkResource.MEDIA,
      id,
      Number(request.user.sub),
    );
  }

  @ApiOperation({ summary: 'Your broken link mail setting' })
  @Get('preferences')
  getPreferences(@Req() request) {
    return this.linkCheck.getPreferences(Number(request.user.sub));
  }

  @ApiOperation({ summary: 'Turn broken link mails on or off' })
  @Put('preferences')
  setPreferences(@Body() body: LinkCheckPreferencesDto, @Req() request) {
    return this.linkCheck.setPreferences(
      Number(request.user.sub),
      body.linkCheckMails,
    );
  }

  @ApiOperation({
    summary: 'Admin: one page of links that are suspect or broken',
  })
  @Get('admin')
  async adminList(@Query() query: Record<string, unknown>, @Req() request) {
    await this.assertAdmin(request);
    return this.linkCheck.adminList(query);
  }

  @ApiOperation({
    summary: 'Admin: start a full check now (answers at once)',
  })
  @HttpCode(202)
  @Post('admin/run')
  async run(@Req() request) {
    await this.assertAdmin(request);
    const alreadyRunning = this.linkCheck.isRunning();
    this.linkCheck.runAll().catch((error) => {
      this.logger.error(
        `Link check run failed: ${error?.message}`,
        error?.stack ?? '',
      );
    });
    return { started: !alreadyRunning, running: true };
  }
}
