import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '../auth/auth.guard';
import { ForbidImpersonationGuard } from '../auth/forbid-impersonation.guard';
import { PlansService } from '../plans/plans.service';
import { ApiTokenService } from './api-token.service';
import { CreateApiTokenDto } from './dto/create-api-token.dto';

/**
 * The user's personal access tokens. Reserved to a logged-in session: no
 * `@ApiTokenAccess()`, so a token cannot create or list tokens.
 */
@ApiTags('api-tokens')
@Controller('api-tokens')
export class ApiTokenController {
  constructor(
    private readonly apiTokens: ApiTokenService,
    private readonly plans: PlansService,
  ) {}

  @ApiOperation({
    summary: "List the caller's API tokens (never the tokens themselves)",
  })
  @UseGuards(AuthGuard)
  @Get()
  list(@Req() request) {
    return this.apiTokens.list(request.user.sub);
  }

  @ApiOperation({
    summary: 'Create an API token; the token is in this answer only',
  })
  @ApiOkResponse({ description: '{ token, apiToken }' })
  @UseGuards(AuthGuard, ForbidImpersonationGuard)
  @Post()
  async create(@Body() dto: CreateApiTokenDto, @Req() request) {
    await this.plans.assertCanCreateApiToken(request.user.sub);
    return this.apiTokens.create(request.user.sub, dto);
  }

  @ApiOperation({ summary: 'Revoke every API token of the caller' })
  @UseGuards(AuthGuard, ForbidImpersonationGuard)
  @Delete()
  async revokeAll(@Req() request) {
    return { revoked: await this.apiTokens.revokeAll(request.user.sub) };
  }

  @ApiOperation({ summary: 'Revoke one API token of the caller' })
  @UseGuards(AuthGuard, ForbidImpersonationGuard)
  @HttpCode(204)
  @Delete(':id')
  async revoke(@Param('id', ParseIntPipe) id: number, @Req() request) {
    await this.apiTokens.revoke(request.user.sub, id);
  }
}
