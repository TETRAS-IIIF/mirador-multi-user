import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import * as Process from 'process';
import { EmailServerService } from './utils/email/email.service';
import { InternalServerErrorFilter } from './utils/ErrorFilters/InternalServerErrorExceptionFilter';
import { UsersService } from './BaseEntities/users/users.service';
import { assertEnv } from './config/check-env';
import { applyHttpSecurity } from './config/http-security';
import { jsonBody } from './config/json-body';
import { setupSwagger } from './config/swagger';
import { globalValidationPipeOptions } from './config/validation';

async function bootstrap() {
  assertEnv();
  const app = await NestFactory.create(AppModule);

  // First, so that every response (errors included) gets the security and
  // CORS headers.
  applyHttpSecurity(app);
  app.use(jsonBody(`${parseInt(Process.env.MAX_API_PAYLOAD_SIZE)}mb`));
  app.useGlobalPipes(new ValidationPipe(globalValidationPipeOptions));

  app.useGlobalFilters(
    new InternalServerErrorFilter(
      app.get(EmailServerService),
      app.get(UsersService),
    ),
  );

  await setupSwagger(app);

  await app.listen(<string>Process.env.BACKEND_PORT);
}

bootstrap();
