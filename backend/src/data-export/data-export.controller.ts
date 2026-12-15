import {
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces } from '@nestjs/swagger';
import { Response } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { DataExportService } from './data-export.service';
import { CustomLogger } from '../utils/Logger/CustomLogger.service';

/** Login sessions only: not opened to API tokens. */
@ApiBearerAuth()
@Controller('users/me')
export class DataExportController {
  private readonly logger = new CustomLogger();
  /** Users whose export is being written: one at a time per user. */
  private readonly running = new Set<number>();

  constructor(private readonly exporter: DataExportService) {}

  @ApiOperation({
    summary:
      'A zip of everything you own: account, projects (workspaces, annotations), manifests and media with their files, metadata',
  })
  @ApiProduces('application/zip')
  @UseGuards(AuthGuard)
  @Get('export')
  async export(@Req() request, @Res() res: Response) {
    const userId = Number(request.user.sub);
    if (this.running.has(userId)) {
      throw new HttpException(
        'An export of your data is already being prepared.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.running.add(userId);
    const day = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="mmu-export-${day}.zip"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    try {
      await this.exporter.export(userId, res);
    } catch (error) {
      this.logger.error(
        `Data export failed for user ${userId}`,
        error?.stack ?? String(error),
      );
      // Headers are sent: the only way to tell the client is to cut the
      // download, which leaves an incomplete zip it cannot open.
      if (!res.headersSent) {
        res.status(500).json({ message: 'The export failed.' });
      } else {
        res.destroy();
      }
    } finally {
      this.running.delete(userId);
    }
  }
}
