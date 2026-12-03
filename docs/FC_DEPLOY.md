# 阿里云函数计算（FC）部署指南

本应用是「一个函数包整个 Express」的 Web 函数形态。无需改代码，按下面步骤部署。

## 一、控制台部署（推荐首次使用）

### 1. 前置
- 阿里云账号完成**实名认证**（个人认证即可，无需信用卡）
- 开通函数计算服务：https://fcnext.console.aliyun.com （首次进入会提示开通，开通本身免费）

### 2. 创建函数
控制台 → 函数 → 创建函数：
- **创建方式**：Web 函数（“使用标准 Runtime 运行您的 Web 应用”）
- **函数名称**：`learning-workbench`（随意）
- **运行环境**：`Node.js 20`（或 Docker 部署，见下节）
- **代码上传方式**：Zip 包上传（用 `npm run package` 生成，见下节）
- **监听端口**：`9000`（代码会自动读 `FC_FUNCTION_NAME` 环境变量切换到 9000；若运行时未注入该变量，在环境变量里加 `PORT=9000`）
- **请求处理程序类型**：无需填（Web 函数不要求 handler）
- **执行超时时间**：`60` 秒（首次注册会触发批量灌数据，连美国区 Neon 一次事务约 3 秒，留余量）
- **内存**：`512` MB 够用，可再降
- **实例并发度**：`1`（应用自带连接池，多并发会放大 Neon 连接数）

### 3. 环境变量（函数配置 → 环境变量）
| Key | Value |
| --- | --- |
| `DATABASE_URL` | Neon 连接串（`postgresql://neondb_owner:***@ep-crimson-meadow...neon.tech/neondb?sslmode=require&channel_binding=require`） |
| `SESSION_SECRET` | 自定一串随机长字符串（本地 .env 里的值或重新生成均可） |
| `PORT` | `9000`（保险起见显式配上） |

### 4. 触发器 / 访问
- 函数详情 → 触发器 → 创建：**HTTP 触发器**，认证方式选**免认证**（应用自带账号体系）
- 部署完成后得到 `https://<account-id>.<region>.fcapp.run/...` 形式的地址，浏览器直接访问
- 自定义域名：在函数计算域名管理里绑定（自动配 HTTPS 证书）

## 二、打包

```bash
npm run package     # 生成 code.zip（含 node_modules，FC 上传 zip 不能在线装依赖）
```

> Zip 里包含 `server.js`、`public/`、`seed/`、`node_modules/`。`.env` 不会打进包，配置一律通过控制台环境变量。

## 三、Docker 备选方案

FC 也支持容器镜像部署（函数计算 → 创建函数 → 容器镜像）。仓库自带 `Dockerfile`，把镜像推到阿里云容器镜像服务（ACR，个人版免费）再关联即可。适合后续要做锁版本/缓存优化时再切换，Zip 方式先行最省事。

## 四、费用参考（个人用量级）

FC 按量计费：月免费额度含 100 万次调用、400,000 GB-秒；本项目页面一次打开约几次调用，个人日常记录属于免费额度内。Neon 免费档同侧不动。

## 五、常用排查

| 症状 | 处理 |
| --- | --- |
| 函数起不来 | 日志里找 `缺少 DATABASE_URL`——环境变量没配上 |
| 打开首页 502 | 检查端口：日志若显示 `:3000`，说明 PORT 环境变量没写 9000 |
| 注册超时 | 执行超时时间调到 60s；确认连接串带 `sslmode=require` |
| 数据没灌进去 | 日志查 `seedUser` 报错；多为连接串密码错或 Neon 休眠（首次访问会唤醒，约 0.5~1s） |
| 改了代码想更新 | 重新 `npm run package` → 控制台代码处上传新 zip，或在 fcapp 项目目录用 Serverless Devs `s deploy` |

## 六、当前线上形态（2026-12-04）

- 函数地域：**ap-southeast-1（新加坡）**——选择海外地域是为了免 ICP 备案绑定自定义域名
- 自定义域名：`http://www.surain-workbench.abrdns.com`（ClouDNS 免费 zone，CNAME → `1084177568202946.ap-southeast-1.fc.aliyuncs.com`）
- 免费域名（abrdns.com）无法完成 ICP 备案，因此国内地域（cn-hangzhou 等）不可绑定自定义域名；已删除 cn-hangzhou 旧函数
- 需要改 CNAME 时登录 ClouDNS（surain215@qq.com）操作；域名 DNS 由 ns71–ns74.cloudns.* 四台权威提供
- HTTPS：后续可在阿里云数字证书服务申请免费证书（域名需 DNS 验证，TXT 记录加到 ClouDNS），然后在 `.deploy.yaml` 的 customDomain 增补 certConfig 后重新部署
