# Age of Innovation AI — 公开预训练权重与零后端独立 SDK

本仓库公开发布《大创造时代 / 神秘大地：革新》（*Age of Innovation*）AI 的**新架构（vNext `vnext-v4`）**与**旧架构（Legacy `fast-v14`）**最新权重，并内置**零依赖原生 JS/WASM 独立推理 SDK（`sdk/aoi_core.wasm` + `sdk/index.mjs`）**——任何第三方 AOI 项目都可以在**无需部署我方后端、无需 `npm install` 第三方依赖**的情况下直接接入下棋。

> **说明**：本仓库仅提供推理 SDK、编译后零导入 WASM 内核与推理权重，不包含训练代码、优化器状态或私有数据集。

- 详细接入指南（Node.js / 浏览器 Web Worker / 第三方引擎适配 / 服务端挂载 / 内存上限配置）：[docs/INTEGRATION.md](docs/INTEGRATION.md)
- 可直接运行的零依赖示例：[examples/quickstart.mjs](examples/quickstart.mjs)
- 机器可读清单：[manifest.json](manifest.json) · 校验值：[SHA256SUMS.txt](SHA256SUMS.txt)

---

## v2.0.0 更新要点

- **新架构升级至 `vnext-v4`（R3 Iter 0015）**：升级 `cardDim=80 / hexDim=36` 语义集合编码与完整落子后盘面（Afterstate）价值集成，配合内核搜索路径加速，正式替代旧版 `vnext-v3`。
- **旧架构升级至 `fast-v14`（Iter 0340）**：替换旧版 Iter 0150 权重。
- **修复 WASM 线性内存膨胀 / 伪泄漏**：内核内引入可复用的有界工作 Arena 与流式候选评估，大幅降低单步峰值线性内存；同时在 `sdk/index.mjs` 增加宿主侧高水位自动回收（默认 256 MiB 软上限 + 64 MiB 加载基线余量，超限时安全重建实例并在下次推理透明重载权重）。

---

## 模型与 SDK 资产一览

| 组件 | 架构 / 版本 | 文件路径 | 规模 | SHA-256 | 定位 |
| :--- | :--- | :--- | ---: | :--- | :--- |
| **独立推理内核** | Contract 47 零导入 WASM (`5b38767`) | [`sdk/aoi_core.wasm`](sdk/aoi_core.wasm) | 3,845,187 B (3.67 MiB) | `daedff54f7db8322508667078769e45034cc6502a1484dd3df79286e3036bdaf` | 纯函数、零宿主导入，内置合约 47 规则、`fast-v14` 与 `vnext-v4` 推理及有界 Arena 内存修复 |
| **JS / TS SDK** | 原生 ESM（零依赖） | [`sdk/index.mjs`](sdk/index.mjs) / [`sdk/index.d.ts`](sdk/index.d.ts) | ~12 KB | — | 兼容 Node.js ≥ 18、现代浏览器、Web Worker、Deno、Bun；内置线性内存高水位自动回收 |
| **新架构最新权重** | `vnext-v4` (`R3 Iter 0015`) | [`models/vnext/vnext-v4-r3-iter0015-champion.json`](models/vnext/vnext-v4-r3-iter0015-champion.json) | 1,626,600 参数 · 34.08 MB | `9521183aba549212e7f754e4e7faf8e303eb5f00509e78776011281a5dd9f615` | 落子后盘面（Afterstate）价值集成网络；零固定 ID 表与地图上限，原生泛化扩展与新板块，当前默认推荐 |
| **旧架构最新权重** | `fast-v14` (`Iter 0340`) | [`models/legacy/fast-v14-iter0340-champion.json`](models/legacy/fast-v14-iter0340-champion.json) | 4,735,251 参数 · 39.65 MB | `3197fa7847345ebab93eba8ef8bcd99186fa678a4b3b3cb63f11bd8bbfedf42e` | 策略+价值宏动作网络 + MaxN-PUCT 树搜索 |

---

## 1 分钟零后端快速上手

无需安装任何依赖，克隆后直接运行内置示例即可在本地同时验证 `fast-v14` 与 `vnext-v4`：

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
  // 二选一：新架构 vnext-v4 或旧架构 fast-v14，SDK 自动识别
  model: fs.readFileSync('./age-of-innovation-ai/models/vnext/vnext-v4-r3-iter0015-champion.json'),
});

// 传入合约 47 GameState（或先用 ai.createGame 创建标准局面）
const decision = ai.chooseMove(state47);
console.log(decision.seat, decision.move, decision.moves);
```

### 在浏览器 / Web Worker 中接入

```js
import { createAoiAi } from './sdk/index.mjs';

const [wasm, model] = await Promise.all([
  fetch('/sdk/aoi_core.wasm').then((r) => r.arrayBuffer()),
  fetch('/models/vnext/vnext-v4-r3-iter0015-champion.json').then((r) => r.arrayBuffer()),
]);

const ai = await createAoiAi({ wasm, model });
const decision = ai.chooseMove(state47);
```

> 详细接入说明（包括第三方 AOI 引擎状态转换、双模型热切换、`vnext-v4` 多步宏动作序列执行、线性内存高水位回收配置、以及 `age-of-innovation` 官方服务端 `AOI_MODELS_DIR` 挂载）请见 **[docs/INTEGRATION.md](docs/INTEGRATION.md)**。

---

## 选型建议

- **新架构（默认推荐）**：**`models/vnext/vnext-v4-r3-iter0015-champion.json`**，基于语义集合编码与落子后盘面搜索，兼容基础与官方扩展「过去与未来」，零固定 ID 表与地图上限。
- **旧架构（PUCT 树搜索）**：**`models/legacy/fast-v14-iter0340-champion.json`**，搭配 `sims: 48`（快速 `16` / 标准 `48` / 深度 `96`）。

## 许可证

本仓库公开的推理 SDK、文档与预训练权重以 [MIT License](LICENSE) 发布。《大创造时代 / 神秘大地：革新》（*Age of Innovation*）桌游规则与原版知识产权归原出版商与作者所有。
