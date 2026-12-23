# GitHub Pages 零服务器部署指南（全自动定时更新）

无需购买服务器，**GitHub Actions** 会每 6 小时自动帮你抓新闻、用百度翻译翻好、用智谱免费 GLM 解析 GitHub 热点导读，并自动发布到 **GitHub Pages**。

## 只需 3 步（约 3 分钟）

### 第 1 步：把代码推到 GitHub 仓库
- 建议仓库命名为 `deservehy-hub`（访问地址为 `https://<你的用户名>.github.io/deservehy-hub/`）
- 或命名为 `<你的用户名>.github.io`（访问地址为 `https://<你的用户名>.github.io/`）
- 工作流会自动识别仓库名并设置正确路径。
- **注意**：本地 `.env` 与 `data/` 已在 `.gitignore` 中排除，不会被提交上去。

### 第 2 步：在仓库 Secrets 填入 3 个 Key
打开仓库 → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**，逐个添加：

| Secret 名称 | 填入内容 | 必填 |
| :--- | :--- | :--- |
| `AI_API_KEY` | 智谱 GLM API Key（仅用于 GitHub 热点解析；默认主 `glm-4.7-flash`、限流自动回退同账号免费 `glm-4-flash-250414`） | 可选 |
| `BAIDU_TRANSLATE_APPID` | 百度翻译 APPID（用于新闻中英双语翻译） | 可选 |
| `BAIDU_TRANSLATE_KEY` | 百度翻译 API Key | 可选 |
| `TIANAPI_KEY` | 天聚数行国内新闻 Key | 可选 |

> 不使用 DeepSeek，也无需额外填 `GITHUB_TOKEN`（GitHub Actions 会自动注入）。

### 第 3 步：打开 GitHub Pages 开关
1. 打开仓库 → **Settings** → **Pages**；
2. 在 **Build and deployment → Source** 下拉框选择 **GitHub Actions**；
3. 切到仓库 **Actions** 标签页，点 **Deploy GitHub Pages** → **Run workflow** 触发首次发布，约 1～2 分钟即可访问。

## 日常怎么维护？
- **完全不用管**：之后每天北京时间 **02:00 / 08:00 / 14:00 / 20:00** 自动更新。
- **想增改个人项目**：直接在 GitHub 网页编辑仓库里的 `config/projects.json` 并提交，会自动重新发布。
- **想马上刷新一次数据**：在 **Actions → Deploy GitHub Pages** 点 **Run workflow**。
- **本地开发不受影响**：电脑上继续用 `pnpm dev:server` + `pnpm dev:web` 或桌面启动脚本即可，完整保留 `/admin` 工作台。
