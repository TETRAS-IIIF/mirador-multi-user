import { Controller } from '@nestjs/common';
import { ApiTokenAccess } from '../../api-token/api-token.decorators';

@ApiTokenAccess()
@Controller('metadata-format')
export class MetadataFormatController {}
