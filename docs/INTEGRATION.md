# Age of Innovation AI 接入方式详细说明文档

本文档覆盖 **3 种完整接入路径**：
1. **零后端独立 JS/WASM SDK 接入（推荐第三方 AOI 项目）**：无需运行我方后端，Node.js / 浏览器 / Web Worker 直接载入 `sdk/aoi_core.wasm` + 权重文件调用；
2. **接入 `age-of-innovation` 官方服务端**：环境变量 `AOI_MODELS_DIR` 即插即用挂载与 Docker 原子热替换；
3. **通过 HTTP API 调用远程 AI 服务**：前端或外部客户端以 REST 方式请求走法。

---

## 1. 下载与完整性校验

```bash
git clone https://github.com/vivi-shiki/age-of-innovation-ai.git
cd age-of-innovation-ai
sha256sum -c SHA256SUMS.txt
```

Windows PowerShell：

```powershell
Get-FileHash .\sdk\aoi_core.wasm, .\models\legacy\fast-v14-iter0340-champion.json, .\models\vnext\vnext-v4-d2-iter0015-champion.json
```

标准校验值（`v2.1.0`）：
- `sdk/aoi_core.wasm`：`daedff54f7db8322508667078769e45034cc6502a1484dd3df79286e3036bdaf`（`3,845,187 B`）
- `models/legacy/fast-v14-iter0340-champion.json`：`3197fa7847345ebab93eba8ef8bcd99186fa678a4b3b3cb63f11bd8bbfedf42e`（`39,654,829 B`）
- `models/vnext/vnext-v4-d2-iter0015-champion.json`：`825e693a523ccc39b9b707f026f70b88ae5d734f51ddd88ac65ab26c8ec59aef`（`34,074,064 B`）

---

## 2. 方式一：零后端独立 JS/WASM SDK 接入（推荐第三方项目）

`sdk/aoi_core.wasm` 是纯函数、**零宿主导入（zero imports）**的 WebAssembly 内核，已经完整打包了合约 47 规则引擎以及 `fast-v14` / `vnext-v4` 的全部特征编码、搜索与前向推理逻辑。配合零外部依赖的 `sdk/index.mjs`（附 `sdk/index.d.ts`），**不需要部署我方后端，也不需要任何 npm 依赖**。

### 2.1 快速验证

```bash
node examples/quickstart.mjs
```

预期会依次加载 `fast-v14`（Iter 0340）与 `vnext-v4`（Day 2 Iter 0015），各自在标准 4 人扩展逆蛇轮抽局连续执行 6 步并校验 `validateMove === null` 与 `invariantErrors.length === 0`，同时输出 WASM 线性内存占用。

### 2.2 Node.js 后端 / 本地脚本接入

```js
import fs from 'node:fs';
import { createAoiAi } from './sdk/index.mjs';

const ai = await createAoiAi({
  wasm: fs.readFileSync('./sdk/aoi_core.wasm'),
  model: fs.readFileSync('./models/vnext/vnext-v4-d2-iter0015-champion.json'),
  // 可选：线性内存软上限与加载基线余量（默认 256 MiB / 64 MiB）
  maxMemoryBytes: 256 * 1024 * 1024,
  minHeadroomBytes: 64 * 1024 * 1024,
});

// 1) 创建或传入合约 47 局面
let state = ai.createGame(
  {
    playerCount: 4,
    mapId: 'aoi-base', // 'aoi-base' (4-5人图) 或 'aoi-small' (1-3人图)
    setupMode: { kind: 'draft', order: 'reverseSnake' }, // 或 { kind: 'sets' }
    expansion: true,   // true=含官方扩展「过去与未来」，false=仅基础
    enhanced: true,
  },
  'my-game-seed',
);

// 2) 调用 AI 决策
// vnext-v4 自动根据人数选择推荐 gamma（2P=1.0, 3P=0.5, 4P=0.32, 5P=0.25）
// fast-v14 支持 sims: 1..96（推荐 16=快速 / 48=标准 / 96=深度）
const decision = ai.chooseMove(state);

// 3) 按顺序执行返回的原子指令（fast-v14 返回 1 条；vnext-v4 可能返回多条宏动作展开序列）
for (const mv of decision.moves) {
  const err = ai.validateMove(state, decision.seat, mv);
  if (err !== null) throw new Error(`Illegal move: ${err}`);
  state = ai.applyMove(state, decision.seat, mv).state;
}
```

### 2.3 同时挂载两代模型并按局切换（双常驻槽位）

WASM 线性内存内置 **2 个只读模型常驻槽位**，可以一次性加载 `vnext-v4` 与 `fast-v14`，按需在单步决策时切换，零重复解析开销：

```js
const ai = await createAoiAi({
  wasm: fs.readFileSync('./sdk/aoi_core.wasm'),
  model: fs.readFileSync('./models/vnext/vnext-v4-d2-iter0015-champion.json'),
});
const vnextV4 = ai.model;
const fastV14 = ai.loadModel(fs.readFileSync('./models/legacy/fast-v14-iter0340-champion.json'));

// 新架构 vnext-v4
const d1 = ai.chooseMove(state47, { model: vnextV4, temperature: 0, paretoK: 2 });

// 旧架构 fast-v14
const d2 = ai.chooseMove(state47, { model: fastV14, sims: 48 });
```

### 2.4 内存管理与防膨胀机制（v2.0.0）

WebAssembly 线性内存只会增长不会自动归还操作系统。`v2.0.0` 从内核与宿主两层彻底解决了长驻进程中的线性内存伪泄漏问题：

1. **内核层（`aoi_core.wasm`）**：推理搜索改用有界可复用工作 Arena（每次候选展开后原地复位）并流式评估候选，避免单步峰值膨胀。
2. **宿主层（`sdk/index.mjs`）**：
   - 每次模型装载完成后自动记录 `postLoadBaselineBytes`；
   - 每次推理调用返回后检查当前线性内存是否超过 `Math.max(maxMemoryBytes, postLoadBaselineBytes + minHeadroomBytes)`（默认 `maxMemoryBytes = 256 MiB`，`minHeadroomBytes = 64 MiB`，设 `maxMemoryBytes: 0` 可关闭）；
   - 超过阈值时安全重建 `WebAssembly.Instance` 归还内存，下次 `chooseMove()` 时通过已保存的 reloader 自动重载模型，业务方无感。
   - 可随时通过 `ai.memoryBytes()` 与 `ai.resetCount()` 监控线性内存与回收次数。

### 2.5 浏览器 / Web Worker 接入

由于 `vnext-v4`（34.07 MB）与 `fast-v14`（39.65 MB）文件较大且搜索属于 CPU 密集计算，**浏览器端强烈建议放在 Web Worker 中运行**，避免阻塞页面渲染线程，并配合 IndexedDB 缓存权重：

```js
// ai.worker.js (type: "module")
import { createAoiAi } from './sdk/index.mjs';

let ai = null;

self.onmessage = async (event) => {
  const { id, type, payload } = event.data;
  try {
    if (type === 'init') {
      const [wasm, model] = await Promise.all([
        fetch(payload.wasmUrl).then((r) => r.arrayBuffer()),
        fetch(payload.modelUrl).then((r) => r.arrayBuffer()),
      ]);
      ai = await createAoiAi({ wasm, model });
      self.postMessage({ id, ok: true, model: ai.model });
      return;
    }
    if (type === 'chooseMove') {
      const decision = ai.chooseMove(payload.state47, payload.options);
      self.postMessage({ id, ok: true, decision });
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
```

### 2.6 第三方 AOI 引擎如何对接（状态适配说明）

如果你的项目使用自己的规则引擎（例如基于上游衍生版本的合约 48/49+，或自研状态机），只需在调用 `ai.chooseMove(state47)` 前后加一层轻量适配器：

1. **最简同步法（推荐：事件/指令回放同步）**：
   - 开局时用相同种子和配置调用 `ai.createGame(options, seed)` 同步维护一份镜像 `state47`；
   - 场上每发生一步操作，同步映射为合约 47 `Move` 并执行 `ai.applyMove(state47, seat, move)`；
   - 轮到 AI 行动时直接调用 `ai.chooseMove(state47)`，将返回的 `decision.moves` 映射回你的引擎指令即可。
2. **直接传入状态快照**：
   - 将你的 `GameState` 字段对齐为合约 47 结构（`contractVersion: 47`、标准派系/宫殿/能力/创新/奖励/计分/城市 ID，清单见 `sdk/index.mjs` 中的 `tables` 常量），先用 `ai.invariantErrors(state47)` 自检返回空数组 `[]`，再调用 `ai.chooseMove(state47)`。
3. **关于 `decision.move` 与 `decision.moves` 的区别**：
   - `fast-v14` 每次只返回 **1 条**原子指令（`decision.moves.length === 1`）；
   - `vnext-v4` 在主回合可能会返回一条**多步展开序列**（例如「自由转换/烧魔 → 主行动 → 结束回合」）。如果你只需要单步接口，每次取 `decision.move`（即 `decision.moves[0]`）执行也可正常工作；若你的引擎支持一次消费多条指令，顺序执行 `decision.moves` 即可避免重复搜索。

### 2.7 API 参考速查

| 方法 | 参数 | 返回值 | 说明 |
| :--- | :--- | :--- | :--- |
| `createAoiAi({ wasm, model?, maxMemoryBytes?, minHeadroomBytes? })` | WASM 字节或 `WebAssembly.Module`；可选初始权重与内存回收参数 | `Promise<AoiAiEngine>` | 零依赖初始化入口，自动识别 `vnext-v4` / `fast-v14` |
| `ai.loadModel(bytes)` | 权重 JSON 原始字节（`Uint8Array` / `Buffer` / `ArrayBuffer` / `string`） | `WasmResidentModel` | 零 JS 堆流式装载到 WASM 槽位并设为当前激活模型 |
| `ai.chooseMove(state47, opts?)` | `state47`；`{ sims?, model?, gamma?, temperature?, paretoK?, rngSeed? }` | `{ kind, arch, version, seat, move, moves, vpPred, ... }` | 自动路由至 `vnextSearch`（`vnext-v4`）或 `puctSearch`（`fast-v14`） |
| `ai.memoryBytes()` | — | `number` | 返回当前 WASM 线性内存字节数 |
| `ai.resetCount()` | — | `number` | 返回高水位自动回收或异常恢复导致的实例重建次数 |
| `ai.createGame(options, seed)` | `Contract47SetupOptions`, `string` | `Contract47GameState` | 生成标准合约 47 初始局面 |
| `ai.getActiveSeat(state47)` | `Contract47GameState` | `number \| null` | 获取当前应行动座位号 |
| `ai.getLegalMoves(state47, seat)` | `Contract47GameState`, `seat` | `Contract47Move[]` | 枚举合约 47 全部合法指令 |
| `ai.validateMove(state47, seat, mv)` | `state47`, `seat`, `move` | `string \| null` | 返回 `null` 表示合法，否则为规则错误码 |
| `ai.applyMove(state47, seat, mv)` | `state47`, `seat`, `move` | `{ state, events }` | 推进局面并返回新状态与事件列表 |
| `ai.invariantErrors(state47)` | `Contract47GameState` | `string[]` | 局面一致性自检，合法状态返回空数组 `[]` |

---

## 3. 方式二：挂载到 `age-of-innovation` 官方服务端

如果你直接使用 `age-of-innovation` 官方服务端，只需将所选权重复制为 `$AOI_MODELS_DIR/grandmaster-net.json`：

```bash
mkdir -p ./local-models
cp models/vnext/vnext-v4-d2-iter0015-champion.json ./local-models/grandmaster-net.json
# 或切换为旧架构 fast-v14：
# cp models/legacy/fast-v14-iter0340-champion.json ./local-models/grandmaster-net.json

AOI_KERNEL=rust AOI_REQUIRE_NEURAL=1 AOI_MODELS_DIR=./local-models npm run server
```

Docker Compose 只读卷挂载示例：

```yaml
services:
  aoi:
    image: deploy-aoi:latest
    environment:
      AOI_KERNEL: rust
      AOI_REQUIRE_NEURAL: "1"
      AOI_MODELS_DIR: /app/models
      AOI_WASM_MAX_MEM_MB: "256"
    volumes:
      - /opt/age-of-innovation/models:/app/models:ro
    mem_limit: 512m
```

原子热替换模型并验收：

```bash
cp vnext-v4-d2-iter0015-champion.json /opt/age-of-innovation/models/grandmaster-net.json.tmp
mv -f /opt/age-of-innovation/models/grandmaster-net.json.tmp /opt/age-of-innovation/models/grandmaster-net.json
docker compose up -d --no-deps --force-recreate aoi
curl -s http://localhost:3000/api/ai/model-status | jq .
```

---

## 4. 方式三：通过 HTTP API 调用 AI 服务

当服务端启用并挂载权重后，可通过以下接口远程调用：

- **查询模型状态**：`GET /api/ai/model-status`（返回 `arch`、`version`、`loaded`、`inferenceReady`、`sha256`、`wasmMemoryBytes`、`wasmResets`）
- **请求 AI 决策**：`POST /api/ai/decide`

```json
{
  "state": { "...": "完整的 GameState（含 full 合约 47 状态）" },
  "sims": 48,
  "full": false
}
```

- `sims`：搜索预算，服务端钳制在 `1..96`（`fast-v14` 默认 `48`；`full: true` 整局快进模式自动降为 `1`）。
- 并发保护：服务端默认最多同时处理 2 个推理请求，超出时返回 `HTTP 429 {"error": "AI_BUSY"}`，调用方退避重试即可。

---

## 5. 部署架构建议：服务端运行 vs 浏览器端运行

| 维度 | 服务端运行（Node.js + `aoi_core.wasm`） | 浏览器本机运行（Web Worker + `aoi_core.wasm`） |
| :--- | :--- | :--- |
| 首屏下载流量 | **0 MB** | 首次需拉取 3.7 MB WASM + 34–40 MB 权重（gzip 后约 10–15 MB） |
| 移动端内存稳定性 | 手机零内存压力，稳定流畅 | 移动端低内存设备（尤其 iOS Safari）易 OOM |
| 联机防作弊与模型热更 | 服务端权威执行，换文件全员秒生效 | 仅适合单人离线模式，需管理浏览器缓存 |
| 算力开销 | 占用服务器 CPU（2C/4 GiB 可承载常规并发） | 完全卸载到玩家本机 CPU |

**推荐组合**：联机房间与移动端默认走**服务端运行**；桌面端如遇到单人高并发算力压力，再通过本仓库的 `sdk/index.mjs` 提供「可选离线下载到本机 Web Worker 运行」开关。
