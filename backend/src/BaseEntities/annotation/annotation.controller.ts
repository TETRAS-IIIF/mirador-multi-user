import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  forwardRef,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import { AuthGuard } from '../../auth/auth.guard';
import { LinkGroupProjectService } from '../../LinkModules/link-group-project/link-group-project.service';
import {
  assertProjectRight,
  READ_RIGHTS,
  WRITE_RIGHTS,
} from '../../utils/project-rights';
import { AnnotationService, Caller } from './annotation.service';
import {
  AnnotationFilterDto,
  CreateAnnotationDto,
  ReviewActionsDto,
  UnacceptAnnotationDto,
  UpdateAnnotationDto,
} from './dto/annotation.dto';
import {
  AnnotationOrigin,
  AnnotationStatus,
} from './entities/annotation.entity';
import { isAssistantRequest } from './annotation.utils';
import { RejectionReason } from './entities/annotation-rejection.entity';
import {
  AnnotationSearchScope,
  parseSearchQuery,
} from './dto/annotation-search.dto';
import { ApiTokenAccess } from '../../api-token/api-token.decorators';

export const callerFrom = (request: any): Caller => ({
  id: request.user.sub,
  name: request.user.user,
  assistant: isAssistantRequest(request),
});

/** Pages one `page-versions` call may ask for (the visible canvases). */
export const MAX_VERSION_PAGES = 50;

/** Builds a filter from query params; 400 on unknown values. */
export function parseFilter(query: Record<string, any>): AnnotationFilterDto {
  const projectId = Number(query.projectId);
  if (!Number.isInteger(projectId)) {
    throw new BadRequestException('projectId is required');
  }
  const filter: AnnotationFilterDto = { projectId };
  if (query.annotationPageId) {
    filter.annotationPageId = String(query.annotationPageId);
  }
  if (query.status) {
    if (!Object.values(AnnotationStatus).includes(query.status)) {
      throw new BadRequestException(`Unknown status ${query.status}`);
    }
    filter.status = query.status;
  }
  if (query.origin) {
    if (!Object.values(AnnotationOrigin).includes(query.origin)) {
      throw new BadRequestException(`Unknown origin ${query.origin}`);
    }
    filter.origin = query.origin;
  }
  if (query.batchId !== undefined && query.batchId !== '') {
    const batchId = Number(query.batchId);
    if (!Number.isInteger(batchId)) {
      throw new BadRequestException('batchId must be an integer');
    }
    filter.batchId = batchId;
  }
  return filter;
}

/** Projects the user can read, and those where they can see drafts. */
export async function searchScopeFor(
  links: LinkGroupProjectService,
  userId: number,
): Promise<AnnotationSearchScope> {
  const projects: { id: number; rights: string }[] =
    (await links.findAllUserProjects(userId)) ?? [];
  const readable: number[] = [];
  const writable: number[] = [];
  for (const project of projects) {
    if (!READ_RIGHTS.includes(project.rights as any)) continue;
    readable.push(Number(project.id));
    if (WRITE_RIGHTS.includes(project.rights as any)) {
      writable.push(Number(project.id));
    }
  }
  return { readable, writable };
}

/**
 * Per-annotation routes. Reading published annotations needs read rights on
 * the project; drafts and every write need editor or admin rights.
 */
@ApiTokenAccess()
@Controller('annotation')
@UseGuards(AuthGuard)
export class AnnotationController {
  constructor(
    private readonly annotationService: AnnotationService,
    @Inject(forwardRef(() => LinkGroupProjectService))
    private readonly links: LinkGroupProjectService,
  ) {}

  private async assertRead(request: any, filter: AnnotationFilterDto) {
    const rights =
      filter.status === AnnotationStatus.PUBLISHED ? READ_RIGHTS : WRITE_RIGHTS;
    await assertProjectRight(
      this.links,
      request.user.sub,
      filter.projectId,
      rights,
    );
  }

  @ApiOperation({
    summary:
      'Search annotations across the projects of the user (annotations page): filters, sort and pages in query; drafts only where the user can write',
  })
  @Get('search')
  async search(@Query() query: Record<string, any>, @Req() request) {
    const dto = parseSearchQuery(query);
    return this.annotationService.search(
      await searchScopeFor(this.links, request.user.sub),
      dto,
    );
  }

  @ApiOperation({
    summary: 'Values offered by the annotations page filters',
  })
  @Get('search/facets')
  async searchFacets(@Req() request) {
    return this.annotationService.searchFacets(
      await searchScopeFor(this.links, request.user.sub),
    );
  }

  @ApiOperation({
    summary:
      'Quality of the assistant per model on the projects where the user can write: accepted, edited, waiting, rejected and why',
  })
  @Get('review-stats')
  async reviewStats(@Req() request) {
    const { writable } = await searchScopeFor(this.links, request.user.sub);
    return this.annotationService.reviewStats(writable);
  }

  @ApiOperation({ summary: 'List annotations of a project (filters in query)' })
  @Get()
  async list(@Query() query: Record<string, any>, @Req() request) {
    const filter = parseFilter(query);
    await this.assertRead(request, filter);
    return this.annotationService.list(filter);
  }

  @ApiOperation({ summary: 'Count annotations (e.g. drafts to review)' })
  @Get('count')
  async count(@Query() query: Record<string, any>, @Req() request) {
    const filter = parseFilter(query);
    await this.assertRead(request, filter);
    if (query.groupBy === 'page') {
      return this.annotationService.countByPage(filter);
    }
    return this.annotationService.count(filter);
  }

  @ApiOperation({
    summary:
      'A version token per annotation page (repeat annotationPageId, at most 50): it changes whenever the page served by /annotation-page changes. drafts=true counts drafts too (editors only, ignored for readers)',
  })
  @Get('page-versions')
  async pageVersions(@Query() query: Record<string, any>, @Req() request) {
    const projectId = Number(query.projectId);
    if (!Number.isInteger(projectId)) {
      throw new BadRequestException('projectId is required');
    }
    const raw: unknown = query.annotationPageId;
    const values = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
    if (values.some((v) => typeof v !== 'string' || v.length === 0)) {
      throw new BadRequestException('annotationPageId must be a string');
    }
    const pageIds = [...new Set(values as string[])];
    if (pageIds.length > MAX_VERSION_PAGES) {
      throw new BadRequestException(
        `At most ${MAX_VERSION_PAGES} annotationPageId`,
      );
    }
    const right = await assertProjectRight(
      this.links,
      request.user.sub,
      projectId,
      READ_RIGHTS,
    );
    const drafts = query.drafts === 'true' && WRITE_RIGHTS.includes(right);
    return this.annotationService.pageVersions(projectId, pageIds, drafts);
  }

  @ApiOperation({ summary: 'Create one annotation' })
  @Post()
  async create(@Body() dto: CreateAnnotationDto, @Req() request) {
    await assertProjectRight(
      this.links,
      request.user.sub,
      dto.projectId,
      WRITE_RIGHTS,
    );
    return this.annotationService.create(dto, callerFrom(request));
  }

  @ApiOperation({ summary: 'Accept drafts in bulk (filters in query)' })
  @Post('accept')
  async bulkAccept(@Query() query: Record<string, any>, @Req() request) {
    const filter = parseFilter(query);
    await assertProjectRight(
      this.links,
      request.user.sub,
      filter.projectId,
      WRITE_RIGHTS,
    );
    return this.annotationService.bulkAccept(filter, callerFrom(request));
  }

  @ApiOperation({
    summary:
      'Accept, unaccept, reject, delete or restore a list of annotations of one project; one result per id (ok, or the HTTP status and message of its failure)',
  })
  @Post('review-actions')
  @HttpCode(200)
  async reviewActions(@Body() dto: ReviewActionsDto, @Req() request) {
    await assertProjectRight(
      this.links,
      request.user.sub,
      dto.projectId,
      WRITE_RIGHTS,
    );
    const results = await this.annotationService.reviewActions(
      Number(dto.projectId),
      dto.action,
      dto.ids,
      callerFrom(request),
      {
        reason: dto.reason,
        comment: dto.comment?.trim(),
        expectedVersions: dto.expectedVersions,
      },
    );
    return { results };
  }

  @ApiOperation({ summary: 'Delete annotations in bulk (filters in query)' })
  @Delete()
  async bulkDelete(@Query() query: Record<string, any>, @Req() request) {
    const filter = parseFilter(query);
    await assertProjectRight(
      this.links,
      request.user.sub,
      filter.projectId,
      WRITE_RIGHTS,
    );
    return this.annotationService.bulkDelete(filter, callerFrom(request));
  }

  @ApiOperation({
    summary:
      "The assistant's version of an annotation a person changed (null when unchanged), and the current one",
  })
  @Get(':projectId/:annotationId/original')
  async original(
    @Param('projectId') projectId: string,
    @Param('annotationId') annotationId: string,
    @Req() request,
  ) {
    const right = await assertProjectRight(
      this.links,
      request.user.sub,
      Number(projectId),
      READ_RIGHTS,
    );
    const result = await this.annotationService.getOriginal(
      Number(projectId),
      annotationId,
    );
    if (
      result.status === AnnotationStatus.DRAFT &&
      !WRITE_RIGHTS.includes(right)
    ) {
      // Readers never see drafts, not even their existence.
      throw new NotFoundException(`Annotation ${annotationId} not found`);
    }
    return { original: result.original, current: result.current };
  }

  @ApiOperation({ summary: 'Get one annotation' })
  @Get(':projectId/:annotationId')
  async findOne(
    @Param('projectId') projectId: string,
    @Param('annotationId') annotationId: string,
    @Req() request,
  ) {
    const right = await assertProjectRight(
      this.links,
      request.user.sub,
      Number(projectId),
      READ_RIGHTS,
    );
    const row = await this.annotationService.getOne(
      Number(projectId),
      annotationId,
    );
    if (
      row.status === AnnotationStatus.DRAFT &&
      !WRITE_RIGHTS.includes(right)
    ) {
      // Readers never see drafts, not even their existence.
      throw new NotFoundException(`Annotation ${annotationId} not found`);
    }
    return row;
  }

  @ApiOperation({
    summary: 'Update one annotation; status=published accepts a draft',
  })
  @Patch(':projectId/:annotationId')
  async update(
    @Param('projectId') projectId: string,
    @Param('annotationId') annotationId: string,
    @Body() dto: UpdateAnnotationDto,
    @Req() request,
  ) {
    await assertProjectRight(
      this.links,
      request.user.sub,
      Number(projectId),
      WRITE_RIGHTS,
    );
    return this.annotationService.update(
      Number(projectId),
      annotationId,
      dto,
      callerFrom(request),
    );
  }

  @ApiOperation({ summary: 'Accept one draft' })
  @Post(':projectId/:annotationId/accept')
  async accept(
    @Param('projectId') projectId: string,
    @Param('annotationId') annotationId: string,
    @Req() request,
  ) {
    await assertProjectRight(
      this.links,
      request.user.sub,
      Number(projectId),
      WRITE_RIGHTS,
    );
    return this.annotationService.accept(
      Number(projectId),
      annotationId,
      callerFrom(request),
    );
  }

  @ApiOperation({
    summary:
      'Undo an accept: the accepted draft goes back to draft (409 if it changed since expectedVersion)',
  })
  @Post(':projectId/:annotationId/unaccept')
  @HttpCode(200)
  async unaccept(
    @Param('projectId') projectId: string,
    @Param('annotationId') annotationId: string,
    @Body() dto: UnacceptAnnotationDto,
    @Req() request,
  ) {
    await assertProjectRight(
      this.links,
      request.user.sub,
      Number(projectId),
      WRITE_RIGHTS,
    );
    return this.annotationService.unaccept(
      Number(projectId),
      annotationId,
      callerFrom(request),
      dto?.expectedVersion,
    );
  }

  @ApiOperation({
    summary:
      'Undo a delete or a reject: the annotation comes back as it was (until it is purged)',
  })
  @Post(':projectId/:annotationId/restore')
  @HttpCode(200)
  async restore(
    @Param('projectId') projectId: string,
    @Param('annotationId') annotationId: string,
    @Req() request,
  ) {
    await assertProjectRight(
      this.links,
      request.user.sub,
      Number(projectId),
      WRITE_RIGHTS,
    );
    return this.annotationService.restore(
      Number(projectId),
      annotationId,
      callerFrom(request),
    );
  }

  @ApiOperation({
    summary:
      'Delete (or reject) one annotation; for an assistant draft, reason and comment in query say what was wrong. It can be restored until purged',
  })
  @Delete(':projectId/:annotationId')
  async remove(
    @Param('projectId') projectId: string,
    @Param('annotationId') annotationId: string,
    @Query() query: Record<string, any>,
    @Req() request,
  ) {
    const reason = query.reason ? String(query.reason) : undefined;
    if (
      reason &&
      !Object.values(RejectionReason).includes(reason as RejectionReason)
    ) {
      throw new BadRequestException(`Unknown reason ${reason}`);
    }
    const comment =
      typeof query.comment === 'string'
        ? query.comment.slice(0, 500)
        : undefined;
    await assertProjectRight(
      this.links,
      request.user.sub,
      Number(projectId),
      WRITE_RIGHTS,
    );
    return this.annotationService.remove(
      Number(projectId),
      annotationId,
      callerFrom(request),
      { reason: reason as RejectionReason | undefined, comment },
    );
  }
}
