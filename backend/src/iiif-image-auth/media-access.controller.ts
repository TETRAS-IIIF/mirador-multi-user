import {
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpException,
  NotFoundException,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiExcludeEndpoint,
  ApiOperation,
} from '@nestjs/swagger';
import { timingSafeEqual } from 'crypto';
import { Request } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { MediaAccessService } from './media-access.service';
import {
  createImageToken,
  IMAGE_TOKEN_TTL_SECONDS,
  imageTokenSecret,
} from './image-token';
import { Public } from '../auth/public.decorator';

/** Header carrying the secret shared by Cantaloupe and the backend. */
export const INTERNAL_SECRET_HEADER = 'x-mmu-internal-secret';
/** Header carrying the caller's image token, forwarded by Cantaloupe. */
export const IMAGE_TOKEN_HEADER = 'x-mmu-image-token';

const internalSecret = () =>
  (process.env.IIIF_IMAGE_INTERNAL_SECRET ?? '').trim();

const sameSecret = (given: string | undefined, expected: string) => {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

/**
 * Called by the Cantaloupe delegate script (cantaloupe/delegates.rb) on the
 * internal Docker network, never by browsers. Disabled (404) unless
 * IIIF_IMAGE_INTERNAL_SECRET is set; a request that went through a reverse
 * proxy (it carries X-Forwarded-For) is refused with 404 too, so the route
 * is not reachable from the public backend URL.
 */
@Controller('internal')
export class MediaAccessController {
  constructor(private readonly mediaAccessService: MediaAccessService) {}

  @ApiExcludeEndpoint()
  @Public()
  @Get('media-access')
  @HttpCode(200)
  async mediaAccess(
    @Query('id') identifier: string,
    @Headers(INTERNAL_SECRET_HEADER) secret: string | undefined,
    @Headers(IMAGE_TOKEN_HEADER) token: string | undefined,
    @Headers('x-forwarded-for') forwardedFor: string | undefined,
  ) {
    const expected = internalSecret();
    if (!expected || forwardedFor !== undefined) {
      throw new NotFoundException();
    }
    if (!sameSecret(secret, expected)) {
      throw new ForbiddenException('Bad internal secret');
    }
    const decision = await this.mediaAccessService.decide(identifier, token);
    if (decision.status !== 200) {
      throw new HttpException(decision.reason, decision.status);
    }
    return { allowed: true, reason: decision.reason };
  }
}

/** Gives logged-in users a token for the IIIF Image server. */
@ApiBearerAuth()
@Controller('media')
export class ImageTokenController {
  @ApiOperation({
    summary:
      'Short-lived token to pass to the IIIF Image server (?token= or Authorization: Bearer) when IIIF_IMAGE_AUTH=on',
  })
  @UseGuards(AuthGuard)
  @Get('image-token')
  imageToken(@Req() request: Request & { user: { sub: number } }) {
    const secret = imageTokenSecret();
    if (!secret) {
      throw new NotFoundException('Image tokens are not enabled');
    }
    const { token, expiresAt } = createImageToken(request.user.sub, secret);
    return { token, expiresAt, expiresIn: IMAGE_TOKEN_TTL_SECONDS };
  }
}
