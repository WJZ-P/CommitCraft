# 把 GitHub 统计数据锻造成 Minecraft 风格的像素风 SVG的服务。

<div align="center">

  <a href="https://github.com/WJZ-P/CommitCraft/graphs/contributors">
    <img src="https://img.shields.io/github/contributors/WJZ-P/CommitCraft.svg?style=flat-square" alt="Contributors" style="height: 30px">
  </a>
  &nbsp;
  <a href="https://github.com/WJZ-P/CommitCraft/network/members">
    <img src="https://img.shields.io/github/forks/WJZ-P/CommitCraft.svg?style=flat-square" alt="Forks" style="height: 30px">
  </a>
  &nbsp;
  <a href="https://github.com/WJZ-P/CommitCraft/stargazers">
    <img src="https://img.shields.io/github/stars/WJZ-P/CommitCraft.svg?style=flat-square" alt="Stargazers" style="height: 30px">
  </a>
  &nbsp;
  <a href="https://github.com/WJZ-P/CommitCraft/issues">
    <img src="https://img.shields.io/github/issues/WJZ-P/CommitCraft.svg?style=flat-square" alt="Issues" style="height: 30px">
  </a>

</div>

<br>

<p align="center">
  <img src="public/icon.svg" alt="CommitCraft" width="120" height="120">
</p>

<h1 align="center">Commit Craft</h1>

<p align="center">
  <a href="./README.md">中文</a>
  ·
  <a href="./README.en.md">English</a>
</p>

<p align="center">
  <a href="https://commit-craft.wjz-p.workers.dev/">查看 Demo</a>
  ·
  <a href="https://github.com/WJZ-P/CommitCraft/issues">报告 Bug</a>
  ·
  <a href="https://github.com/WJZ-P/CommitCraft/issues">提出新特性</a>
</p>

<br>

<p align="center">
  <a href="https://www.minecraft.net/zh-hans/store/minecraft-deluxe-collection-pc">
    <img src="markdown/minecraft-2018-10-01_14.10.43.png" alt="Minecraft">
  </a>
</p>
<p align="center" style="font-size: 14px; font-style: italic; color: #888;">“曲终人散，黄粱一梦。玩家开始了新的梦境。玩家再次做起了梦，更好的梦。玩家就是宇宙。玩家就是爱。”</p>
<h3 align="center">“你就是那个玩家。”</h3>
<h1 align="center">“醒来吧。”</h1>
<p align="right"><sub>——《终末之诗》</sub></p>

## 🖥️ 网站主页(点击图片跳转)

<p align="center">
  <a href="https://commit-craft.wjz-p.workers.dev/">
    <img src="markdown/mainPage_zh.png" alt="网站主页" width="90%">
  </a>
</p>

## ✨ 功能特性

| 模块 | 说明 |
|:---:|:---|
| 🗺️ **贡献地图** | 将年度贡献热力图转换为 Minecraft 风格等距地形地图，高度和矿石随提交量变化 |
| 🏳️ **旗帜大厅** | 根据 GitHub 统计数据生成战绩旗帜，支持拖动旋转视角 |
| 🪪 **玩家护照** | 生成玩家护照卡片，支持自定义个性签名 |
| 📦 **仓库卡片** | 展示仓库名称、描述、语言与热度信息，支持中英文混合导出 |

所有输出均为 **SVG 格式** —— 清晰缩放、易于嵌入网页和 README。

### 🗺️ 贡献地图

<p align="center">
  <a href="https://commit-craft.wjz-p.workers.dev/">
    <img src="https://commit-craft.wjz-p.workers.dev/api/map/wjz-p.svg" alt="Contribution Map" width="90%">
  </a>
</p>

### 🪪 玩家护照

<p align="center">
  <a href="https://commit-craft.wjz-p.workers.dev/">
    <img src="https://commit-craft.wjz-p.workers.dev/api/card/wjz-p.svg?quote=Craft+your+commits!" alt="Player Passport" width="90%">
  </a>
</p>

### 🏳️ 旗帜大厅

<p align="center">
  <img src="https://commit-craft.wjz-p.workers.dev/api/banner/wjz-p/commits.svg" alt="Commits Banner" width="22%">
  <img src="https://commit-craft.wjz-p.workers.dev/api/banner/wjz-p/stars.svg" alt="Stars Banner" width="22%">
  <img src="https://commit-craft.wjz-p.workers.dev/api/banner/wjz-p/prs.svg" alt="PRs Banner" width="22%">
  <img src="https://commit-craft.wjz-p.workers.dev/api/banner/wjz-p/repos.svg" alt="Repos Banner" width="22%">
</p>

### 📦 仓库卡片

<p align="center">
  <a href="https://github.com/WJZ-P/CommitCraft">
    <img src="https://commit-craft.wjz-p.workers.dev/api/repo/WJZ-P/CommitCraft.svg" alt="Repo Card" width="90%">
  </a>
</p>

## 📖 背景

本项目最初基于 **Next.js** 框架开发，原计划部署到 Vercel。后来考虑到 **Cloudflare Workers** 的免费额度更加慷慨（每日 10 万次请求免费），决定将项目迁移至 [vinext](https://github.com/nicomatsakis/vinext)（Vite + Next.js on Cloudflare）框架，以便无缝部署到 Cloudflare Workers 上，在保持 Next.js 开发体验的同时享受 CF 的免费托管政策。

## 🚀 快速体验 

访问[在线站点](https://commit-craft.wjz-p.workers.dev/)，在输入框中填入：

- **GitHub 用户名** （如 `wjz-p`）→ 生成 Contribution Map、Banner Hall、Player Passport
- **仓库短格式** （如 `vercel/next.js`）→ 生成 Repo Card
- **仓库完整链接** （如 `https://github.com/vercel/next.js`）→ 自动解析并生成 Repo Card

点击 **CRAFT** 即可生成，每个视图支持 **下载 .SVG** 并提供可复制的 API Endpoint 用于嵌入。

**Stars 统计范围**：玩家护照和 Stars 旗帜显示个人仓库与本人担任 **Owner** 的组织公开仓库的获星总数。按仓库 ID 去重，不增加个人仓库数。可在 `/api/contributions/{username}` 的 `stats` 中核对个人（`personalStars`）、组织（`organizationStars`）和总数（`totalStars`）。

## 📡 API / 嵌入用法

生成的 SVG 可以通过以下 API 端点直接嵌入到 README 或网页中：

```
# 贡献地图
https://commit-craft.wjz-p.workers.dev/api/map/{username}.svg

# 贡献地图（开启动画，不建议在 README 中使用 —— GitHub 将 SVG 渲染为 <img>，浏览器禁止 GPU 加速，数百个动画元素会导致严重卡顿）
https://commit-craft.wjz-p.workers.dev/api/map/{username}.svg?animate=true

# 玩家护照（支持自定义签名）
https://commit-craft.wjz-p.workers.dev/api/card/{username}.svg?quote=Your+Quote+Here

# 旗帜大厅（支持旋转角度）
https://commit-craft.wjz-p.workers.dev/api/banner/{username}/{statId}.svg?rotation=30

# 仓库卡片
https://commit-craft.wjz-p.workers.dev/api/repo/{owner}/{repo}.svg
```

在 Markdown 中嵌入：

```markdown
![Contribution Map](https://commit-craft.wjz-p.workers.dev/api/map/username.svg)
![Player Passport](https://commit-craft.wjz-p.workers.dev/api/card/username.svg?quote=Your+Quote+Here)
![Banner](https://commit-craft.wjz-p.workers.dev/api/banner/username/statId.svg?rotation=30)
![Repo Card](https://commit-craft.wjz-p.workers.dev/api/repo/owner/repo.svg)
```

## 🛠️ 技术栈

- **框架**：[Next.js](https://nextjs.org/) (App Router) + [React 19](https://react.dev/)
- **构建 & 部署**：[vinext](https://github.com/cloudflare/vinext) + [Cloudflare Workers](https://workers.cloudflare.com/)
- **样式**：[Tailwind CSS 4](https://tailwindcss.com/)
- **国际化**：[next-intl](https://next-intl.dev/)（中文 / 英文）
- **像素字体**：Minecraft Font + [Zpix](https://github.com/SolidZORO/zpix-pixel-font)（中文像素字体）
- **SVG 生成**：服务端 SVG 模板 + [opentype.js](https://opentype.js.org/) 字体烘焙

## 📦 本地开发 / Local Development

```bash
# 克隆仓库
git clone https://github.com/WJZ-P/CommitCraft.git
cd CommitCraft

# 安装依赖
npm install

# 创建环境变量（需要 GitHub Token）
echo "GITHUB_TOKEN=your_github_token_here" > .env.local

# 启动开发服务器
npm run dev
```

> 💡 请在服务端配置 [GitHub Personal Access Token](https://github.com/settings/tokens)，不要写进公开链接。仅对 Token 所属账号自动识别 Owner 角色，经典 Token 建议启用 [`read:org`](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps#available-scopes)。

部署者可在 `wrangler.jsonc` 的 `vars.STAR_OWNER_ORGS` 中登记已核实的 Owner，本地使用同名 JSON 环境变量。键为小写登录名，`userId` 是用户数字 ID，`orgIds` 是组织的 GitHub `node_id` 列表。组织公开仓库与个人数据一起查询。角色接口不可用时采用部署者确认的归属；若 GitHub 明确返回普通成员或待接受邀请则不计。改名或转让组织后请更新配置。

若组织的 [Token 有效期策略](https://docs.github.com/en/organizations/managing-programmatic-access-to-your-organization/setting-a-personal-access-token-policy-for-your-organization) 等原因导致组织数据缺失，服务会通过 GitHub 公开 API 核对已登记组织的公开成员关系，仅补计该组织自有的公开仓库。此查询不发送 Token，可能受匿名限流影响。

## ☁️ 部署

项目基于 vinext 构建，原生支持 Cloudflare Workers 部署：

```bash
# 构建
npm run build

# 部署到 Cloudflare Workers
npm run deploy
```

部署前请在 Cloudflare Dashboard 中设置 `GITHUB_TOKEN` 密钥。

## 🌐 国际化

支持中文和英文，通过页面右上角按钮切换。语言偏好保存在 Cookie 中。

## 📝 许可

由 [WJZ_P](https://github.com/WJZ-P) 用 ❤️ 打造 | 非 Minecraft 官方产品。

## ©️ 版权说明

该项目签署了 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 授权许可，详情请参阅 [LICENSE](LICENSE)。

## ⭐ Star 历史


**如果你喜欢这个项目，请给个 ⭐ 吧(๑>◡<๑)！**

[![Stargazers over time](https://starchart.cc/WJZ-P/CommitCraft.svg?variant=adaptive)](https://starchart.cc/WJZ-P/CommitCraft)

---