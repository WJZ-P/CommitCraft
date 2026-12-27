import assert from "node:assert/strict";
import test from "node:test";
import { fetchContributions } from "../app/lib/github.ts";

const page = (repos, endCursor = null, totalCount = repos.length) => ({
  nodes: repos.map(([id, stargazerCount]) => ({ id, stargazerCount })),
  pageInfo: { hasNextPage: Boolean(endCursor), endCursor },
  totalCount,
});
const membership = (node_id, role = "admin", state = "active") => ({
  organization: { node_id }, role, state,
});
const fetchStats = async (options) =>
  (await fetchContributions("alice", "fake-token", undefined, undefined, options)).stats;

function mockGitHub(t, overrides, extra) {
  const empty = { totalCount: 0 };
  const user = {
    id: "user", isViewer: true, repositories: page([["personal", 7]]),
    followers: empty, following: empty, pullRequests: empty, mergedPullRequests: empty,
    issues: empty, repositoriesContributedTo: empty,
    contributionsCollection: { contributionCalendar: { totalContributions: 0, weeks: [] } },
    ...overrides,
  };
  return t.mock.method(globalThis, "fetch", async (url, init) => {
    const variables = init?.body && JSON.parse(init.body).variables;
    if (variables?.username) return Response.json({ data: { user } });
    return extra(new URL(url), variables);
  }).mock;
}

test("只累计本人 active admin 组织的公开仓库，翻页并去重，不增加个人仓库数", async (t) => {
  const memberships = "https://api.github.com/user/memberships/orgs?state=active&per_page=100&page=";
  const pages = [];
  const orgIds = [];
  mockGitHub(t, { repositories: page([["personal", 7]], "personal-next", 2) }, (url, vars) => {
    if (!vars) {
      pages.push(url.href);
      if (pages.length === 1) {
        return Response.json([
          membership("a"), membership("member", "member"), membership("pending", "admin", "pending"),
        ], { headers: { Link: `<${memberships}2>; rel="next"` } });
      }
      return Response.json([membership("a"), membership("b")]);
    }
    const nodes = vars.ids.map((id) => {
      if (id === "user" && vars.after === "personal-next") {
        return { id, repositories: page([["personal", 7], ["p2", 3]]) };
      }
      orgIds.push(id);
      assert.equal(vars.visibility, "PUBLIC");
      if (id === "a" && !vars.after) return { id, repositories: page([["a1", 5]], "a-next", 2) };
      if (id === "a" && vars.after === "a-next") return { id, repositories: page([["a1", 5], ["a2", 4]]) };
      if (id === "b") return { id, repositories: page([["b1", 6]]) };
      assert.fail(`Unexpected repository query: ${JSON.stringify(vars)}`);
    });
    return Response.json({ data: { nodes } });
  });

  const stats = await fetchStats();
  assert.equal(stats.totalStars, 7 + 3 + 5 + 4 + 6);
  assert.equal(stats.publicRepos, 2);
  assert.deepEqual(pages, [memberships + "1", memberships + "2"]);
  assert.deepEqual(orgIds.sort(), ["a", "a", "b"]);
});

test("查询其他用户不会混入令牌持有者的组织", async (t) => {
  const mock = mockGitHub(t, { isViewer: false });
  assert.equal((await fetchStats()).totalStars, 7);
  assert.equal(mock.callCount(), 1);
});

test("不需要 Stars 时跳过组织和个人仓库翻页", async (t) => {
  const mock = mockGitHub(t, { repositories: page([["personal", 7]], "next", 2) });
  assert.equal((await fetchStats({ includeStars: false })).publicRepos, 2);
  assert.equal(mock.callCount(), 1);
});

test("组织成员关系查询返回 403 时仍保留个人 Stars", async (t) => {
  const mock = mockGitHub(t, {}, () => new Response(null, { status: 403 }));
  assert.equal((await fetchStats()).totalStars, 7);
  assert.equal(mock.callCount(), 2);
});

test("单个组织或续页不可用时保留其他组织的 Stars", async (t) => {
  const mock = mockGitHub(t, {}, (url, vars) => {
    if (!vars) return Response.json([membership("a"), membership("hidden"), membership("b")]);
    if (vars.after) return new Response(null, { status: 502 });
    return Response.json({
      errors: [{ message: "Cannot access organization" }],
      data: { nodes: [
        { id: "a", repositories: page([["a1", 5]], "a-next", 2) },
        null,
        { id: "b", repositories: page([["b1", 4], ["b2", 0]], "b-next", 3) },
      ] },
    });
  });
  assert.equal((await fetchStats()).totalStars, 7 + 5 + 4);
  assert.equal(mock.callCount(), 4); // b 已读到零星仓库，无需继续翻页
});

test("只有普通成员和未接受的 Owner 邀请时不查询组织仓库", async (t) => {
  const mock = mockGitHub(t, {}, () => Response.json([
    membership("community", "member"), membership("pending", "admin", "pending"),
  ]));
  assert.equal((await fetchStats()).totalStars, 7);
  assert.equal(mock.callCount(), 2);
});
