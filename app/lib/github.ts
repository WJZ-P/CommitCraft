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
  /** 个人仓库获星数，查询本人时还包含其作为 Owner 的组织公开仓库 */
  totalStars: number;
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

export interface GitHubContributionResponse {
  user: {
    id: string;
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
  query($username: String!, $from: DateTime, $to: DateTime, $includeStars: Boolean!) {
    user(login: $username) {
      id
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
  { signal, allowPartial = false }: { signal?: AbortSignal; allowPartial?: boolean } = {},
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
    errors?: { message: string }[];
  };
  if (!data || (errors?.length && !allowPartial)) {
    const message = errors?.map(e => e.message).join(", ") || "Missing data";
    throw new Error(`GitHub GraphQL errors: ${message}`);
  }

  return data;
}

interface OrgMembership {
  state: string;
  role: string;
  organization: { node_id: string };
}

// 此接口返回的是 Token 本人的角色，而非任意被查询用户的角色。
async function ownedOrganizationIds(token: string, signal: AbortSignal): Promise<string[]> {
  const ids = new Set<string>();
  for (let page = 1; ; page++) {
    const response = await fetch(
      `https://api.github.com/user/memberships/orgs?state=active&per_page=100&page=${page}`,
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
    const memberships = await response.json() as OrgMembership[];
    for (const { state, role, organization } of memberships) {
      if (state === "active" && role === "admin") ids.add(organization.node_id);
    }
    if (!response.headers.get("link")?.includes('rel="next"')) break;
  }
  return [...ids];
}

async function countStars(user: StarOwner & { isViewer: boolean }, token: string): Promise<number> {
  // 限制补充查询的总耗时，组织权限或网络异常不应导致整张卡片不可用。
  const signal = AbortSignal.timeout(8000);
  const stars = new Map<string, number>();

  async function fetchPages(ids: string[], visibility?: "PUBLIC", after?: string) {
    if (signal.aborted) return [];
    try {
      // 单个组织不可访问时，GitHub 可同时返回 errors 和其他组织的有效数据。
      const data = await githubGraphQL<{ nodes: (StarOwner | null)[] }>(
        token, STAR_REPOSITORIES_QUERY, { ids, visibility, after }, { signal, allowPartial: true },
      );
      return data.nodes;
    } catch {
      console.warn("[GitHub] 跳过无法读取的仓库分页");
      return [];
    }
  }

  async function collect(owner: StarOwner, visibility?: "PUBLIC") {
    let page = owner.repositories;
    while (true) {
      for (const repo of page.nodes) {
        if (repo) stars.set(repo.id, repo.stargazerCount);
      }
      const { hasNextPage, endCursor } = page.pageInfo;
      // 按获星数降序，出现零星仓库后无需继续翻页。
      if (!hasNextPage || !endCursor || page.nodes.at(-1)?.stargazerCount === 0) break;
      const [next] = await fetchPages([owner.id], visibility, endCursor);
      if (!next) break;
      page = next.repositories;
    }
  }

  await collect(user);
  if (user.isViewer && !signal.aborted) {
    const ids = await ownedOrganizationIds(token, signal).catch(() => {
      console.warn("[GitHub] 无法确认组织成员身份，仅统计个人仓库");
      return [];
    });
    // 合并请求多个组织的首页；后续页使用各自的游标。
    const batchSize = 20;
    for (let i = 0; i < ids.length && !signal.aborted; i += batchSize) {
      const owners = await fetchPages(ids.slice(i, i + batchSize), "PUBLIC");
      for (const owner of owners) {
        if (owner) await collect(owner, "PUBLIC");
      }
    }
  }
  let total = 0;
  for (const count of stars.values()) total += count;
  return total;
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
  const variables: Record<string, string | boolean> = { username, includeStars };
  if (from) variables.from = new Date(from).toISOString();
  if (to) variables.to = new Date(to).toISOString();

  const data = await githubGraphQL<GitHubContributionResponse>(token, CONTRIBUTIONS_QUERY, variables);

  if (!data.user) {
    throw new Error(`GitHub user "${username}" not found`);
  }

  const user = data.user;
  const totalStars = includeStars ? await countStars(user, token) : 0;

  return {
    calendar: user.contributionsCollection.contributionCalendar,
    avatarUrl: user.avatarUrl,
    stats: {
      totalStars,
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
