# 部署参考（2 核 2G Linux）

本目录仅提供生产部署示例，不影响本地开发。

## 1. 环境变量
将根目录 `.env.example` 复制为 `.env` 并填写：
- `PORT` / `DATABASE_URL` / `SYNC_TZ`
- `ENABLE_CRON=true`（开启定时抓取、错峰 AI 加工与每日运行日志清理）
- `ADMIN_TOKEN`（管理员后台登录与手动触发同步密码）
- `GITHUB_TOKEN`（可选，提高 GitHub API 限额，拉取热点与 README/目录树更稳）
- `TIANAPI_KEY`（可选，国内天聚数行新闻源 Key）
- `AI_BASE_URL` / `AI_API_KEY` / `AI_MODEL`（OpenAI 兼容接口；留空 `AI_API_KEY` 则自动跳过 AI 加工）
- `AI_CONCURRENCY` / `AI_REQUEST_INTERVAL_MS` / `AI_BATCH_LIMIT`（适配免费档限速）
- `FETCH_PROXY_URL`（可选，若服务器直连海外源超时，请结合系统代理或部署环境配置）

> 注意：`.env` 已在 `.gitignore` 中忽略，切勿提交真实密钥。

## 2. 构建与初始化
```bash
pnpm install --frozen-lockfile
pnpm build
pnpm db:setup
```

## 3. systemd 启动
```bash
sudo cp deploy/deservehy.service /etc/systemd/system/deservehy.service
# 按实际部署目录与 Node/pnpm 路径修改 WorkingDirectory / ExecStart / User
sudo systemctl daemon-reload
sudo systemctl enable --now deservehy.service
```

## 4. Nginx 反向代理
参考 `deploy/nginx.conf.example`，务必保留：
```nginx
proxy_set_header X-Forwarded-For $remote_addr;
```
以防止伪造 `X-Forwarded-For` 绕过 `/api/admin/login` 限流。

## 5. 每日 SQLite 在线备份（WAL 无需停服）
使用 `crontab -e` 添加（每天凌晨 3:30 备份，自动只保留最近 7 份）：
```cron
30 3 * * * cd /opt/deservehy-hub && pnpm db:backup >> /var/log/deservehy-backup.log 2>&1
```
