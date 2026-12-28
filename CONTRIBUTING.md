# Contributing

Bug reports should include the DSH version, Node version, selected image provider & model, and the complete redacted tool error. Never include an API key.

Before opening a pull request, run:

```sh
pnpm install
pnpm run typecheck
pnpm test
pnpm run build
pnpm run pack:check
```

Keep provider adapters in `src/google.ts` and `src/openai-compatible.ts`, shared constants in `src/shared.ts`, DSH registration in `src/index.ts`, and browser presentation in `src/client/index.tsx`.


## Maintainer notes

Saving settings on modern DSH requires the actually loaded `@deepseek-ai/schemastery >=3.19.0 <4`. The card distinguishes loading, missing host forms, remote connections that cannot persist, and incompatible schemas. Legacy DSH settings interfaces are retained. Check the dependencies resolved in the plugin profile when updating, as well as those in the source checkout.

`pack:check` requires network access. It installs the current build's tarball and pinned published DSH 0.2.2-rc.5 / React 18 and DSH 0.3.0-rc.4 / React 19 settings services in a temporary directory, then uses real React rendering to verify card state, the bundled save handler, profile file persistence, a fresh form, host restart, and actionable refusal with old schemastery. Image APIs, browser DOM, and RPC transport are outside this test.

### 维护者说明（中文）

新 DSH 的设置保存需要实际加载的 `@deepseek-ai/schemastery >=3.19.0 <4`。设置卡会区分加载中、宿主未提供设置、远程连接不可保存及依赖不兼容；旧 DSH 的设置接口仍保留。更新依赖时应检查插件所在 profile 的实际依赖，而不只检查源码目录。

`pack:check` 需要网络，会在临时目录安装当前构建的插件 tarball 和指定版本的 DSH 0.2.2-rc.5 / React 18 和 DSH 0.3.0-rc.4 / React 19 设置服务，通过真实 React 渲染验证卡片状态和保存处理、配置文件写入、重新打开表单和宿主重启后的读取，并验证旧 schemastery 的明确拒绝提示。图片 API、浏览器 DOM 和 RPC 传输不属于此测试；

React、JSX 运行时、React DOM 和 React DOM Client 由宿主提供。请保持这些模块在 tsdown 的外部依赖列表中。DSH 加载单个 client.js，画布使用动态导入延迟初始化。图库与工作台通过 lazy-canvas.tsx 访问画布，避免在插件启动时加载编辑器。

## npm 标签发布

唯一正式发布入口为 `.github/workflows/npm-publish.yml`。本地只准备版本和说明，禁止本地发布、移动已有标签或重复上传 npm 已接收的版本。

### 首次配置

- 在 GitHub 创建 `npm-publish` Environment，限制部署来源为受保护的版本标签，并限制谁可以创建、修改和删除 `v*` 标签。
- 在 [npm 包设置](https://www.npmjs.com/package/dsh-metaontic-image/access) 绑定 GitHub Actions Trusted Publisher。组织或用户填 `wxsimon2022`，仓库填 `dsh-metaontic-image`，文件名填 `npm-publish.yml`，环境填 `npm-publish`。授权 publish 和 dist-tag，使用 OIDC，无需长期 Token。

### 正式发版

1. 获得发版授权后检查最新 master、远端标签、Actions 和 npm Versions（含审核中版本）。一次只推一个新标签。以 npm 最高正式版为基准严格递增，例如 0.0.99 → 0.1.0、0.9.99 → 1.0.0。
2. 同步修改 package.json 的 version 和 releaseNotes（version、prerelease 为 false、publishedAt 为本次 ISO 时间、items 仅用「新增：」和「优化：」，正文共最多 100 字）。提交并合入 master。pnpm 锁文件无根包版本字段，无依赖变化时不改锁。
3. 在更新后的干净 master 执行以下命令。校验脚本只读，最后一行才触发正式发布。

```bash
set -e
git switch master
git pull --ff-only origin master
test -z "$(git status --porcelain)"
test "$(git rev-parse HEAD)" = "$(git rev-parse origin/master)"
tag="v$(node -p "require('./package.json').version")"
npm run release:check -- "$tag"
node scripts/release.mjs registry "$tag"
git tag -a "$tag" -m "$tag"
git push origin "refs/tags/$tag"
```

### 验收与恢复

- verify 使用 Node 22、pnpm 11.7.0 和冻结锁文件，检查标签所属分支、版本、说明、类型、测试、构建及两套 DSH 安装。该任务没有 OIDC 写权限。
- publish 再查 npm 版本，只上传 verify 验收过的同一份 tgz。发布和收尾均使用 Node 22 与 npm 11.21.3。
- finalize 等待公开版本，核对 SHA512，必要时补推 latest 并复查。仅当内容一致且 latest 指向目标版本才算成功。
- 上传后如审核超时或 latest 未生效，先检查 npm 审核状态和 dist-tag 权限，公开后仅重跑失败的 finalize。产物保留 7 天。若上传状态不明，先查 npm，切勿直接重跑全部任务。
