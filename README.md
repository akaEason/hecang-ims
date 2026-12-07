# 禾仓 · 进销存

青禾商行的库存与单据演示系统（虚构商户，非真实公司）。界面按已验收的稿实现，系统「今日」固定为 **2026-12-07**。

运行环境建议使用 **Node.js 20 或 22 LTS**。数据在 PostgreSQL 里，由一个长驻的 Fastify 进程提供接口。生产环境由同一进程托管前端构建产物。可以部署到自己的云服务器，或 Render 一类提供长驻 Web 服务和 PostgreSQL 的平台。源码已作为公开作品集发布；本仓库仍不自动创建云资源。

## 环境变量

复制 `.env.example` 为 `.env`，再按其中的说明填写。至少需要：

| 变量 | 作用 |
| --- | --- |
| `DATABASE_URL` | PostgreSQL 连接串。本地库名和账号与 `docker-compose.yml` 一致 |
| `JWT_SECRET` | 登录令牌密钥，至少 16 个字符 |

可选：`PORT`（本地默认 3780，生产平台一般会注入）、`HOST`（本地默认 `127.0.0.1`，生产默认 `0.0.0.0`）、`NODE_ENV`（`production` 时托管前端）。

不要把 `.env` 提交到仓库，也不要把真实连接串或密钥写进代码。程序没有内置连接串或密钥。

## 本机启动

先安装 Node.js 20 或 22，以及 Docker。

```bash
cp .env.example .env
docker compose up -d
npm install
npm run dev
```

- 前端：<http://127.0.0.1:5173>
- 接口：<http://127.0.0.1:3780>
- 开发时，前端把 `/api` 代理到本机接口。页面里的请求使用相对路径 `/api/...`

首次启动会在空库上自动建表并写入主演示数据。

## 演示账号

| 角色 | 账号 | 密码 | 说明 |
| --- | --- | --- | --- |
| 管理员 | `chenqiming` | `hecang2026` | 陈启明，登录页已预填账号 |
| 业务员 | `zhouwanqing` | `hecang2026` | 周晚青，可开单、查看，不能改商品、不能进账号页 |
| 停用 | `linxiaozhou` | `hecang2026` | 林小舟，无法登录 |

业务员打开「账号与角色」，或直接进入新建 / 编辑商品，会看到无权限页。管理员的操作日志有删除操作；业务员只能查看。

## 重置数据

先停掉正在运行的 `npm run dev`（或 `npm start`），确认已经配置 `DATABASE_URL`，再执行：

```bash
npm run seed
```

然后重新 `npm run dev`。重置后回到主演示状态：尚未新建「心相印纸巾」（没有 `HC-ZZ-007`），今日入库 25 箱 / ¥1,355.00，今日出库 13 箱 / ¥848.00，结存为清风 42、蓝月亮 18、立白 65、好丽友 8、洁成 56、维达 40。

## 生产启动

同一套 Node 进程：先构建前端，再启动服务。服务监听 `PORT`，并同时提供 `/api` 和页面。

```bash
npm install
npm run build
npm start
```

`npm start` 以生产模式运行。浏览器继续请求相对路径 `/api/...`，不要写死 `http://127.0.0.1:3780`。

用 Docker 跑应用镜像时，数据库仍由 `DATABASE_URL` 指向。`Dockerfile` 使用 Node 22。`render.yaml` 只是一份 Web Service + PostgreSQL 的蓝图，方便以后手工部署，发布源码时不会自动执行它。

## 目录

- `web/`：Vite + React + TypeScript 前端
- `server/`：Fastify + PostgreSQL（`pg`）后端，表结构在 `server/src/schema.ts`，启动时自动迁移
- `docker-compose.yml`：本地 PostgreSQL
- `scripts/accept.mjs`：可重复运行的验收脚本
- `web/public/fonts/`：本地 Noto Sans SC 与 IBM Plex Sans（woff2）

过账在同一个数据库事务里更新单据状态、库存结存、库存流水和操作日志。任一步失败整单回滚。销售数量超过结存时返回 HTTP 409 `insufficient_stock`，结存不变。并发出库使用 `UPDATE ... WHERE qty_on_hand = 期望值`，影响行数不是 1 则视为冲突或库存不足，不会超卖。

库存流水默认展示验收稿中的 8 条演示片段；更早单据的结存快照记在单据明细上。新过账的流水会继续追加。

## 验收

数据库已启动、`.env` 已配置，并且 3780 / 3795 端口空闲时：

```bash
npm run accept
```

脚本会重置演示数据，检查登录、工作台数字、过账、库存不足、并发不超卖、权限、导入导出，以及生产形态（构建后的页面和 `/api` 由同一个 Node 进程提供）。它只连接 `DATABASE_URL` 指向的库，不会连接云数据库。
