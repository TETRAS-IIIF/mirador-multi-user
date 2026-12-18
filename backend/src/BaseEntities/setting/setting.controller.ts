import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SettingsService } from './setting.service';
import { SetSettingDto } from './dto/setSetting.dto';
import { AuthGuard } from '../../auth/auth.guard';
import { ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { Public } from '../../auth/public.decorator';

@ApiBearerAuth()
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @ApiOperation({
    summary: 'Settings the UI needs before login (public subset)',
  })
  @Public()
  @Get()
  async getSetting() {
    return await this.settingsService.getPublic();
  }

  @ApiOperation({ summary: 'Every setting and instance information (admin)' })
  @UseGuards(AuthGuard)
  @Get('admin')
  async getAdminSettings(@Req() request) {
    if (!(await this.settingsService.isAdmin(request.user.sub))) {
      throw new ForbiddenException('You are not allowed to do this');
    }
    return await this.settingsService.getAll();
  }

  @UseGuards(AuthGuard)
  @Post()
  async setSetting(@Body() body: SetSettingDto, @Req() request) {
    const isAdmin = await this.settingsService.isAdmin(request.user.sub);
    if (isAdmin) {
      await this.settingsService.set(body.key, body.value);
      return { message: 'Setting updated successfully' };
    } else {
      throw new ForbiddenException('You are not allowed to do this');
    }
  }

  @UseGuards(AuthGuard)
  @Get('logs')
  async getLogs(@Req() request) {
    const isAdmin = await this.settingsService.isAdmin(request.user.sub);
    if (isAdmin) {
      return this.settingsService.getLogs();
    } else {
      throw new ForbiddenException('You are not allowed to do this');
    }
  }
}
