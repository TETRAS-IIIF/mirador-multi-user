import { Controller, Get, Param, Req, UseGuards } from '@nestjs/common';
import { MediaService } from './media.service';
import { AuthGuard } from '../../auth/auth.guard';
import { ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { LinkUserGroupService } from '../../LinkModules/link-user-group/link-user-group.service';
import { assertGroupRight } from '../../utils/group-rights';
import { ApiTokenAccess } from '../../api-token/api-token.decorators';

@ApiBearerAuth()
@ApiTokenAccess()
@Controller('media')
export class MediaController {
  constructor(
    private readonly mediaService: MediaService,
    private readonly linkUserGroupService: LinkUserGroupService,
  ) {}

  @ApiOperation({ summary: 'Find a media by hist title for a specific group' })
  @UseGuards(AuthGuard)
  @Get('/search/:UserGroupId/:partialString')
  async lookingForMedia(
    @Param('UserGroupId') userGroupId: number,
    @Param('partialString') partialString: string,
    @Req() request,
  ) {
    await assertGroupRight(
      this.linkUserGroupService,
      request.user.sub,
      userGroupId,
    );
    return this.mediaService.findMediasByPartialStringAndUserGroup(
      partialString,
      userGroupId,
    );
  }
}
