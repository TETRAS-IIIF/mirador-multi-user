/** Plans of a user (root_repo_claude#36). See src/billing for who has which. */
export type PaidPlan = 'pro' | 'max';
export type Plan = 'free' | PaidPlan;

/** Off by default: nobody has a plan, and nothing is limited. */
export const plansEnabled = (): boolean => process.env.PLANS_ENABLED === 'true';

/** What a plan allows; null: no limit. The assistant has its own (AI credit). */
export type PlanLimits = {
  /** Projects the user owns. */
  projects: number | null;
  /** Disk taken by the files the user uploaded (trash included). */
  storageBytes: number | null;
  /** Largest file; MAX_UPLOAD_SIZE still applies when it is lower. */
  fileBytes: number | null;
  /** Other people who can reach something of the user. */
  people: number | null;
  /** Projects of the user with at least one published snapshot. */
  publishedProjects: number | null;
  /** Personal access tokens. */
  apiAccess: boolean;
};

const MB = 1_000_000;
const GB = 1000 * MB;

export const PLAN_LIMITS: Record<Plan, PlanLimits> = {
  free: {
    projects: 3,
    storageBytes: 500 * MB,
    fileBytes: 20 * MB,
    people: 2,
    publishedProjects: 1,
    apiAccess: false,
  },
  pro: {
    projects: null,
    storageBytes: 20 * GB,
    fileBytes: 500 * MB,
    people: null,
    publishedProjects: null,
    apiAccess: true,
  },
  max: {
    projects: null,
    storageBytes: 100 * GB,
    fileBytes: 2 * GB,
    people: null,
    publishedProjects: null,
    apiAccess: true,
  },
};

/** Plans are off, or the user is an administrator. */
export const NO_LIMITS: PlanLimits = {
  projects: null,
  storageBytes: null,
  fileBytes: null,
  people: null,
  publishedProjects: null,
  apiAccess: true,
};
