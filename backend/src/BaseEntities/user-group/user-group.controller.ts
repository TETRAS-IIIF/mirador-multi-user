import { Controller } from '@nestjs/common';
import { UserGroupService } from './user-group.service';
import { ApiBearerAuth } from '@nestjs/swagger';
import { ApiTokenAccess } from '../../api-token/api-token.decorators';

@ApiBearerAuth()
@ApiTokenAccess()
@Controller('user-group')
export class UserGroupController {
  constructor(private readonly userGroupService: UserGroupService) {}
}
