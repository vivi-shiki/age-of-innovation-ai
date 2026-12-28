export type Seat = number;

export interface Contract47SetupOptions {
  playerCount: number;
  mapId: 'aoi-base' | 'aoi-small';
  setupMode: { kind: 'sets' } | { kind: 'draft'; order: 'reverseSnake' | 'snake' };
  expansion?: boolean;
  enhanced?: boolean;
}

/** Contract 47 authoritative GameState (JSON-serializable object accepted by `aoi_core.wasm`). */
export interface Contract47GameState {
  contractVersion: 47;
  version: number;
  round: number;
  phase: 'setup' | 'round' | 'ended' | string;
  options: Contract47SetupOptions & Record<string, unknown>;
  players: Array<Record<string, unknown>>;
  board: Record<string, unknown>;
  hexes: Record<string, unknown>;
  cities: Array<Record<string, unknown>>;
  pending: Array<{ seat: Seat; kind: string; [key: string]: unknown }>;
  turn?: { seat: Seat; [key: string]: unknown } | null;
  turnOrder: Seat[];
  nextTurnOrder: Seat[];
  finalScores?: Array<{ seat: Seat; total: number; breakdown: Record<string, number> }>;
  [key: string]: unknown;
}

/** Contract 47 Move union object (e.g. `{ t: 'decide', choice: ... }`, `{ t: 'pass', ... }`, etc.). */
export interface Contract47Move {
  t: string;
  [key: string]: unknown;
}

export interface WasmResidentModel {
  readonly __aoiWasmModel: true;
  readonly slot: number;
  readonly kind: 'net' | 'vnext';
  readonly arch: string;
  readonly version: string;
  readonly stateDim: number;
  readonly actionDim: number;
  readonly hiddenDim: number;
  readonly attnDim: number;
  readonly policyBias: number;
  readonly isPure: boolean;
  readonly calibration?: number[];
}

export interface PuctSearchResult {
  seat: Seat;
  moves: Contract47Move[];
  s: number[];
  actions: number[][];
  logits: number[];
  probs: number[];
  pick: number;
  winValue: number;
  vpPred: number;
}

export interface VnextSearchOptions {
  seat?: Seat;
  gamma?: number;
  temperature?: number;
  rngSeed?: number;
  includeEncoded?: boolean;
  paretoK?: number;
  leechThreshold?: boolean;
}

export interface VnextSearchResult {
  stage: 0 | 1 | 2;
  seat: Seat;
  pickIndex: number;
  execSeq: Contract47Move[];
  chosenUtility: number;
  seatScores: number[];
  chosenResiduals: number[];
  numEndpoints: number;
  forwardsCount: number;
}

export interface ChooseMoveOptions extends VnextSearchOptions {
  /** Override resident model handle (defaults to the most recently loaded model). */
  model?: WasmResidentModel;
  /** Search simulations for `fast-v14` (clamped 1..96, default 48; 16=fast, 48=standard, 96=deep). */
  sims?: number;
  gumbelScale?: number;
  gumbelSeed?: number;
}

export interface ChooseMoveResult {
  kind: 'net' | 'vnext';
  arch: string;
  version: string;
  seat: Seat;
  /** Immediate next Contract 47 Move to execute. */
  move: Contract47Move;
  /** Full atomic Move sequence (`vnext-v3` may return a multi-step macro sequence; `fast-v14` returns 1 move). */
  moves: Contract47Move[];
  vpPred: number;
  winValue?: number;
  probs?: number[];
  utility?: number;
  seatScores?: number[];
  raw: PuctSearchResult | VnextSearchResult;
}

export interface AoiKernel {
  readonly module: WebAssembly.Module;
  call<T = unknown>(name: string, ...args: unknown[]): T;
  loadModelBytes(
    bytes: ArrayBuffer | ArrayBufferView | string,
    reloadBytes?: () => ArrayBuffer | ArrayBufferView | string,
  ): WasmResidentModel | null;
  createGame(options: Contract47SetupOptions, seed: string): Contract47GameState;
  getActiveSeat(state: Contract47GameState): Seat | null;
  getLegalMoves(state: Contract47GameState, seat: Seat): Contract47Move[];
  validateMove(state: Contract47GameState, seat: Seat, move: Contract47Move): string | null;
  applyMove(
    state: Contract47GameState,
    seat: Seat,
    move: Contract47Move,
  ): { state: Contract47GameState; events: unknown[] };
  invariantErrors(state: Contract47GameState): string[];
  pureSearch(
    net: WasmResidentModel | object,
    state: Contract47GameState,
    budget?: number,
    gumbelScale?: number,
    gumbelSeed?: number,
  ): PuctSearchResult;
  puctSearch(
    net: WasmResidentModel | object,
    state: Contract47GameState,
    sims?: number,
    gumbelScale?: number,
    gumbelSeed?: number,
  ): PuctSearchResult;
  vnextSearch(
    net: WasmResidentModel | object,
    state: Contract47GameState,
    opts?: VnextSearchOptions,
  ): VnextSearchResult;
}

export interface AoiAiEngine {
  readonly kernel: AoiKernel;
  readonly model: WasmResidentModel | null;
  loadModel(
    modelBytes: ArrayBuffer | ArrayBufferView | string,
    reloadModel?: () => ArrayBuffer | ArrayBufferView | string,
  ): WasmResidentModel;
  chooseMove(state47: Contract47GameState, options?: ChooseMoveOptions): ChooseMoveResult;
  createGame(options: Contract47SetupOptions, seed: string): Contract47GameState;
  getActiveSeat(state: Contract47GameState): Seat | null;
  getLegalMoves(state: Contract47GameState, seat: Seat): Contract47Move[];
  validateMove(state: Contract47GameState, seat: Seat, move: Contract47Move): string | null;
  applyMove(
    state: Contract47GameState,
    seat: Seat,
    move: Contract47Move,
  ): { state: Contract47GameState; events: unknown[] };
  invariantErrors(state: Contract47GameState): string[];
}

export declare const tables: Readonly<Record<string, readonly (string | number)[]>>;
export declare const vocabulary: readonly string[];
export declare function pack(value: unknown): Uint8Array;
export declare function unpack(bytes: Uint8Array): unknown;
export declare function instantiateKernel(module: WebAssembly.Module): AoiKernel;
export declare function createAoiAi(config: {
  wasm: WebAssembly.Module | ArrayBuffer | ArrayBufferView;
  model?: ArrayBuffer | ArrayBufferView | string;
  reloadModel?: () => ArrayBuffer | ArrayBufferView | string;
}): Promise<AoiAiEngine>;
