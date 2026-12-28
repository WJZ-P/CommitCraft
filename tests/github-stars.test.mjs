import assert from "node:assert/strict";
import test from "node:test";
import { fetchContributions } from "../app/lib/github.ts";

const page = (repos, endCursor = null, totalCount = repos.length) => ({
  nodes: repos.map(([id, stargazerCount]) => ({ id, stargazerCount })),
  pageInfo: { hasNextPage: Boolean(endCursor), endCursor },
  totalCount,
});
const membership = (node_id, role = "admin", state = "active", id) => ({
  organization: { node_id, id }, role, state,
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

const configuredUser = { databaseId: 101, login: "Alice" };
function configureOwners(t, ids = [201, 202]) {
  const previous = process.env.STAR_OWNER_ORGS;
  process.env.STAR_OWNER_ORGS = JSON.stringify({ 101: ids });
  t.after(() => {
    if (previous === undefined) delete process.env.STAR_OWNER_ORGS;
    else process.env.STAR_OWNER_ORGS = previous;
  });
}

test("非本人查询按配置匹配用户 ID，分页仅统计已配置且公开关联的组织", async (t) => {
  configureOwners(t);
  const pages = [];
  const ids = [];
  mockGitHub(t, { ...configuredUser, isViewer: false }, (url, vars) => {
    if (vars) {
      ids.push(...vars.ids);
      assert.equal(vars.visibility, "PUBLIC");
      return Response.json({ data: { nodes: [{ id: "a", repositories: page([["a1", 5]]) }] } });
    }
    pages.push(url.href.toLowerCase());
    if (pages.length === 1) {
      url.searchParams.set("page", "2");
      return Response.json([{ id: 203, node_id: "unconfigured" }], {
        headers: { Link: `<${url}>; rel="next"` },
      });
    }
    return Response.json([{ id: 201, node_id: "a" }]); // 202 未公开关联
  });
  const stats = await fetchStats();
  assert.deepEqual(pages, [1, 2].map(n => `https://api.github.com/users/alice/orgs?per_page=100&page=${n}`));
  assert.deepEqual(ids, ["a"]);
  assert.equal(stats.personalStars, 7);
  assert.equal(stats.organizationStars, 5);
  assert.equal(stats.totalStars, 12);
});

test("同名但数据库 ID 不同的用户不继承配置", async (t) => {
  configureOwners(t);
  const mock = mockGitHub(t, { ...configuredUser, databaseId: 102, isViewer: false });
  assert.equal((await fetchStats()).totalStars, 7);
  assert.equal(mock.callCount(), 1);
});

test("本人角色查询 403 时使用部署配置与公开成员关系的交集", async (t) => {
  configureOwners(t);
  const mock = mockGitHub(t, configuredUser, (url, vars) => {
    if (url.pathname === "/user/memberships/orgs") return new Response(null, { status: 403 });
    if (!vars) return Response.json([{ id: 201, node_id: "a" }]);
    assert.deepEqual(vars.ids, ["a"]);
    return Response.json({ data: { nodes: [{ id: "a", repositories: page([["a1", 3]]) }] } });
  });
  assert.equal((await fetchStats()).totalStars, 10);
  assert.equal(mock.callCount(), 4);
});

test("自动确认的 Owner 不重复统计，配置不能覆盖明确的 member 或 pending", async (t) => {
  configureOwners(t, [201, 202, 203, 204]);
  const ids = [];
  mockGitHub(t, configuredUser, (url, vars) => {
    if (url.pathname === "/user/memberships/orgs") return Response.json([
      membership("a", "admin", "active", 201), membership("b", "member", "active", 202),
      membership("c", "admin", "pending", 203),
    ]);
    if (!vars) return Response.json(["a", "b", "c", "d"].map((node_id, i) => ({ id: 201 + i, node_id })));
    ids.push(...vars.ids);
    const nodes = vars.ids.map(id => ({ id, repositories: page([["shared", 4], [id, 1]]) }));
    return Response.json({ data: { nodes } });
  });
  const stats = await fetchStats();
  assert.deepEqual(ids.sort(), ["a", "d"]);
  assert.equal(stats.organizationStars, 6);
  assert.equal(stats.totalStars, 13);
});
