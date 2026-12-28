# Age of Innovation AI — 公开预训练权重与零后端独立 SDK

本仓库公开发布《大创造时代 / 神秘大地：革新》（*Age of Innovation*）AI 的**旧架构（Legacy `fast-v14`）**与**新架构（vNext `vnext-v3`）**目前实测最强权重，并内置**零依赖原生 JS/WASM 独立推理 SDK（`sdk/aoi_core.wasm` + `sdk/index.mjs`）**——任何第三方 AOI 项目都可以在**无需部署我方后端、无需 `npm install` 第三方依赖**的情况下直接接入下棋。

> **说明**：本仓库仅提供推理 SDK、编译后零导入 WASM 内核与推理权重，不包含训练代码、优化器状态或私有数据集。

- 详细接入指南（Node.js / 浏览器 Web Worker / 第三方引擎适配 / 服务端挂载）：[docs/INTEGRATION.md](docs/INTEGRATION.md)
- 可直接运行的零依赖示例：[examples/quickstart.mjs](examples/quickstart.mjs)
- 机器可读清单：[manifest.json](manifest.json) · 校验值：[SHA256SUMS.txt](SHA256SUMS.txt)

---

## 模型与 SDK 资产一览

| 组件 | 架构 / 版本 | 文件路径 | 规模 | SHA-256 | 定位 |
| :--- | :--- | :--- | ---: | :--- | :--- |
| **独立推理内核** | Contract 47 零导入 WASM (`6199c62`) | [`sdk/aoi_core.wasm`](sdk/aoi_core.wasm) | 3,153,645 B (3.01 MiB) | `967f69c1f69855b8d144e0bc77cbbd67728a33afd6c293bbddd560b028709d1e` | 纯函数、零宿主导入，内置合约 47 规则与两代 AI 编码/搜索/前向推理 |
| **JS / TS SDK** | 原生 ESM（零依赖） | [`sdk/index.mjs`](sdk/index.mjs) / [`sdk/index.d.ts`](sdk/index.d.ts) | ~10 KB | — | 兼容 Node.js ≥ 18、现代浏览器、Web Worker、Deno、Bun |
| **旧架构最强权重** | `fast-v14` (`AI-35 Iter 0150`) | [`models/legacy/fast-v14-iter0150-champion.json`](models/legacy/fast-v14-iter0150-champion.json) | 4,735,251 参数 · 39.66 MB | `06aff0e867107e036bab371ba51c30f6d67791aa2292cf2d1372e30d64c1b458` | 策略+价值宏动作网络 + MaxN-PUCT 树搜索；当前正式服主力模型 |
| **新架构最强权重** | `vnext-v3` (`AI-37 run24h Iter 0005`) | [`models/vnext/vnext-v3-iter0005-champion.json`](models/vnext/vnext-v3-iter0005-champion.json) | 1,589,736 参数 · 33.31 MB | `eb446c840d3aa99753b3617444abff634f337d934e631ef248cff53b760ab317` | 纯 TD(λ) 落子后盘面（Afterstate）价值集成网络；零固定 ID 表与地图上限，原生泛化扩展与新板块 |

---

## 实测棋力基准

- **旧架构 `fast-v14` (`AI-35 Iter 0150`)**：
  - 64 局确定性评测（基础 32 局 + 扩展「过去与未来」32 局）：0-ply Greedy `151.07 VP`（基础 `154.56` / 扩展 `147.57`）；Tree Search `sims=32` **`152.72 VP`**（基础 **`157.33`** / 扩展 **`148.11`**，`+1.65 VP`）；Hybrid `151.89 VP`。
  - 跨项目 64 局换座对照（基线为升级前 `Iter 105`，`Iter 150` 严格超越基线，0 违规）：对 `Age_of_Innovation` `nnV1` 基础胜率 **`69.73%`**（`+11.97 VP`）、扩展胜率 **`77.73%`**（`+20.35 VP`）；对纯 `AoI-Value` 扩展胜率 **`58.59%`**（`+5.39 VP`）、基础胜率 `35.55%`（`-11.67 VP`）。
- **新架构 `vnext-v3` (`AI-37 run24h Iter 0005`)**：
  - 纯 TD(λ) 全轮次价值主线：对旧架构冠军 `fast-v14` 换座胜率 **`47.66%`**、平均净分差 **`+0.36 VP`**（0 违规，自博弈陪练 EMA 达 `57.62%`）。
  - 价值预测验证误差 `valMainMae = 10.52 VP`（R1 `14.63` → R6 `6.79`），`valDraftMae = 12.54 VP`，`valPlaceMae = 12.41 VP`。

---

## 1 分钟零后端快速上手

无需安装任何依赖，克隆后直接运行内置示例即可在本地同时验证 `fast-v14` 与 `vnext-v3`：

```bash
git clone https://github.com/vivi-shiki/age-of-innovation-ai.git
cd age-of-innovation-ai
sha256sum -c SHA256SUMS.txt
node examples/quickstart.mjs
```

### 在你自己的 Node.js 项目中接入（10 行代码）

```js
import fs from 'node:fs';
import { createAoiAi } from './age-of-innovation-ai/sdk/index.mjs';

const ai = await createAoiAi({
  wasm: fs.readFileSync('./age-of-innovation-ai/sdk/aoi_core.wasm'),
  // 二选一：旧架构 fast-v14 或新架构 vnext-v3，SDK 自动识别
  model: fs.readFileSync('./age-of-innovation-ai/models/legacy/fast-v14-iter0150-champion.json'),
});

// 传入合约 47 GameState（或先用 ai.createGame 创建标准局面）
const decision = ai.chooseMove(state47, { sims: 48 });
console.log(decision.seat, decision.move, decision.moves);
```

### 在浏览器 / Web Worker 中接入

```js
import { createAoiAi } from './sdk/index.mjs';

const [wasm, model] = await Promise.all([
  fetch('/sdk/aoi_core.wasm').then((r) => r.arrayBuffer()),
  fetch('/models/legacy/fast-v14-iter0150-champion.json').then((r) => r.arrayBuffer()),
]);

const ai = await createAoiAi({ wasm, model });
const decision = ai.chooseMove(state47, { sims: 48 });
```

> 详细接入说明（包括第三方 AOI 引擎状态转换、双模型热切换、`vnext` 多步宏动作序列执行、以及 `age-of-innovation` 官方服务端 `AOI_MODELS_DIR` 挂载）请见 **[docs/INTEGRATION.md](docs/INTEGRATION.md)**。

---

## 选型建议

- **追求最高综合棋力（基础 + 官方扩展「过去与未来」）**：推荐 **`models/legacy/fast-v14-iter0150-champion.json`**，搭配 `sims: 48`（快速 `16` / 标准 `48` / 深度 `96`）。
- **需要兼容自定义/扩展新板块，或偏好整回合后继盘面搜索**：推荐 **`models/vnext/vnext-v3-iter0005-champion.json`**。

## 许可证

本仓库公开的推理 SDK、文档与预训练权重以 [MIT License](LICENSE) 发布。《大创造时代 / 神秘大地：革新》（*Age of Innovation*）桌游规则与原版知识产权归原出版商与作者所有。
