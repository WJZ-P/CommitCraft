/**
 * GitHub API - 获取用户贡献、获星数与仓库数据
 */

import { ProxyAgent, setGlobalDispatcher } from "undici";

// ===== 全局代理注入 =====
const proxyUrl = process.env["HTTPS_PROXY"] || process.env["HTTP_PROXY"];

if (proxyUrl) {
  console.log("[System] 🛡️ 已为全局 fetch 配置代理");
  const dispatcher = new ProxyAgent(proxyUrl);
  setGlobalDispatcher(dispatcher);
} else {
  console.log("[System] ⚠️ 未配置代理，fetch 将尝试直连...");
}

// ===== 类型定义 =====

export interface ContributionDay {
  /** 日期，格式 YYYY-MM-DD */
  date: string;
  /** 当日 commit 数量 */
  contributionCount: number;
  /** GitHub 原始颜色等级 (#ebedf0, #9be9a8, #40c463, #30a14e, #216e39) */
  color: string;
}

export interface ContributionWeek {
  contributionDays: ContributionDay[];
}

export interface ContributionCalendar {
  totalContributions: number;
  weeks: ContributionWeek[];
}

/** 用户统计数据 */
export interface UserStats {
  /** 个人仓库与 Owner 组织公开仓库的获星总数 */
  totalStars: number;
  personalStars: number;
  organizationStars: number;
  /** 仅反映部署配置中公开组织的汇总情况，不公开 Token 的身份或权限。 */
  configuredOrgStatus?: "complete" | "unverified" | "unavailable";
  /** 公开仓库数 */
  publicRepos: number;
  /** 粉丝数 */
  followers: number;
  /** 关注数 */
  following: number;
  /** 总 PR 数 */
  pullRequests: number;
  /** 总 Issue 数 */
  issues: number;
  /** 被合并的 PR 数 */
  mergedPullRequests: number;
  /** 参与的仓库数 */
  contributedRepos: number;
  /** 用户昵称（可选，可能为空） */
  name: string | null;
  /** 用户简介 */
  bio: string | null;
  /** 用户所在地 */
  location: string | null;
  /** 用户公司 */
  company: string | null;
  /** 注册时间 */
  createdAt: string;
}

interface StarPage {
  nodes: ({ id: string; stargazerCount: number } | null)[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

interface StarOwner {
  id: string;
  repositories: StarPage;
}

interface StarOrganization extends StarOwner {
  databaseId: number;
}

export interface GitHubContributionResponse {
  configuredOrgs?: (StarOrganization | null)[];
  user: {
    id: string;
    databaseId: number | null;
    login: string;
    isViewer: boolean;
    name: string | null;
    avatarUrl: string;
    bio: string | null;
    location: string | null;
    company: string | null;
    createdAt: string;
    followers: { totalCount: number };
    following: { totalCount: number };
    repositories: StarPage & { totalCount: number };
    pullRequests: { totalCount: number };
    mergedPullRequests: { totalCount: number };
    issues: { totalCount: number };
    repositoriesContributedTo: { totalCount: number };
    contributionsCollection: {
      contributionCalendar: ContributionCalendar;
    };
  } | null;
}

// ===== GraphQL 查询 =====

const STAR_ORDER = "first: 100, ownerAffiliations: OWNER, orderBy: {field: STARGAZERS, direction: DESC}";
const STAR_FIELDS = `
  nodes { id stargazerCount }
  pageInfo { hasNextPage endCursor }
`;

const CONTRIBUTIONS_QUERY = `
  query($username: String!, $from: DateTime, $to: DateTime, $includeStars: Boolean!,
        $orgIds: [ID!]!, $hasConfiguredOrgs: Boolean!) {
    configuredOrgs: nodes(ids: $orgIds) @include(if: $hasConfiguredOrgs) {
      ... on Organization {
        id
        databaseId
        repositories(${STAR_ORDER}, visibility: PUBLIC) { ${STAR_FIELDS} }
      }
    }
    user(login: $username) {
      id
      databaseId
      login
      isViewer
      name
      avatarUrl
      bio
      location
      company
      createdAt
      followers { totalCount }
      following { totalCount }
      repositories(${STAR_ORDER}) {
        totalCount
        ... @include(if: $includeStars) { ${STAR_FIELDS} }
      }
      pullRequests { totalCount }
      mergedPullRequests: pullRequests(states: MERGED) { totalCount }
      issues { totalCount }
      repositoriesContributedTo { totalCount }
      contributionsCollection(from: $from, to: $to) {
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              date
              contributionCount
              color
            }
          }
        }
      }
    }
  }
`;

const STAR_REPOSITORIES_QUERY = `
  query StarRepositories($ids: [ID!]!, $after: String, $visibility: RepositoryVisibility) {
    nodes(ids: $ids) {
      ... on RepositoryOwner {
        id
        repositories(${STAR_ORDER}, after: $after, visibility: $visibility) {
          ${STAR_FIELDS}
        }
      }
    }
  }
`;

// ===== API 调用 =====

async function githubGraphQL<T>(
  token: string,
  query: string,
  variables: Record<string, unknown>,
  { signal, partialField }: { signal?: AbortSignal; partialField?: string } = {},
): Promise<T> {
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    signal,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "CommitCraft/1.0",
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`GitHub API error (${response.status}): ${text}`);
  }

  const { data, errors } = await response.json() as {
    data?: T | null;
    errors?: { message: string; path?: (string | number)[] }[];
  };
  // 独立的仓库分页查询可以接收部分结果；主查询只允许组织字段失败。
  const partial = partialField === "nodes" ||
    (partialField && errors?.every(e => e.path?.[0] === partialField));
  if (!data || (errors?.length && !partial)) {
    const message = errors?.map(e => e.message).join(", ") || "Missing data";
    throw new Error(`GitHub GraphQL errors: ${message}`);
  }

  return data;
}

type StarUser = NonNullable<GitHubContributionResponse["user"]>;

interface OwnerConfig {
  userId: number;
  orgIds: string[];
}

// 名称仅用于预选主查询，收到 GitHub 返回的用户数字 ID 后再确认归属。
function ownerConfig(username: string): OwnerConfig | undefined {
  const config = process.env["STAR_OWNER_ORGS"];
  if (!config) return;
  try {
    const entry: OwnerConfig | undefined = JSON.parse(config)?.[username.toLowerCase()];
    if (entry && Number.isSafeInteger(entry.userId) && Array.isArray(entry.orgIds)) {
      const orgIds = entry.orgIds.filter(id => typeof id === "string" && id.length > 0);
      if (orgIds.length) return { userId: entry.userId, orgIds: [...new Set(orgIds)] };
    }
  } catch {
    console.warn("[GitHub] STAR_OWNER_ORGS 配置不是有效的 JSON");
  }
}

interface OrgMembership {
  state: string;
  role: string;
  organization: { id: number; node_id: string };
}

// 仅查询 Token 本人的角色。权限不足时保留部署者已确认的归属，不猜测其他组织。
async function* viewerMemberships(token: string, signal: AbortSignal) {
  for (let page = 1; ; page++) {
    const response = await fetch(
      `https://api.github.com/user/memberships/orgs?per_page=100&page=${page}`,
      {
        signal,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "CommitCraft/1.0",
        },
      },
    );
    if (!response.ok) throw new Error(`GitHub memberships: ${response.status}`);
    yield* (await response.json() as OrgMembership[]);
    if (!response.headers.get("link")?.includes('rel="next"')) break;
  }
}

async function countStars(
  user: StarUser,
  token: string,
  configuredOrgs: (StarOrganization | null)[] = [],
  expectedOrgs = 0,
) {
  // 仅限制补充请求的耗时；主查询已返回的个人和组织仓库不会因超时丢失。
  const signal = AbortSignal.timeout(8000);
  const seen = new Set<string>();
  let totalStars = 0;
  function addStars(id: string, count: number) {
    if (seen.has(id)) return;
    seen.add(id);
    totalStars += count;
  }

  async function fetchPages(ids: string[], visibility?: "PUBLIC", after?: string) {
    if (signal.aborted) return [];
    try {
      // 单个组织不可访问时，GitHub 可同时返回 errors 和其他组织的有效数据。
      const data = await githubGraphQL<{ nodes: (StarOwner | null)[] }>(
        token, STAR_REPOSITORIES_QUERY, { ids, visibility, after }, { signal, partialField: "nodes" },
      );
      return data.nodes ?? [];
    } catch {
      console.warn("[GitHub] 跳过无法读取的仓库分页");
      return [];
    }
  }

  async function collect(owner: StarOwner, visibility?: "PUBLIC") {
    let page = owner.repositories;
    while (true) {
      for (const repo of page.nodes) {
        if (repo) addStars(repo.id, repo.stargazerCount);
      }
      const { hasNextPage, endCursor } = page.pageInfo;
      // 按获星数降序，出现零星仓库后无需继续翻页。
      if (!hasNextPage || !endCursor || page.nodes.at(-1)?.stargazerCount === 0) break;
      const [next] = await fetchPages([owner.id], visibility, endCursor);
      if (!next) return false;
      page = next.repositories;
    }
    return true;
  }

  await collect(user);
  const personalStars = totalStars;
  const configured = new Map<number, StarOrganization>();
  for (const org of configuredOrgs) {
    if (org?.repositories && org.databaseId != null) configured.set(org.databaseId, org);
  }
  let configuredOrgStatus: UserStats["configuredOrgStatus"];
  if (expectedOrgs) configuredOrgStatus = configured.size === expectedOrgs ? "complete" : "unavailable";

  const automatic = new Set<string>();
  if (user.isViewer && !signal.aborted) {
    try {
      for await (const { state, role, organization } of viewerMemberships(token, signal)) {
        if (state !== "active" || role !== "admin") {
          if (configured.delete(organization.id)) configuredOrgStatus = "unverified";
        } else if (!configured.has(organization.id)) {
          automatic.add(organization.node_id);
        }
      }
    } catch {
      console.warn("[GitHub] 无法读取完整的组织角色，保留已确认的组织");
    }
  }

  for (const org of configured.values()) {
    if (!(await collect(org, "PUBLIC"))) configuredOrgStatus = "unavailable";
  }
  const ids = [...automatic];
  const batchSize = 20;
  for (let i = 0; i < ids.length && !signal.aborted; i += batchSize) {
    const owners = await fetchPages(ids.slice(i, i + batchSize), "PUBLIC");
    for (const owner of owners) {
      if (owner) await collect(owner, "PUBLIC");
    }
  }
  return { totalStars, personalStars, organizationStars: totalStars - personalStars, configuredOrgStatus };
}

export interface FetchContributionsResult {
  calendar: ContributionCalendar;
  avatarUrl: string;
  stats: UserStats;
}

export async function fetchContributions(
  username: string,
  token: string,
  from?: string,
  to?: string,
  { includeStars = true } = {},
): Promise<FetchContributionsResult> {
  const config = includeStars ? ownerConfig(username) : undefined;
  const data = await githubGraphQL<GitHubContributionResponse>(token, CONTRIBUTIONS_QUERY, {
    username, includeStars,
    orgIds: config?.orgIds ?? [],
    hasConfiguredOrgs: !!config,
    from: from ? new Date(from).toISOString() : undefined,
    to: to ? new Date(to).toISOString() : undefined,
  }, { partialField: "configuredOrgs" });

  if (!data.user) {
    throw new Error(`GitHub user "${username}" not found`);
  }

  const user = data.user;
  const match = config && config.userId === user.databaseId;
  const stars = includeStars
    ? await countStars(user, token, match ? data.configuredOrgs ?? [] : [], match ? config.orgIds.length : 0)
    : { totalStars: 0, personalStars: 0, organizationStars: 0 };

  return {
    calendar: user.contributionsCollection.contributionCalendar,
    avatarUrl: user.avatarUrl,
    stats: {
      ...stars,
      name: user.name,
      publicRepos: user.repositories.totalCount,
      followers: user.followers.totalCount,
      following: user.following.totalCount,
      pullRequests: user.pullRequests.totalCount,
      mergedPullRequests: user.mergedPullRequests.totalCount,
      issues: user.issues.totalCount,
      contributedRepos: user.repositoriesContributedTo.totalCount,
      bio: user.bio,
      location: user.location,
      company: user.company,
      createdAt: user.createdAt,
    },
  };
}

// ===== 仓库信息 =====

export interface RepoInfo {
  owner: string;
  repo: string;
  description: string;
  language: string;
  languageColor: string;
  stars: number;
  forks: number;
  issues: number;
  sizeKb: number;
  isPrivate: boolean;
}

interface GitHubRepoResponse {
  repository: {
    owner: { login: string };
    name: string;
    description: string | null;
    isPrivate: boolean;
    stargazerCount: number;
    forkCount: number;
    issues: { totalCount: number };
    diskUsage: number | null;
    primaryLanguage: { name: string; color: string } | null;
  } | null;
}

const REPO_QUERY = `
  query($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) {
      owner { login }
      name
      description
      isPrivate
      stargazerCount
      forkCount
      issues(states: OPEN) { totalCount }
      diskUsage
      primaryLanguage { name color }
    }
  }
`;

export async function fetchRepoInfo(
  owner: string,
  name: string,
  token: string,
): Promise<RepoInfo> {
  const data = await githubGraphQL<GitHubRepoResponse>(token, REPO_QUERY, { owner, name });
  if (!data.repository) {
    throw new Error(`Repository "${owner}/${name}" not found`);
  }

  const r = data.repository;
  return {
    owner: r.owner.login,
    repo: r.name,
    description: r.description || "No description provided.",
    language: r.primaryLanguage?.name || "Unknown",
    languageColor: r.primaryLanguage?.color || "#888888",
    stars: r.stargazerCount,
    forks: r.forkCount,
    issues: r.issues.totalCount,
    sizeKb: r.diskUsage || 0,
    isPrivate: r.isPrivate,
  };
}
