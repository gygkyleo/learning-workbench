# 学习工作台

小学数学错题本 + 知识图谱。浏览器打开即用，数据存在云端 PostgreSQL（Neon），按账号隔离。

> **云端部署**：本应用已适配阿里云函数计算（FC）Web 函数形态，见 [docs/FC_DEPLOY.md](docs/FC_DEPLOY.md)（含控制台步骤、环境变量、打包命令 `npm run package`）。

## 功能

- **驾驶舱**：知识点、单元、题库/记录数、今天到期数，掌握分布与 12 册课程卡片
- **知识图谱**：原生 SVG 网状图，按单元分列、箭头表示先修关系，支持缩放、拖动、搜索定位、只看薄弱链路；可切 12 册或全学段总览
- **错题排队**：每道错题按 +1 / +3 / +7 / +14 天排四轮到期日，今天命中的格子高亮
- **知识点 / 题库 / 作答记录**：可搜索筛选；作答记录页有「记一笔」，用题库里写死的答案做字符串比对，判错必须选错因
- **账号体系**：注册/登录，数据按账号隔离；未登录显示内置演示副本，只读

## 技术栈

- Node.js + Express，无前端构建步骤（原生 ES Module + CSS）
- PostgreSQL（`pg`），服务启动时自动建表
- 认证：scrypt 密码哈希 + HMAC 签名 Cookie
- 部署：阿里云 FC Web 函数（Zip 包）或 Dockerfile，见 docs/FC_DEPLOY.md

## 本地运行

```bash
npm install
cp .env.example .env   # 填入 DATABASE_URL 与 SESSION_SECRET
npm start              # http://localhost:3000
```

环境变量：

| 变量 | 说明 |
| --- | --- |
| `DATABASE_URL` | PostgreSQL 连接串，需带 `sslmode=require`（Neon 默认） |
| `SESSION_SECRET` | 会话签名密钥，生产环境请改成随机长字符串 |
| `PORT` | 监听端口，默认 3000 |

## 数据

`seed/data.js` 里是人教版（2024 年版，按 2022 版课标修订）小学数学 1~6 年级 12 册的演示数据：

- 92 个单元、255 个知识点、293 条先修关系
- 36 条课程标准教学化摘录（非原文）
- 15 道题、19 条虚构作答记录（基准日 2026-12-03）

单元目录与课标条目为教学化整理，使用前请对照孩子手里的课本核对；换成真实孩子数据前，请先确认数据存在云端这件事。

`npm run check` 会校验前置编号是否存在、有无环、题目与知识点是否关联、错题是否填了错因。

## 目录

```
server.js          Express 服务：建表、认证、数据 API、导出
seed/data.js       课程目录 / 课标 / 题库 / 作答记录演示数据
scripts/validate.js 数据自检
scripts/package.sh FC 部署打包脚本（产出 code.zip）
public/            前端（index.html、styles.css、js/）
docs/FC_DEPLOY.md  阿里云 FC 部署指南
Dockerfile         容器构建（FC 镜像部署备选）
```
