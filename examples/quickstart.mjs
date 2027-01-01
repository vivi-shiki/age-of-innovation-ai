// Standalone zero-backend quickstart demo.
// Run directly with Node.js >= 18 (zero `npm install` required):
//   node examples/quickstart.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAoiAi } from '../sdk/index.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wasmBytes = fs.readFileSync(path.join(root, 'sdk/aoi_core.wasm'));

const modelsToTest = [
  {
    label: 'Legacy fast-v14 (Iter 0340)',
    file: 'models/legacy/fast-v14-iter0340-champion.json',
    searchOpts: { sims: 16 },
  },
  {
    label: 'vNext vnext-v4 (D2 Iter 0015)',
    file: 'models/vnext/vnext-v4-d2-iter0015-champion.json',
    searchOpts: { temperature: 0, paretoK: 2 },
  },
];

for (const cfg of modelsToTest) {
  console.log(`\n=== ${cfg.label} ===`);
  const tLoad = performance.now();
  const modelBytes = fs.readFileSync(path.join(root, cfg.file));
  const ai = await createAoiAi({ wasm: wasmBytes, model: modelBytes });
  console.log(
    `Loaded arch=${ai.model.arch} version=${ai.model.version} kind=${ai.model.kind} in ${(performance.now() - tLoad).toFixed(1)} ms (wasmMem=${(ai.memoryBytes() / 1048576).toFixed(1)} MiB)`,
  );

  let state = ai.createGame(
    {
      playerCount: 4,
      mapId: 'aoi-base',
      setupMode: { kind: 'draft', order: 'reverseSnake' },
      expansion: true,
      enhanced: true,
    },
    'quickstart-seed-47',
  );

  // Run 6 consecutive AI decisions (verifying legality & state invariants on every move)
  for (let step = 1; step <= 6; step += 1) {
    const t0 = performance.now();
    const decision = ai.chooseMove(state, cfg.searchOpts);
    const ms = (performance.now() - t0).toFixed(1);

    for (const mv of decision.moves) {
      const err = ai.validateMove(state, decision.seat, mv);
      if (err !== null) {
        throw new Error(`Illegal move from ${ai.model.arch}: ${err}`);
      }
      state = ai.applyMove(state, decision.seat, mv).state;
    }

    const inv = ai.invariantErrors(state);
    if (inv.length > 0) {
      throw new Error(`Invariant errors: ${inv.join(', ')}`);
    }

    console.log(
      `  Step ${step}: seat=${decision.seat} move=${JSON.stringify(decision.move)} (${decision.moves.length} atomic, vpPred=${decision.vpPred.toFixed(1)}, ${ms} ms)`,
    );
  }
  console.log(
    `  Memory check: wasmMem=${(ai.memoryBytes() / 1048576).toFixed(1)} MiB, resets=${ai.resetCount()}`,
  );
}

console.log('\nAll standalone SDK checks passed (0 illegal moves, 0 invariant errors).');
