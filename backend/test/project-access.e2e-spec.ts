import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Project } from '../src/BaseEntities/project/entities/project.entity';
import { UserGroup } from '../src/BaseEntities/user-group/entities/user-group.entity';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { LinkGroupProject } from '../src/LinkModules/link-group-project/entities/link-group-project.entity';
import { LinkUserGroup } from '../src/LinkModules/link-user-group/entities/link-user-group.entity';
import { ProjectAccessService } from '../src/project-access/project-access.service';
import { GroupProjectRights, User_UserGroupRights } from '../src/enum/rights';
import { UserGroupTypes } from '../src/enum/user-group-types';

const { ADMIN, EDITOR, READER } = GroupProjectRights;

/** Project rights read from a real database, through personal and shared groups. */
describe('ProjectAccessService (e2e)', () => {
  let db: DataSource;
  let access: ProjectAccessService;
  let userId: number;
  let outsiderId: number;
  const projects: Record<string, number> = {};

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'mariadb',
          host: process.env.DB_HOST ?? 'db',
          port: Number(process.env.E2E_DB_PORT ?? 3306),
          username: process.env.DB_USER,
          password: process.env.DB_PASS,
          database: process.env.E2E_DB_DATABASE ?? 'mmu_e2e',
          entities: [__dirname + '/../src/**/*.entity.ts'],
          synchronize: true,
          dropSchema: true,
        }),
        TypeOrmModule.forFeature([LinkGroupProject]),
      ],
      providers: [ProjectAccessService],
    }).compile();
    db = moduleRef.get(DataSource);
    access = moduleRef.get(ProjectAccessService);

    const newUser = async (name: string) => {
      const user = await db
        .getRepository(User)
        .save({ mail: `${name}@example.org`, name, password: 'x' });
      const group = await newGroup(name, user.id, UserGroupTypes.PERSONAL);
      return { user, group };
    };
    const newGroup = (title: string, ownerId: number, type: UserGroupTypes) =>
      db.getRepository(UserGroup).save({ title, ownerId, type });
    const join = (user: User, user_group: UserGroup) =>
      db
        .getRepository(LinkUserGroup)
        .save({ user, user_group, rights: User_UserGroupRights.READER });

    const owner = await newUser('owner');
    const member = await newUser('member');
    const outsider = await newUser('outsider');
    userId = member.user.id;
    outsiderId = outsider.user.id;
    const teamA = await newGroup('a', owner.user.id, UserGroupTypes.MULTI_USER);
    const teamB = await newGroup('b', owner.user.id, UserGroupTypes.MULTI_USER);
    await join(member.user, teamA);
    await join(member.user, teamB);

    const share = async (
      title: string,
      ...links: [UserGroup, GroupProjectRights][]
    ) => {
      const project = await db.getRepository(Project).save({
        title,
        ownerId: owner.user.id,
        userWorkspace: { big: 'workspace' },
      });
      projects[title] = project.id;
      for (const [user_group, rights] of links) {
        await db
          .getRepository(LinkGroupProject)
          .save({ project, user_group, rights });
      }
    };
    await share('personal', [member.group, EDITOR]);
    await share('team', [teamA, READER]);
    await share(
      'several',
      [member.group, READER],
      [teamA, ADMIN],
      [teamB, EDITOR],
    );
    await share('private', [owner.group, ADMIN]);
  }, 60000);

  afterAll(async () => {
    await db?.destroy();
  });

  const right = async (id: number, title: string) =>
    (await access.getHighestRightForProject(id, projects[title]))?.rights ??
    null;

  it.each([
    ['personal', EDITOR],
    ['team', READER],
    ['several', ADMIN],
    ['private', null],
  ])('gives the highest right on "%s"', async (title, expected) => {
    expect(await right(userId, title)).toBe(expected);
    expect(await right(outsiderId, title)).toBeNull();
  });

  it('gives no right on a project or to a user that does not exist', async () => {
    expect(await access.getHighestRightForProject(userId, 999999)).toBeNull();
    expect(await right(999999, 'team')).toBeNull();
  });

  it('loads the project id but not its workspace', async () => {
    const link = await access.getHighestRightForProject(
      userId,
      projects.several,
    );
    expect(link?.project).toEqual({ id: projects.several });
  });

  it('lists every accessible project once, with the highest right', async () => {
    const list = await access.findProjectRights(userId);
    expect(list.sort((a, b) => a.id - b.id)).toEqual([
      { id: projects.personal, rights: EDITOR },
      { id: projects.team, rights: READER },
      { id: projects.several, rights: ADMIN },
    ]);
    expect(await access.findProjectRights(outsiderId)).toEqual([]);
  });
});
