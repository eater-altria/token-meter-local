# @eater-altria/token-meter-local

DSH（DeepSeek Harness）Token 用量统计插件。

## 功能

- **实时统计**：Host 半端通过 `llm/stream` 瀑布事件拦截每一次流式模型调用（普通对话、会话标题生成、上下文压缩、子代理等全部生效），在终端 `usage` chunk 到达时折叠进聚合。
- **全会话覆盖、删除免疫**：统计写入独立的 `token_meter_local` 存储域（DSH 共享存储后端），完全不依赖会话日志 —— 会话归档、删除后数据依然保留。
- **设置页「Token 用量」tab**：
  - 时间区间切换：今日 / 近 7 天 / 近 30 天 / 全部；
  - 指标卡：总消耗、输入（读取）、输出（写入，含推理）、缓存命中（含命中率）、缓存写入、调用次数；
  - GitHub 贡献度风格热力图：近 53 周每日消耗，消耗越多瓷砖越蓝（绝对阈值阶梯：100 万 / 1000 万 / 1 亿）；
  - 会话消耗排行（含已归档 / 已删除会话），每 5 秒自动刷新；
  - 一键清空全部统计（二次确认）。

## 目录结构

```
token-meter-local/
├── package.json       # 包声明 + dsh.bundle / dsh.client 元数据
├── cordis.patch.yml   # 向 profile 组合插入 token-meter-local 行
└── lib/
    ├── index.js       # Host 半端：llm/stream 拦截 + token_meter_local 域 + HTTP 路由
    └── client.js      # 浏览器半端：设置页 Token 用量 section（ModuleLoader bundle）
```

## 安装

通过 npm 安装到你的 DSH profile（以 `web` 为例）：

```sh
dsh plugin --profile web add @eater-altria/token-meter-local
# 重启 profile 后生效（客户端 bundle 随 web 构建产出）
```

卸载：

```sh
dsh plugin --profile web remove @eater-altria/token-meter-local
```

统计数据保留在 `token_meter_local` 存储域中，卸载重装后仍在。

也可以直接从本地目录安装（开发调试）：

```sh
dsh plugin --profile web add /path/to/token-meter-local
```

## API（loopback-only）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/token-meter-local/stats` | 全部按天记录 + 全部按会话记录 |
| POST | `/api/token-meter-local/reset` | 清空全部统计 |

## 数据模型

- `days` 表：`YYYY-MM-DD` → `{ input, output, cacheRead, cacheWrite, reasoning, calls }`
- `sessions` 表：`sessionId` → 上述字段 + `{ provider, model, purpose, firstAt, lastAt }`

口径说明（与 dsh-llm 的 `TokenUsage` 一致）：`input` 为**未命中缓存**的输入，缓存读取/写入分别计入 `cacheRead`/`cacheWrite`，总消耗 = 四者之和；`reasoning` 是 `output` 的子集。
