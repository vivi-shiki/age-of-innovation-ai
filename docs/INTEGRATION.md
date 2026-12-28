# Age of Innovation AI 接入方式详细说明文档

本文档面向两类开发者：
1. **接入 `age-of-innovation` 官方服务端 / 工作台**（零代码改动的即插即用部署与热切换）；
2. **第三方项目或自定义推理引擎接入**（HTTP API 调用、Rust/WASM 与 TypeScript 编程接口、以及独立解析 JSON 权重的前向计算规格）。

---

## 1. 目录与文件校验

克隆或下载权重后，务必先校验 SHA-256 防止文件截断：

```bash
# Linux / macOS / Git Bash
sha256sum -c SHA256SUMS.txt
```

```powershell
# Windows PowerShell
Get-FileHash .\models\legacy\fast-v14-iter0150-champion.json, .\models\vnext\vnext-v3-iter0005-champion.json
```

对应校验值：
- `models/legacy/fast-v14-iter0150-champion.json`：`06aff0e867107e036bab371ba51c30f6d67791aa2292cf2d1372e30d64c1b458`（`39,660,318 B`）
- `models/vnext/vnext-v3-iter0005-champion.json`：`eb446c840d3aa99753b3617444abff634f337d934e631ef248cff53b760ab317`（`33,314,568 B`）

---

## 2. 接入方式一：挂载到 `age-of-innovation` 服务端（推荐）

`age-of-innovation` 服务端统一从 `$AOI_MODELS_DIR/grandmaster-net.json` 读取权重（未设置环境变量时默认读取 `server/models/grandmaster-net.json`），并由底层统一零导入 Rust/WASM 内核自动识别架构类型（`fast-v14` 走 `load_model` 策略+价值网络，`vnext-v3` 走 `VnextBundle::from_json_bytes` 语义张量价值包）。

### 2.1 环境变量说明

| 环境变量 | 推荐值 | 说明 |
| :--- | :--- | :--- |
| `AOI_MODELS_DIR` | `/opt/age-of-innovation/models` | 存放 `grandmaster-net.json` 的目录路径 |
| `AOI_KERNEL` | `rust`（默认） | `rust` 使用零导入 WASM 流式装载与推理；`shadow` 双算对照；`ts` 纯 TS 回退 |
| `AOI_REQUIRE_NEURAL` | `1` | 生产推荐设为 `1`：若权重缺失或校验失败直接拒绝启动，防止静默退回启发式 |
| `AOI_SKIN_DIR` | 指向图包目录 | 可选，前端桌面静态贴图目录（与 AI 权重解耦） |

### 2.2 本地开发启动

```bash
# 准备模型目录并放入所选权重
mkdir -p ./local-models
cp ../age-of-innovation-ai/models/legacy/fast-v14-iter0150-champion.json ./local-models/grandmaster-net.json

# 构建统一 WASM 内核（首次或 Rust 变更后）
npm run kernel:build

# 启动服务端
AOI_KERNEL=rust AOI_REQUIRE_NEURAL=1 AOI_MODELS_DIR=./local-models npm run server
```

### 2.3 Docker Compose 生产挂载与原子热替换

在 `compose.yml` 中以只读卷挂载模型目录（建议容器内存限制至少 `512m`；采用 `AOI_KERNEL=rust` 零 JS 堆常驻加载后，38 MB `fast-v14` 模型稳定运行内存仅约 `130–150 MiB`）：

```yaml
services:
  aoi:
    image: deploy-aoi:latest
    environment:
      AOI_KERNEL: rust
      AOI_REQUIRE_NEURAL: "1"
      AOI_MODELS_DIR: /app/models
    volumes:
      - /opt/age-of-innovation/models:/app/models:ro
    mem_limit: 512m
```

热切换模型（例如在 `fast-v14` 与 `vnext-v3` 之间切换）：

```bash
# 先写入同目录临时文件，再原子 mv 替换，最后仅重建主服务容器
cp vnext-v3-iter0005-champion.json /opt/age-of-innovation/models/grandmaster-net.json.tmp
mv -f /opt/age-of-innovation/models/grandmaster-net.json.tmp /opt/age-of-innovation/models/grandmaster-net.json
docker compose up -d --no-deps --force-recreate aoi

# 核验生效版本与 SHA-256
curl -s http://localhost:3000/api/ai/model-status | jq .
```

---

## 3. 接入方式二：通过 HTTP API 调用 AI 服务

适合将 `age-of-innovation` 服务端作为独立 AI 推理后端，供前端网页、桌面客户端或外部评测脚本调用。

### 3.1 查询当前模型状态

```http
GET /api/ai/model-status
```

响应字段：
- `arch`：`"fast-v14"` 或 `"vnext-v3"`（未加载模型时为 `"heuristic"`）
- `version`：版本号（如 `"ai29-fast-champion"` 或 `"vnext-0005"`）
- `stateDim` / `actionDim` / `hiddenDim` / `attnDim`：网络维度元信息
- `loaded` / `inferenceReady`：布尔值，两者均为 `true` 表示神经网络已就绪
- `sha256`：已装载权重文件的 SHA-256 摘要

### 3.2 请求单步或整局 AI 决策

```http
POST /api/ai/decide
Content-Type: application/json
```

请求体（本地对局传 `state`，联机房间传 `roomId` + `revision`）：

```json
{
  "state": { "...": "完整的 GameState（含 full 合约 47 状态）" },
  "sims": 48,
  "full": false
}
```

关键参数与限流行为：
- `sims`（可选）：搜索模拟预算，服务端强制钳制在 `[1, 96]`：
  - `fast-v14` 默认 `48`（推荐挡位：快速 `16` / 标准 `48` / 深度 `96`）；
  - `full: true` 整局快进模式下自动降为 `1`（贪心 0-ply / `paretoK=1`）。
- `full`（可选）：`false` 返回当前决策步；`true` 连续推演至终局并返回全部指令序列（上限 2400 步 / 45 秒超时）。
- **并发保护**：服务端默认最多允许 2 个并发 `/api/ai/decide` 请求，超出时返回 `HTTP 429 {"error": "AI_BUSY"}`，调用方应采用指数/线性退避重试（前端默认最多重试 5 次，间隔 `250ms * (attempt + 1)`）。

成功响应示例：

```json
{
  "command": { "type": "contract_move", "playerId": "p2", "move": { "t": "..." } },
  "commands": [ { "type": "contract_move", "playerId": "p2", "move": { "t": "..." } } ],
  "forwards": 1,
  "budget": 48,
  "backend": "neural",
  "version": "ai29-fast-champion"
}
```

---

## 4. 接入方式三：TypeScript / Rust WASM 编程接入

### 4.1 Node.js + WASM 零拷贝常驻模式（推荐）

在 `age-of-innovation` 工作区内，推荐复用 `server/ai.ts` 与 `packages/kernel/src/runtime.ts` 的零拷贝加载路径（避免在 V8 堆创建千万级 JS 数字对象）：

```ts
import { readModel, decide } from './server/ai';
import { newFull } from '@aoi/engine';

// 1. 直接将 JSON 原始字节流式写入 WASM 线性内存，只返回轻量 WasmResidentModel 句柄
const { weights, status } = readModel('/path/to/grandmaster-net.json', true);
console.log('Loaded:', status.arch, status.version, status.sha256);

// 2. 创建标准 4 人合约 47 局面并调用神经网络决策
const state = newFull({
  seed: 'demo-seed-001',
  mapVariant: '4-5p',
  includeExpansion: true,
  setupMode: 'reverse-snake-draft',
  aiSims: 48,
  players: [
    { id: 'p1', name: 'Human', controller: 'human', terrainId: 'yellow' },
    { id: 'p2', name: 'AI 1', controller: 'grandmaster', terrainId: 'brown' },
    { id: 'p3', name: 'AI 2', controller: 'grandmaster', terrainId: 'blue' },
    { id: 'p4', name: 'AI 3', controller: 'grandmaster', terrainId: 'green' },
  ],
});

const result = await decide(state, weights, false, true, 48);
console.log('Chosen move:', result.command);
```

### 4.2 纯函数 `@aoi/engine` 接口（兼容 `fast-v14` 与 `vnext-v3`）

```ts
import fs from 'node:fs';
import { parseCompactModelJson, parseGrandmasterWeights, rankFull } from '@aoi/engine';

const bytes = fs.readFileSync('/path/to/model.json');
const weights = parseGrandmasterWeights(parseCompactModelJson(bytes));

// rankFull 自动路由：
// - weights.vnext -> kernel.vnextSearch(...)，返回 vnextSeq 宏动作原子指令序列
// - weights.net (fast-v14) -> kernel.puctSearch(..., sims)，返回策略分布与最优动作
const ranked = rankFull(gameState.full!, weights.vnext ?? weights.net, 48);
```

> **性能提示**：`parseCompactModelJson` 会把所有权重数组压缩为 `Float64Array`，适合 `shadow`/`ts` 模式或测试脚本；在生产 Node 进程中请优先使用 `readModel`（直接走 WASM `loadModelBytes`），可将内存占用降低约 68%。

---

## 5. 接入方式四：独立解析 JSON 权重与网络规格

如果你希望在 Python / PyTorch / C++ / 自研 Rust 引擎中直接加载本仓库的两个权重文件，以下为完整的 JSON 结构与数学规格。

### 5.1 旧架构 `fast-v14` 规格

文件：`models/legacy/fast-v14-iter0150-champion.json`

#### 顶层 JSON 结构

```json
{
  "format": "ai29-fast-v14",
  "net": {
    "arch": "fast-v14",
    "version": "ai29-fast-champion",
    "stateDim": 2512,
    "actionDim": 252,
    "hiddenDim": 512,
    "attnDim": 64,
    "tokHex1": { "inDim": 20, "outDim": 64, "w": [...], "b": [...] },
    "hexGcn1": { "selfFc": {...}, "nbFc": {...}, "ln": { "gamma": [...], "beta": [...] } },
    "hexGcn2": { ... },
    "hexGcn3": { ... },
    "tokHex2": { "inDim": 64, "outDim": 64, "w": [...], "b": [...] },
    "stateIn": { "inDim": 1148, "outDim": 512, "w": [...], "b": [...] },
    "res1": { "fc1": {...}, "ln1": {...}, "fc2": {...}, "ln2": {...} },
    "res2": { ... },
    "res3": { ... },
    "res4": { ... },
    "polResFc1": { "inDim": 512, "outDim": 512, ... },
    "polResFc2": { "inDim": 512, "outDim": 512, ... },
    "valResFc1": { "inDim": 512, "outDim": 512, ... },
    "valResFc2": { "inDim": 512, "outDim": 512, ... },
    "valueFc1": { "inDim": 512, "outDim": 128, ... },
    "valueFc2": { "inDim": 128, "outDim": 2, ... },
    "jointValueFc1": { "inDim": 512, "outDim": 128, ... },
    "jointValueFc2": { "inDim": 128, "outDim": 10, ... },
    "actionFc1": { "inDim": 380, "outDim": 256, ... },
    "actionSelfAttn": { "dim": 256, "numHeads": 4, "wq": {...}, "wk": {...}, "wv": {...}, "wo": {...}, "ln": {...} },
    "actionSelfAttn2": { "dim": 256, "numHeads": 4, ... },
    "actionFc2": { "inDim": 256, "outDim": 512, ... },
    "policyFc1": { "inDim": 512, "outDim": 1, ... },
    "policyFc2": { "inDim": 1, "outDim": 1, ... },
    "auxFc1": { "inDim": 512, "outDim": 128, ... },
    "auxFc2": { "inDim": 128, "outDim": 4, ... }
  }
}
```

#### 前向数据流摘要

1. **张量排列约定**：所有 `Linear` 层的 `w` 为行主序扁平数组 `[outDim * inDim]`，即 $y_o = b_o + \sum_{i} w_{o \cdot \text{inDim} + i} \cdot x_i$；激活函数为 $\text{SiLU}(x) = x \cdot \sigma(x)$；`LayerNorm` 的 $\epsilon = 10^{-5}$。
2. **地图空间图卷积（HexGCN）**：
   - 输入 `state[0..2512]` 中包含 81 个陆地六角格特征（每格 20 维，小地图未用格填零）与全局非空间特征；
   - `tokHex1` (`20 -> 64`) 投影后经 3 层 `HexGCN`（自特征 `selfFc` + 邻居均值聚合 `nbFc` + 残差 + `LayerNorm`，邻接表按大地图 81 格 / 小地图 59 格区分）及 `tokHex2` (`64 -> 64`) 输出每格 64 维空间嵌入 `H[81, 64]`，与全局特征汇总拼接为 `1148` 维输入 `stateIn`。
3. **共享残差骨干与双分支**：
   - `stateIn` (`1148 -> 512`) + `res1..res4`（4 层 512d Pre/Post-LN 残差块）；
   - 策略分支 `polResFc1/2` 输出 512d 状态查询向量；价值分支 `valResFc1/2` 接：
     - `valueFc1/2`：输出 2 维 `[winLogit, vpPred]`；
     - `jointValueFc1/2`：输出 10 维（5 个席位的 `[winLogit_0..4, vpPred_0..4]`）；
     - `auxFc1/2`：输出 4 维分项得分辅助预测。
4. **候选动作编码与 2 层多头自注意力**：
   - 每个合法宏动作特征 `252` 维拼接目标/来源六角格的 `H` 嵌入（`+128` → `380` 维），经 `actionFc1` (`380 -> 256`)；
   - 在全部 $M$ 个候选动作之间做 2 层 4 头自注意力（`actionSelfAttn`、`actionSelfAttn2`，256d），使候选动作彼此比较资源竞争与优先级；
   - 经 `actionFc2` (`256 -> 512`) 与状态策略表征融合，由 `policyFc1` (`512 -> 1`) + `policyFc2` (`1 -> 1`) 输出每个候选动作的策略 logit。

> **重要**：`fast-v14` 是在**宏动作空间**（内置整数规划自动付费 `lp_pay`，跳过独立原子 `convert` 与 `sacrificePower`，第 6 轮 pass 前自动烧魔）下训练的，推理时请使用配套的宏动作枚举器与 MaxN-PUCT 搜索（参见主库 `crates/aoi-core/src/puct_search.rs` 与 `crates/aoi-core/src/network.rs`）。

---

### 5.2 新架构 `vnext-v3` 规格

文件：`models/vnext/vnext-v3-iter0005-champion.json`

#### 顶层 JSON 结构

```json
{
  "arch": "vnext-v3",
  "version": "vnext-0005",
  "schemaHash": "vnext-v2-card72-hex28-b128-96-380",
  "scale": 20,
  "gamma": 1,
  "winBeta": 0,
  "gammaPref": 0,
  "offset": [170.2923, 161.6748, 159.437, 149.15, 132.0903, 104.6507, 59.9202],
  "valAlphaByRound": [1, 1, 1, 1, 1, 1, 1],
  "prefWeightByRound": [0, 0, 0, 0, 0, 0, 0],
  "dims": {
    "cardDim": 72,
    "cardEmbDim": 64,
    "numCardGroups": 4,
    "cardPoolDim": 256,
    "hexDim": 28,
    "hexEmbDim": 32,
    "numHexGroups": 4,
    "hexPoolDim": 128,
    "draftBase": 128,
    "placeBase": 96,
    "mainBase": 380
  },
  "draft":     { "cardEncoder": {...}, "hexEncoder": {...}, "mlp": {...} },
  "placement": { "cardEncoder": {...}, "hexEncoder": {...}, "mlp": {...} },
  "mainA":     { "cardEncoder": {...}, "hexEncoder": {...}, "mlp": {...} },
  "mainB":     { "cardEncoder": {...}, "hexEncoder": {...}, "mlp": {...} },
  "meta": {
    "trainedOn": "bga1019+coldstart+selfplay",
    "iteration": 5,
    "openingTarget": "centered",
    "valMaeVp": {
      "draft": 12.539,
      "placement": 12.4132,
      "main": [14.6316, 13.3388, 12.2978, 10.6814, 9.0512, 6.7917],
      "mainOverall": 10.5191,
      "hookMaskedMain": 10.5131
    }
  }
}
```

#### 前向数据流与分数重构

1. **三阶段分流**：
   - 轮抽阶段（Stage 0）：调用 `draft` 子网（输入 `128 + 256 + 128 = 512`，输出 1 维 `residual`）；
   - 初始建筑落位（Stage 1）：调用 `placement` 子网（输入 `96 + 256 + 128 = 480`，输出 1 维 `residual`）；
   - 主对局第 1–6 轮（Stage 2）：同时前向 `mainA` 与 `mainB`（输入 `380 + 256 + 128 = 764`，各输出 3 维 `[residual, winLogit, prefLogit]`）并取平均集成。
2. **变长双集合编码器（SetEncoder）**：
   - `cardEncoder`：将任意数量、分组为 `0..3` 的 72 维语义卡牌特征（派系、宫殿、能力、创新、奖励、计分、书本行动等）经 `72 -> 64 -> 64`（SiLU + LayerNorm）编码，每组按 `gateW` / `gateB` 计算门控加权求和与注意力池化，4 组拼接得 `256` 维 `cardPool`；
   - `hexEncoder`：将任意地图规模、分组为 `0..3` 的 28 维六角格特征经 `28 -> 32 -> 32` 编码并按 4 组门控池化，拼接得 `128` 维 `hexPool`。
   - 推理时支持**增量根缓存**（`VnextCardCache` / `VnextHexCache`）：探索不同候选后继局面时，仅重算哈希发生变化的卡牌/地块向量。
3. **残差终局分重构**：
   - 给定当前轮次 $r \in \{0..6\}$（0 为开局，1–6 为主回合）与子网输出 `residual`，预测终局总分为：

   $$\widehat{\text{VP}} = \text{offset}[r] + \text{scale} \cdot \text{residual} \quad (\text{scale} = 20)$$

   - 当前 `vnext-0005` 采用纯 TD(λ) 价值主导配置（`valAlphaByRound = [1]*7`、`prefWeightByRound = [0]*7`、`winBeta = 0`），搜索时直接对每个合法整回合/宏动作落子后的多席位后继盘面估值并择优。

#### Python 快速加载校验脚本

```python
import json, hashlib, pathlib

def load_and_verify(path: str, expected_sha256: str) -> dict:
    raw = pathlib.Path(path).read_bytes()
    actual = hashlib.sha256(raw).hexdigest()
    assert actual == expected_sha256, f"SHA-256 mismatch: {actual} != {expected_sha256}"
    return json.loads(raw.decode("utf-8"))

legacy = load_and_verify(
    "models/legacy/fast-v14-iter0150-champion.json",
    "06aff0e867107e036bab371ba51c30f6d67791aa2292cf2d1372e30d64c1b458",
)
vnext = load_and_verify(
    "models/vnext/vnext-v3-iter0005-champion.json",
    "eb446c840d3aa99753b3617444abff634f337d934e631ef248cff53b760ab317",
)
print("Legacy:", legacy["net"]["arch"], legacy["net"]["version"])
print("vNext :", vnext["arch"], vnext["version"], "offset[1]:", vnext["offset"][1])
```

---

## 6. 服务端运行 vs 浏览器端运行建议

| 维度 | 服务端运行（推荐默认） | 浏览器本机运行（可选扩展） |
| :--- | :--- | :--- |
| 首屏下载流量 | **0 MB**（浏览器仅拉取 ~1 MB 规则 WASM） | 需下载 **32–38 MB** 权重（gzip 后约 10–15 MB） |
| 移动端内存与体验 | 手机端零内存压力，不卡主线程 | 需 Web Worker + IndexedDB 缓存，低端 iOS/Safari 易 OOM |
| 联机防作弊与一致性 | 服务端权威执行，防止客户端篡改或延迟卡房 | 仅适用于离线单人练习模式 |
| 模型热升级 | 替换服务器单文件即时对全员生效 | 依赖浏览器缓存失效策略 |
| 服务器成本 | 轻量实例（2C / 4 GiB）即可承载常规并发（`aoi` 容器常驻约 `130–150 MiB`） | 单人高并发 AI 对战时可把算力卸载到用户本机 |

**推荐架构**：
- **联机房间 + 默认本地工作台**：保持**服务端运行**（通过 `AOI_KERNEL=rust` + WASM 常驻内存，兼顾低首屏流量、移动端稳定与模型热更）。
- **高并发扩展路线（可选）**：仅在桌面端新增「离线下载模型到浏览器本地（Web Worker + IndexedDB 缓存）」开关，默认不自动下载，兼顾服务器算力卸载与移动端轻量化。
