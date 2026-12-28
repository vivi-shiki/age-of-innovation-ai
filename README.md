# Age of Innovation AI — 公开预训练权重与接入指南

本仓库公开发布《大创造时代 / 神秘大地：革新》（*Age of Innovation*）AI 项目的**旧架构（Legacy `fast-v14`）**与**新架构（vNext `vnext-v3`）**目前实测最强的预训练神经网络权重，并提供完整的校验清单与多端接入文档。

- 详细接入与网络前向规范见：[docs/INTEGRATION.md](docs/INTEGRATION.md)
- 机器可读模型清单见：[manifest.json](manifest.json)
- 完整性校验文件见：[SHA256SUMS.txt](SHA256SUMS.txt)

---

## 模型一览（目前最强权重）

| 代际 | 架构 | 版本标识 | 文件路径 | 参数量 | 文件大小 | 定位与特点 |
| :--- | :--- | :--- | :--- | ---: | ---: | :--- |
| **旧架构（现网主力）** | `fast-v14` | `ai29-fast-champion` (`AI-35 Iter 0150`) | [`models/legacy/fast-v14-iter0150-champion.json`](models/legacy/fast-v14-iter0150-champion.json) | 4,735,251 | 39,660,318 B (37.82 MiB) | 策略+价值宏动作网络（HexGCN + 4 层 ResNet + 2 层候选自注意力 + MaxN-PUCT 树搜索）；当前线上正式服主力模型 |
| **新架构（语义 vNext）** | `vnext-v3` | `vnext-0005` (`AI-37 run24h Iter 0005`) | [`models/vnext/vnext-v3-iter0005-champion.json`](models/vnext/vnext-v3-iter0005-champion.json) | 1,589,736 | 33,314,568 B (31.77 MiB) | 纯 TD(λ) 落子后盘面（Afterstate）价值集成网络（变长 `CardSetEncoder` + `HexSetEncoder`）；零固定 ID 表与零地图上限，原生泛化至扩展与未来新板块 |

### SHA-256 校验值

```text
06aff0e867107e036bab371ba51c30f6d67791aa2292cf2d1372e30d64c1b458  models/legacy/fast-v14-iter0150-champion.json
eb446c840d3aa99753b3617444abff634f337d934e631ef248cff53b760ab317  models/vnext/vnext-v3-iter0005-champion.json
```

---

## 实测棋力基准

### 1. 旧架构最强：`fast-v14` (`AI-35 Iter 0150`)

- **64 局固定种子确定性评测（合约 47，基础 32 局 + 官方扩展「过去与未来」32 局）**：
  - 0-ply Greedy：`151.07 VP`（基础 `154.56 VP` / 扩展 `147.57 VP`）
  - Tree Search (`sims=32`, MaxN-PUCT)：**`152.72 VP`**（基础 **`157.33 VP`** / 扩展 **`148.11 VP`**，搜索增益 `+1.65 VP`）
  - Hybrid 综合评分：**`151.89 VP`**（创该系列历史新高，优于上一代现网 `Iter 105` 的 `151.66 VP`）
- **跨项目换座对照（AI-36，基线为升级前 `Iter 105`，`Iter 150` 严格强于基线，0 违规）**：
  - 对 `tangqiuyuan724/Age_of_Innovation` `nnV1`（64 局）：基础胜率 **`69.73%`**（`+11.97 VP`），扩展胜率 **`77.73%`**（`+20.35 VP`）
  - 对纯 `AoI-Value`（64 局）：扩展胜率 **`58.59%`**（`+5.39 VP`），基础胜率 `35.55%`（`-11.67 VP`）

### 2. 新架构最强：`vnext-v3` (`AI-37 run24h Iter 0005`)

- **纯 TD(λ) 全轮次价值主线**（`valAlphaByRound = [1,1,1,1,1,1,1]`、`prefWeightByRound = [0,0,0,0,0,0,0]`、`winBeta = 0`）
- **换座实测评估（0 违规）**：
  - 对旧架构冠军 `fast-v14`：胜率 **`47.66%`**，平均净分差 **`+0.36 VP`**（已追平单步期望分，自博弈陪练 EMA 达 `57.62%`）
  - 价值预测验证误差 `valMainMae`：**`10.52 VP`**（R1 `14.63` → R2 `13.34` → R3 `12.30` → R4 `10.68` → R5 `9.05` → R6 `6.79`），`valDraftMae = 12.54 VP`，`valPlaceMae = 12.41 VP`
  - 相比同系列 Phase 1 冠军（`Iter 0015`，对 `fast-v14` `41.02% / -4.61 VP`、`valMainMae 12.94 VP`）全面领先

---

## 5 分钟快速接入

### 方式一：直接挂载到 `age-of-innovation` 服务端（推荐）

服务端通过环境变量 `AOI_MODELS_DIR` 读取目录中的 `grandmaster-net.json`，启动时自动识别 `fast-v14` 或 `vnext-v3` 并在零导入 Rust/WASM 内核内直接流式装载（仅占约 `130–150 MiB` 容器总内存，避免 V8 堆常驻权重副本）。

```bash
# 1. 克隆本仓库或直接下载单文件
git clone https://github.com/vivi-shiki/age-of-innovation-ai.git

# 2. 校验完整性
cd age-of-innovation-ai
sha256sum -c SHA256SUMS.txt

# 3. 挂载所需版本为 grandmaster-net.json（二选一）
mkdir -p /path/to/models
# 选用旧架构现网主力（推荐用于常规基础+扩展对局）
cp models/legacy/fast-v14-iter0150-champion.json /path/to/models/grandmaster-net.json
# 或选用新架构 vnext-v3（推荐用于后继盘面搜索 / 新板块与 DIY 扩展泛化）
# cp models/vnext/vnext-v3-iter0005-champion.json /path/to/models/grandmaster-net.json

# 4. 启动服务（强制启用 Rust/WASM 内核与神经模型校验）
AOI_KERNEL=rust AOI_REQUIRE_NEURAL=1 AOI_MODELS_DIR=/path/to/models npm run server
```

Windows PowerShell 示例：

```powershell
$models = "C:\path\to\models"
New-Item -ItemType Directory -Force $models | Out-Null
Copy-Item .\models\legacy\fast-v14-iter0150-champion.json "$models\grandmaster-net.json"

$env:AOI_KERNEL = "rust"
$env:AOI_REQUIRE_NEURAL = "1"
$env:AOI_MODELS_DIR = $models
npm run server
```

启动后访问健康与模型状态接口确认装载成功：

```bash
curl http://localhost:3000/api/ai/model-status
```

预期返回示例（以 `fast-v14` 为例）：

```json
{
  "arch": "fast-v14",
  "version": "ai29-fast-champion",
  "stateDim": 2512,
  "actionDim": 252,
  "hiddenDim": 512,
  "attnDim": 64,
  "loaded": true,
  "inferenceReady": true,
  "sha256": "06aff0e867107e036bab371ba51c30f6d67791aa2292cf2d1372e30d64c1b458"
}
```

### 方式二：通过 HTTP API 调用 AI 决策

```bash
curl -X POST http://localhost:3000/api/ai/decide \
  -H "Content-Type: application/json" \
  -d '{
    "state": { "...": "当前 GameState（含 full 合约 47 状态）" },
    "sims": 48,
    "full": false
  }'
```

更多关于 Docker Compose 挂载、联机房间自动 AI、Rust/WASM/TS 编程调用、网络 JSON Schema 与独立前向计算公式的说明，请完整阅读 **[docs/INTEGRATION.md](docs/INTEGRATION.md)**。

---

## 选型建议：应该选哪个权重？

- **追求最高综合棋力（基础 + 官方扩展「过去与未来」）**：选择 **`models/legacy/fast-v14-iter0150-champion.json`**，配合 `sims = 48`（或深度模式 `96`）MaxN-PUCT 树搜索。
- **需要兼容 DIY / 自定义板块 / 船扩等新规则，或偏好单步毫秒级响应**：选择 **`models/vnext/vnext-v3-iter0005-champion.json`**，其变长语义集合编码不依赖固定派系/地图 ID 表，开箱支持新板块泛化。

## 许可证

本仓库文档、清单与公开权重以 [MIT License](LICENSE) 发布。规则本身与《大创造时代 / 神秘大地：革新》（*Age of Innovation*）桌游知识产权归原出版商与作者所有。
