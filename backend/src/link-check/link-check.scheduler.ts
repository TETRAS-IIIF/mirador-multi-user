import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { CustomLogger } from '../utils/Logger/CustomLogger.service';
import { LinkCheckService } from './link-check.service';
import { linkCheckConfig } from './link-check.config';

export const LINK_CHECK_JOB = 'link-check';

/**
 * Starts the daily run when LINK_CHECK_ENABLED=true, at LINK_CHECK_CRON
 * (server time). Several backend replicas would each run it: run only one
 * with the check enabled.
 */
@Injectable()
export class LinkCheckScheduler implements OnApplicationBootstrap {
  private readonly logger = new CustomLogger();

  constructor(
    private readonly registry: SchedulerRegistry,
    private readonly linkCheck: LinkCheckService,
  ) {}

  onApplicationBootstrap() {
    const config = linkCheckConfig();
    if (!config.enabled) return;
    let job: CronJob;
    try {
      job = CronJob.from({
        cronTime: config.cron,
        onTick: () => {
          this.linkCheck.runAll().catch((error) => {
            this.logger.error(
              `Link check run failed: ${error?.message}`,
              error?.stack ?? '',
            );
          });
        },
      });
    } catch (error) {
      this.logger.error(
        `LINK_CHECK_CRON "${config.cron}" is not a valid cron expression: the link check is off`,
        (error as Error)?.stack ?? '',
      );
      return;
    }
    this.registry.addCronJob(LINK_CHECK_JOB, job);
    job.start();
    this.logger.log(`Link check scheduled: ${config.cron}`);
  }
}
