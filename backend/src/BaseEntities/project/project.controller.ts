import { Controller } from '@nestjs/common';
import { ProjectService } from './project.service';
import { ApiBearerAuth } from '@nestjs/swagger';
import { ApiTokenAccess } from '../../api-token/api-token.decorators';

@ApiBearerAuth()
@ApiTokenAccess()
@Controller('project')
export class ProjectController {
  constructor(private readonly projectService: ProjectService) {}
}
