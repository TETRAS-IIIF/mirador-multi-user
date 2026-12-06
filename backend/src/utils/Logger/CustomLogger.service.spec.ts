import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';

describe('LOGS_FOLDER', () => {
  const saved = { ...process.env };
  let folder: string;

  beforeEach(() => {
    folder = join(mkdtempSync(join(tmpdir(), 'mmu-logs-')), 'logs');
  });

  afterEach(() => {
    process.env = { ...saved };
    rmSync(join(folder, '..'), { recursive: true, force: true });
  });

  // Loads the modules again so LOGS_FOLDER is computed from the current env.
  const load = async () => {
    jest.resetModules();
    return {
      constants: await import('../constants'),
      logger: await import('./CustomLogger.service'),
    };
  };

  it('is ./logs under the working directory by default (/app/logs in Docker)', async () => {
    delete process.env.LOG_FOLDER;
    expect((await load()).constants.LOGS_FOLDER).toBe(resolve('logs'));
  });

  it('writes app.log in LOG_FOLDER, creating the folder', async () => {
    process.env.LOG_FOLDER = folder;
    process.env.LOG_LEVEL = '0';
    const { constants, logger } = await load();
    expect(constants.LOGS_FOLDER).toBe(folder);

    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    new logger.CustomLogger().error('boom', 'stack');

    expect(existsSync(join(folder, 'app.log'))).toBe(true);
    expect(readFileSync(join(folder, 'app.log'), 'utf8')).toContain(
      '[ERROR] boom - stack',
    );
  });
});
