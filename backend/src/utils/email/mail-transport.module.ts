import { Global, Module } from '@nestjs/common';
import { MailTransportService } from './mail-transport.service';

/**
 * Global so that every module providing EmailServerService can inject the
 * transport without importing this module.
 */
@Global()
@Module({
  providers: [MailTransportService],
  exports: [MailTransportService],
})
export class MailTransportModule {}
