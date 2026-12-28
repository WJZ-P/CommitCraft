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

function mockGitHub(t, overrides, extra, { configuredOrgs, errors } = {}) {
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
    if (variables?.username) return Response.json({ data: { user, configuredOrgs }, errors });
    return extra(new URL(url), variables, init.headers);
  }).mock;
}

test("只累计本人 active admin 组织的公开仓库，翻页并去重，不增加个人仓库数", async (t) => {
  const memberships = "https://api.github.com/user/memberships/orgs?per_page=100&page=";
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
const org = (id, databaseId, repos, cursor) => ({ id, databaseId, repositories: page(repos, cursor) });
function configureOwners(t, orgIds = ["a", "b"]) {
  const previous = process.env.STAR_OWNER_ORGS;
  process.env.STAR_OWNER_ORGS = JSON.stringify({ alice: { userId: 101, orgIds } });
  t.after(() => {
    if (previous === undefined) delete process.env.STAR_OWNER_ORGS;
    else process.env.STAR_OWNER_ORGS = previous;
  });
}

test("按用户名忽略大小写匹配配置，非本人查询在主 GraphQL 中合并组织，按仓库去重", async (t) => {
  configureOwners(t);
  const configuredOrgs = [
    org("a", 201, [["a1", 5], ["personal", 7]]),
    org("b", 202, [["b1", 3], ["a1", 5]]),
  ];
  const mock = mockGitHub(t, { ...configuredUser, isViewer: false }, undefined, { configuredOrgs });
  const { stats } = await fetchContributions("ALiCe", "fake-token");
  const { variables, query } = JSON.parse(mock.calls[0].arguments[1].body);
  assert.equal(variables.hasConfiguredOrgs, true);
  assert.deepEqual(variables.orgIds, ["a", "b"]);
  assert.match(query, /\.\.\.\s*on Organization\b/);
  assert.match(query, /visibility:\s*PUBLIC/);
  assert.equal(mock.callCount(), 1);
  assert.equal(stats.personalStars, 7);
  assert.equal(stats.organizationStars, 8);
  assert.equal(stats.totalStars, 15);
  assert.equal(stats.configuredOrgStatus, "complete");
});

test("同名但数据库 ID 不同的用户不继承配置", async (t) => {
  configureOwners(t, ["a"]);
  const mock = mockGitHub(t, { ...configuredUser, databaseId: 102, isViewer: false }, undefined, {
    configuredOrgs: [org("a", 201, [["a1", 5]])],
  });
  const stats = await fetchStats();
  assert.equal(stats.totalStars, 7);
  assert.equal(stats.organizationStars, 0);
  assert.equal(mock.callCount(), 1);
});

test("未配置的用户名不启用主查询组织字段", async (t) => {
  configureOwners(t);
  const mock = mockGitHub(t, { ...configuredUser, login: "Bob", isViewer: false });
  const { stats } = await fetchContributions("bob", "fake-token");
  assert.equal(JSON.parse(mock.calls[0].arguments[1].body).variables.hasConfiguredOrgs, false);
  assert.equal(stats.configuredOrgStatus, undefined);
  assert.equal(stats.totalStars, 7);
  assert.equal(mock.callCount(), 1);
});

for (const failure of ["403", "网络失败"]) {
  test(`角色查询 ${failure} 时保留主查询组织首页`, async (t) => {
    configureOwners(t, ["a"]);
    const mock = mockGitHub(t, configuredUser, () => {
      if (failure === "403") return new Response(null, { status: 403 });
      throw new TypeError("fetch failed");
    }, { configuredOrgs: [org("a", 201, [["a1", 3]])] });
    const stats = await fetchStats();
    assert.equal(stats.totalStars, 10);
    assert.equal(stats.configuredOrgStatus, "complete");
    assert.equal(mock.callCount(), 2);
    assert.equal(new URL(mock.calls[1].arguments[0]).pathname, "/user/memberships/orgs");
  });
}

test("明示的 member 和 pending 排除，自动与配置两种来源去重", async (t) => {
  configureOwners(t, ["a", "b", "c"]);
  const configuredOrgs = [
    org("a", 201, [["shared", 4], ["a1", 1]]),
    org("b", 202, [["b1", 50]]),
    org("c", 203, [["c1", 90]]),
  ];
  const ids = [];
  const mock = mockGitHub(t, configuredUser, (url, vars) => {
    if (url.pathname === "/user/memberships/orgs") return Response.json([
      membership("a", "admin", "active", 201), membership("b", "member", "active", 202),
      membership("c", "admin", "pending", 203), membership("auto", "admin", "active", 205),
    ]);
    ids.push(...vars.ids);
    return Response.json({ data: { nodes: [org("auto", 205, [["shared", 4], ["auto1", 2]])] } });
  }, { configuredOrgs });
  const stats = await fetchStats();
  assert.deepEqual(ids, ["auto"]);
  assert.equal(mock.callCount(), 3);
  assert.equal(stats.organizationStars, 7);
  assert.equal(stats.totalStars, 14);
  assert.equal(stats.configuredOrgStatus, "unverified");
});

test("组织节点为空或非组织时保留可用节点并翻页", async (t) => {
  configureOwners(t, ["a", "b", "c"]);
  const mock = mockGitHub(t, { ...configuredUser, isViewer: false }, (url, vars) => {
    if (url.pathname === "/users/Alice/orgs") return new Response(null, { status: 429 });
    assert.deepEqual(vars.ids, ["a"]);
    assert.equal(vars.after, "cursor");
    assert.equal(vars.visibility, "PUBLIC");
    return Response.json({ data: { nodes: [org("a", 201, [["a2", 1]])] } });
  }, {
    configuredOrgs: [org("a", 201, [["a1", 5]], "cursor"), null, {}],
    errors: [{ message: "Cannot access organization", path: ["configuredOrgs", 1] }],
  });
  const stats = await fetchStats();
  assert.equal(stats.organizationStars, 6);
  assert.equal(stats.totalStars, 13);
  assert.equal(stats.configuredOrgStatus, "unavailable");
  assert.equal(mock.callCount(), 3);
});

test("组织 GraphQL 不可用时仅从匿名公开目录核对归属，分页汇总公开自有仓库", async (t) => {
  configureOwners(t, ["a"]);
  const calls = [];
  const repo = (node_id, stargazers_count, id = 201, visibility = "public") =>
    ({ node_id, stargazers_count, owner: { id }, visibility });
  mockGitHub(t, { ...configuredUser, isViewer: false }, (url, vars, headers) => {
    calls.push([url.pathname, headers.Authorization, url.searchParams.get("page")]);
    if (url.pathname.endsWith("/orgs")) {
      return Response.json([{ id: 202, node_id: "b", login: "other" }, { id: 201, node_id: "a", login: "org" }]);
    }
    assert.equal(url.searchParams.get("type"), "public");
    if (url.searchParams.get("page") === "1") {
      url.searchParams.set("page", "2");
      return Response.json([repo("a1", 4), repo("foreign", 99, 202), repo("private", 90, 201, "private"), repo("zero", 0)],
        { headers: { Link: `<${url}>; rel="next"` } });
    }
    return Response.json([repo("a1", 4), repo("a2", 2)]);
  }, { configuredOrgs: [null], errors: [{ path: ["configuredOrgs", 0], message: "Token lifetime policy" }] });
  const stats = await fetchStats();
  assert.equal(stats.totalStars, 13);
  assert.equal(stats.organizationStars, 6);
  assert.equal(stats.configuredOrgStatus, "complete");
  assert.deepEqual(calls, [
    ["/users/Alice/orgs", undefined, "1"],
    ["/orgs/org/repos", undefined, "1"],
    ["/orgs/org/repos", undefined, "2"],
  ]);
});

test("明确非 Owner 时，缺失的组织节点也不能从公开目录补计", async (t) => {
  configureOwners(t, ["a"]);
  const mock = mockGitHub(t, configuredUser, () => Response.json([membership("a", "member", "active", 201)]),
    { configuredOrgs: [null] });
  const stats = await fetchStats();
  assert.equal(stats.configuredOrgStatus, "unverified");
  assert.equal(stats.organizationStars, 0);
  assert.equal(mock.callCount(), 2);
});
