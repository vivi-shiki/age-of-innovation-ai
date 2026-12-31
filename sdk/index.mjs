// Zero-dependency standalone JS/WASM SDK for Age of Innovation AI (Contract 47).
// Works in Node.js (>=18) and modern browsers (including Web Workers) with no external dependencies.

/** Contract 47 wire dictionary. Order is part of the binary ABI — do not reorder. */
export const tables = {
  faction: [
    'blessed',
    'felines',
    'goblins',
    'illusionists',
    'inventors',
    'lizards',
    'moles',
    'monks',
    'navigators',
    'omar',
    'philosophers',
    'psychics',
    'aristocrats',
    'mechas',
    'urbaneers',
    'riverguards',
    'libellas',
    'futurists',
  ],
  palace: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
  competency: [
    'incomeBookPower',
    'bonusToolVpCoins',
    'passLowestScience',
    'incomeToolLevel',
    'bonusSpades',
    'tower',
    'incomeVpCoins',
    'passCityVp',
    'borderWorkshopVp',
    'actionPower4',
    'scholarVp',
    'annexes',
    'bookUnlock',
    'timeTravelPowerTool',
    'cityVpBook',
    'sailingTool',
    'actionGuildVpCoins',
  ],
  innovation: [
    'palace',
    'colleges',
    'workshop',
    'libraries',
    'steel',
    'school',
    'university',
    'monument',
    'guild',
    'deusExMachina',
    'tradingRoutes',
    'professors',
    'communications',
    'architecture',
    'steamPower',
    'leagueOfCities',
    'sewerage',
    'census',
    'ponteVecchio',
    'metropolis',
    'constitution',
  ],
  map: ['aoi-base', 'aoi-small'],
  bonus: [
    'riverWorkshop',
    'scholarSend',
    'guildBuild',
    'bigBuildingsPass',
    'spadeAction',
    'bridgeAction',
    'levelAction',
    'schoolsPass',
    'power4coins2',
    'coins6',
    'timeTravelAction',
    'bridgePass',
    'workshopPass',
  ],
  city: ['tools', 'spades', 'books', 'coins', 'levels', 'power', 'scholar', 'unlock'],
  round: [
    'workshopLaw',
    'workshopBanking',
    'guildLaw',
    'guildMedicine',
    'schoolBanking',
    'bigMedicine',
    'bigBanking',
    'spadeEngineering',
    'levelMedicine',
    'cityEngineering',
    'trackEngineering',
    'innovationLaw',
  ],
  planning: ['desert', 'plains', 'swamp', 'lake', 'forest', 'mountain', 'wasteland'],
};

export const vocabulary = [...new Set(Object.values(tables).flat().map(String))];
const initialVocabulary = new Map(vocabulary.map((v, i) => [v, i]));
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf8', { fatal: true, ignoreBOM: true });

const DEFAULT_MAX_MEMORY_BYTES = 256 * 1024 * 1024;
const DEFAULT_MIN_HEADROOM_BYTES = 64 * 1024 * 1024;

/** Default relative-score opponent weight (gamma) for vNext search by player count. */
export function resolveVnextGamma(playerCount) {
  if (!Number.isFinite(playerCount) || playerCount <= 2) return 1.0;
  if (playerCount === 3) return 0.5;
  if (playerCount === 4) return 0.32;
  return 0.25;
}

/** Encode a JS value into AOI Contract 47 wire version 1 binary frame. */
export function pack(value) {
  const out = [47, 1];
  const seen = new Map(initialVocabulary);
  const put = (x) => {
    while (x >= 128) {
      out.push((x & 127) | 128);
      x >>>= 7;
    }
    out.push(x);
  };
  const buf = new DataView(new ArrayBuffer(8));
  function write(v, depth) {
    if (depth > 96) throw new Error('kernel nesting');
    if (v === undefined) {
      out.push(0);
      return;
    }
    if (v === null) {
      out.push(1);
      return;
    }
    if (typeof v === 'boolean') {
      out.push(v ? 3 : 2);
      return;
    }
    if (typeof v === 'number') {
      if (Number.isInteger(v) && Math.abs(v) < 0x40000000 && !Object.is(v, -0)) {
        out.push(4);
        put(v < 0 ? -2 * v - 1 : v * 2);
      } else {
        buf.setFloat64(0, v, true);
        out.push(5);
        for (let i = 0; i < 8; i++) out.push(buf.getUint8(i));
      }
      return;
    }
    if (typeof v === 'string') {
      const id = seen.get(v);
      if (id !== undefined) {
        out.push(6);
        put(id);
        return;
      }
      seen.set(v, seen.size);
      const bytes = textEncoder.encode(v);
      if (textDecoder.decode(bytes) !== v) throw new Error('invalid UTF-16');
      out.push(7);
      put(bytes.length);
      for (const b of bytes) out.push(b);
      return;
    }
    if (Array.isArray(v)) {
      out.push(8);
      put(v.length);
      for (const x of v) write(x, depth + 1);
      return;
    }
    if (typeof v !== 'object') throw new Error('unsupported kernel value');
    const keys = Object.keys(v);
    out.push(9);
    put(keys.length);
    for (const key of keys) {
      write(key, depth + 1);
      write(v[key], depth + 1);
    }
  }
  write(value, 0);
  return Uint8Array.from(out);
}

/** Decode an AOI Contract 47 wire version 1 binary frame into a JS value. */
export function unpack(bytes) {
  const strings = vocabulary.slice();
  let pos = 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const byte = () => view.getUint8(pos++);
  function uint() {
    let x = 0;
    for (let i = 0; i < 35; i += 7) {
      const b = byte();
      x += (b & 127) * 2 ** i;
      if (b < 128 && x <= 0xffffffff) return x;
    }
    throw new Error('invalid length');
  }
  function read(depth) {
    if (depth > 96) throw new Error('kernel nesting');
    switch (byte()) {
      case 0:
        return undefined;
      case 1:
        return null;
      case 2:
        return false;
      case 3:
        return true;
      case 4: {
        const u = uint();
        return u & 1 ? -(u + 1) / 2 : u / 2;
      }
      case 5:
        pos += 8;
        return view.getFloat64(pos - 8, true);
      case 6: {
        const word = strings[uint()];
        if (word === undefined) throw new Error('bad reference');
        return word;
      }
      case 7: {
        const n = uint();
        if (n > bytes.length - pos) throw new Error('truncated');
        const s = textDecoder.decode(bytes.subarray(pos, pos + n));
        pos += n;
        strings.push(s);
        return s;
      }
      case 8: {
        const a = [];
        for (let n = uint(); n; n--) a.push(read(depth + 1));
        return a;
      }
      case 9: {
        const o = {};
        for (let n = uint(); n; n--) {
          const k = read(depth + 1);
          if (typeof k !== 'string' || Object.hasOwn(o, k)) throw new Error('bad key');
          const v = read(depth + 1);
          if (k === '__proto__') {
            Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
          } else {
            o[k] = v;
          }
        }
        return o;
      }
      default:
        throw new Error('invalid tag');
    }
  }
  if (byte() !== 47 || byte() !== 1) throw new Error('invalid kernel version');
  const value = read(0);
  if (pos !== bytes.length) throw new Error('trailing data');
  return value;
}

const PUCT_ARCHES = new Set([
  'attn-v6',
  'attn-v7',
  'fast-v8',
  'fast-v9',
  'fast-v10',
  'fast-v11',
  'fast-v12',
  'fast-v13',
  'fast-v14',
]);

function toUint8Array(input) {
  if (input instanceof Uint8Array) return input;
  if (typeof input === 'string') return textEncoder.encode(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  throw new TypeError('Expected Uint8Array, Buffer, ArrayBuffer, or JSON string');
}

function serializeModelForWasm(net) {
  const json = JSON.stringify(net, (_k, v) => (v instanceof Float64Array ? Array.from(v) : v));
  return textEncoder.encode(json);
}

/**
 * Instantiate the zero-import `aoi_core.wasm` kernel with automatic linear-memory reclamation.
 *
 * WebAssembly linear memory can grow but cannot shrink back to the host OS. When a call pushes
 * linear memory beyond `max(maxMemoryBytes, postLoadBaselineBytes + minHeadroomBytes)`, the
 * host safely recycles the WASM instance after the call returns and transparently reloads
 * models on the next inference call.
 *
 * @param {WebAssembly.Module} module Compiled WebAssembly.Module of `sdk/aoi_core.wasm`
 * @param {{ maxMemoryBytes?: number, minHeadroomBytes?: number }} [options]
 */
export function instantiateKernel(module, options = {}) {
  if (WebAssembly.Module.imports(module).length) {
    throw new Error('Unexpected WASM imports');
  }
  const instantiate = () => new WebAssembly.Instance(module).exports;
  let abi = instantiate();
  const maxMemoryBytes =
    options?.maxMemoryBytes === undefined ? DEFAULT_MAX_MEMORY_BYTES : Math.max(0, options.maxMemoryBytes);
  const minHeadroomBytes =
    options?.minHeadroomBytes === undefined ? DEFAULT_MIN_HEADROOM_BYTES : Math.max(0, options.minHeadroomBytes);
  const slots = [undefined, undefined];
  const reloaders = new WeakMap();
  let nextSlot = 0;
  let resets = 0;
  let postLoadBaselineBytes = 0;

  function isReloadable(ref) {
    const isResidentHandle = Boolean(ref?.__aoiWasmModel);
    return !isResidentHandle || reloaders.has(ref);
  }

  function canAutoReset() {
    return slots.every((s) => !s || isReloadable(s.ref));
  }

  function resetInstance() {
    slots[0] = undefined;
    slots[1] = undefined;
    nextSlot = 0;
    postLoadBaselineBytes = 0;
    abi = instantiate();
    resets += 1;
  }

  function maybeReclaimMemory() {
    if (maxMemoryBytes <= 0) return;
    const effectiveLimit =
      minHeadroomBytes > 0
        ? Math.max(maxMemoryBytes, postLoadBaselineBytes + minHeadroomBytes)
        : maxMemoryBytes;
    if (abi.memory.buffer.byteLength > effectiveLimit && canAutoReset()) {
      resetInstance();
    }
  }

  function callRaw(skipReclaim, name, ...args) {
    const bytes = pack([name, args]);
    let result;
    try {
      const ptr = abi.reserve(bytes.length);
      new Uint8Array(abi.memory.buffer, ptr, bytes.length).set(bytes);
      const size = abi.execute();
      if (!size) throw new Error('Invalid kernel packet');
      result = unpack(new Uint8Array(abi.memory.buffer, abi.output(), size));
    } catch (error) {
      resetInstance();
      throw error;
    }
    if (!skipReclaim) maybeReclaimMemory();
    if (!Array.isArray(result) || result[0] !== null) {
      throw new Error(String(Array.isArray(result) ? result[0] : 'invalid response'));
    }
    return result[1];
  }

  function call(name, ...args) {
    return callRaw(false, name, ...args);
  }

  function loadRawIntoSlot(slot, bytes) {
    const ptr = abi.reserve(bytes.length);
    new Uint8Array(abi.memory.buffer, ptr, bytes.length).set(bytes);
    const ok = Boolean(abi.load_model(slot));
    if (ok) {
      postLoadBaselineBytes = Math.max(postLoadBaselineBytes, abi.memory.buffer.byteLength);
    }
    return ok;
  }

  function loadModelBytes(bytesInput, reloadBytes) {
    const bytes = toUint8Array(bytesInput);
    const slot = nextSlot;
    nextSlot = (nextSlot + 1) % 2;
    if (!loadRawIntoSlot(slot, bytes)) {
      slots[slot] = undefined;
      return null;
    }
    const meta = callRaw(true, 'modelMeta', slot);
    if (!meta) {
      slots[slot] = undefined;
      return null;
    }
    const handle = {
      __aoiWasmModel: true,
      slot,
      ...meta,
    };
    slots[slot] = { ref: handle };
    if (reloadBytes) reloaders.set(handle, () => toUint8Array(reloadBytes()));
    return handle;
  }

  function modelSlot(net) {
    if (slots[0]?.ref === net) return 0;
    if (slots[1]?.ref === net) return 1;
    const slot = nextSlot;
    nextSlot = (nextSlot + 1) % 2;
    const reload = reloaders.get(net);
    const bytes = reload ? reload() : serializeModelForWasm(net);
    if (!loadRawIntoSlot(slot, bytes)) {
      slots[slot] = undefined;
      throw new Error('Invalid neural weights');
    }
    slots[slot] = { ref: net };
    return slot;
  }

  return {
    module,
    call,
    memoryBytes: () => abi.memory.buffer.byteLength,
    resetCount: () => resets,
    loadModelBytes,
    createGame: (options, seed) => call('createGame', options, seed),
    getActiveSeat: (g) => call('getActiveSeat', g),
    getLegalMoves: (g, seat) => call('getLegalMoves', g, seat),
    validateMove: (g, seat, move) => call('validateMove', g, seat, move),
    applyMove: (g, seat, move) => call('applyMove', g, seat, move),
    invariantErrors: (g) => call('invariantErrors', g),
    pureSearch: (net, g, budget = 24, gumbelScale = 0, gumbelSeed = 0) =>
      call('pureSearch', modelSlot(net), g, budget, gumbelScale, gumbelSeed),
    puctSearch: (net, g, sims = 48, gumbelScale = 0, gumbelSeed = 0) =>
      call('puctSearch', modelSlot(net), g, sims, gumbelScale, gumbelSeed),
    vnextSearch: (net, g, opts) => call('vnextSearch', modelSlot(net), g, opts ?? null),
  };
}

/**
 * High-level zero-backend AI engine factory.
 * Supports both legacy `fast-v14` and next-gen `vnext-v4` (as well as `vnext-v3`) JSON weights transparently.
 *
 * @param {{
 *   wasm: WebAssembly.Module | ArrayBuffer | ArrayBufferView,
 *   model?: ArrayBuffer | ArrayBufferView | string,
 *   reloadModel?: () => ArrayBuffer | ArrayBufferView | string,
 *   maxMemoryBytes?: number,
 *   minHeadroomBytes?: number,
 * }} config
 */
export async function createAoiAi(config) {
  if (!config || !config.wasm) {
    throw new TypeError('createAoiAi requires `{ wasm }` (bytes or WebAssembly.Module)');
  }
  const wasmModule =
    config.wasm instanceof WebAssembly.Module
      ? config.wasm
      : await WebAssembly.compile(toUint8Array(config.wasm));
  const kernel = instantiateKernel(wasmModule, {
    maxMemoryBytes: config.maxMemoryBytes,
    minHeadroomBytes: config.minHeadroomBytes,
  });

  let activeModel = null;

  function loadModel(modelInput, reloadModel) {
    const bytes = toUint8Array(modelInput);
    const handle = kernel.loadModelBytes(bytes, reloadModel ?? (() => bytes));
    if (!handle) {
      throw new Error('Failed to load neural network weights into WASM kernel');
    }
    activeModel = handle;
    return handle;
  }

  if (config.model !== undefined) {
    loadModel(config.model, config.reloadModel);
  }

  function chooseMove(state47, options = {}) {
    const targetModel = options.model ?? activeModel;
    if (!targetModel) {
      throw new Error('No model loaded; call loadModel(bytes) or pass `{ model }` to createAoiAi()');
    }
    if (targetModel.kind === 'vnext') {
      const gamma =
        options.gamma !== undefined
          ? options.gamma
          : resolveVnextGamma(state47?.options?.playerCount);
      const searchOpts = {
        temperature: options.temperature ?? 0,
        rngSeed: options.rngSeed ?? 0,
        gamma,
        ...(options.paretoK !== undefined ? { paretoK: options.paretoK } : {}),
        ...(options.leechThreshold !== undefined ? { leechThreshold: options.leechThreshold } : {}),
      };
      const raw = kernel.vnextSearch(targetModel, state47, searchOpts);
      return {
        kind: 'vnext',
        arch: targetModel.arch,
        version: targetModel.version,
        seat: raw.seat,
        move: raw.execSeq[0],
        moves: raw.execSeq,
        utility: raw.chosenUtility,
        vpPred: raw.seatScores?.[raw.seat] ?? 0,
        seatScores: raw.seatScores,
        raw,
      };
    }

    const sims = Math.max(1, Math.min(96, Math.round(options.sims ?? 48)));
    const gumbelScale = options.gumbelScale ?? 0;
    const gumbelSeed = options.gumbelSeed ?? 0;
    const raw = PUCT_ARCHES.has(targetModel.arch)
      ? kernel.puctSearch(targetModel, state47, sims, gumbelScale, gumbelSeed)
      : kernel.pureSearch(targetModel, state47, sims, gumbelScale, gumbelSeed);
    const move = raw.moves[raw.pick];
    return {
      kind: 'net',
      arch: targetModel.arch,
      version: targetModel.version,
      seat: raw.seat,
      move,
      moves: move ? [move] : [],
      winValue: raw.winValue,
      vpPred: raw.vpPred,
      probs: raw.probs,
      raw,
    };
  }

  return {
    kernel,
    get model() {
      return activeModel;
    },
    memoryBytes: kernel.memoryBytes,
    resetCount: kernel.resetCount,
    loadModel,
    chooseMove,
    createGame: kernel.createGame,
    getActiveSeat: kernel.getActiveSeat,
    getLegalMoves: kernel.getLegalMoves,
    validateMove: kernel.validateMove,
    applyMove: kernel.applyMove,
    invariantErrors: kernel.invariantErrors,
  };
}
