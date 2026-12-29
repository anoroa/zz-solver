# ZZ Studio

A browser-only **3×3 Rubik's Cube workbench for the ZZ method (EOLine)**. ZZ Studio is built in
milestones. **Milestone 1 — cube engine, physical validation and the six-face editor — is complete
and verified.** **Milestone 2, Part 1 — the solver architecture and the complete EO (edge
orientation) phase — is complete and verified**, and **Milestone 2, Part 4 — genuine ZZ Last Layer — is complete and verified.** All four solver stages
now produce a full verified solution; the UI is wired to the solver (Milestone 3) and includes
an EO Trainer (Milestone 4) with polish and release readiness (Milestone 6).

> **Status: Milestone 6.** The pure `src/solver/` module implements EO, EOLine, F2L and a
> two-phase LL solver using only EO-preserving moves. `solveZZ` verifies the complete flattened
> algorithm against the original cube before returning success. “Generate solutions” is live for
> legal cubes (Milestone 3), “EO Trainer” is live for edge-orientation practice (Milestone 4),
> and polish/release-readiness work is complete (Milestone 6). “Scramble Generator” and
> “Settings” remain disabled placeholders.

## What works today

- **Six-face sticker editor** (`U R F D L B`) with a fixed centre scheme, click-to-paint palette,
  live colour counts, editable non-centre stickers, fixed centres, Reset, Random scramble, Paste
  scramble (with notation normalisation), and Copy scramble.
- **Live physical validation** after every edit: centres, colour counts, corner pieces, edge
  pieces, corner-twist sum, edge-flip sum and permutation parity. Invalid states block the solver
  button and explain what is wrong in plain language, down to facelet names such as `U9` or `R1`.
- **3D preview** (Three.js) that mirrors the 2D net sticker-for-sticker. Drag to orbit; if WebGL
  cannot start, an accessible fallback message is shown and the rest of the app keeps working.
- **Pure cube mathematics engine** in `src/cube`: cubie and facelet representations, `cp/co/ep/eo`
  arithmetic, all 18 face turns, slices `M E S`, rotations `x y z`, composition, inversion,
  notation parsing/formatting/simplification, random scrambles and legality checking. It has no
  React/DOM dependency and is ready to run inside a Web Worker.
- **Pure ZZ solver module** in `src/solver`: typed stage results and cumulative stage boundaries,
  solution validation and independent replay verification, deterministic EO/EOLine searches, exact-coordinate block-table F2L and complete two-phase LL search
  (with limits, progress events and explicit failures). No React/DOM dependency; worker-ready. See
  [ZZ solver](#zz-solver-milestone-2-parts-14).
- **305 automated tests** across 23 files, including an independent 3D facelet oracle for moves,
  independent facelet-colour EO, EOLine and F2L checkers, plus a solved-facelet LL checker derived
  from sticker geometry.
- **Honest roadmap UI**: the solver card lists the ZZ pipeline (`EO → EOLine → F2L → LL`),
  “Generate solutions” is live for legal cubes (Milestone 3), and “EO Trainer” is live
  (Milestone 4).

## Quick start

Requirements: Node.js **20.19+** or **22.12+** (Vite 7) and npm. This workspace was built with Node
26.15.1 and npm 11.21.3.

```bash
npm install        # install dependencies (only needed once)
npm run dev        # start the Vite dev server at http://localhost:5173
npm run build      # type-check, then build the production bundle into dist/
npm run preview    # serve the production build at http://localhost:4173
npm run typecheck  # strict TypeScript check, no emit
npm test           # run all Vitest tests once
npm run test:watch # run Vitest in watch mode
```

In this specific workspace Node was installed locally, so prefix commands with:

```bash
export PATH="$HOME/.local/node/bin:$PATH"
```

The app is fully static and browser-only: no backend, no accounts, no network calls and no data
leaves the device.

## Using the editor

The 2D net is laid out as the standard unfolded cube:

```text
        [ U ]
[ L ]  [ F ]  [ R ]  [ B ]
        [ D ]
```

1. Pick a paint colour from the **palette**. Each swatch shows its letter, colour/face name and
   how many of the 9 stickers of that colour are currently on the cube (`9/9` turns green, counts
   under 9 are neutral, counts over 9 turn red).
2. Click any non-centre sticker to paint it. The palette, 2D net, 3D preview and validation report
   all update from the same state. **Centre stickers are fixed** and cannot be painted.
3. Or use **Random scramble** (20 moves, never two moves on the same axis in a row), or **Paste
   scramble** and enter notation such as `R U R' U' F2 L D` or `R2, (F' D) M2`.
4. **Reset** returns to the solved cube and clears the scramble strip.
5. The scramble strip shows the active scramble and has a copy button. If you hand-edit a
   scrambled cube, the strip is marked “edited by hand”.

The validation panel is always visible next to the 3D preview on desktop and directly below the
editor on narrow screens. The “Generate solutions” button is live for legal cubes in Milestone 3:
click it to generate multiple genuine, fully verified ZZ solutions with stage-by-stage comparison
and interactive move playback.

### Fixed colour scheme

| Face | Colour | Palette name |
| ---- | ------ | ------------ |
| `U`  | white  | White        |
| `R`  | red    | Red          |
| `F`  | green  | Green        |
| `D`  | yellow | Yellow       |
| `L`  | orange | Orange       |
| `B`  | blue   | Blue         |

This is the standard Western/BOY scheme and is currently the only supported scheme.

## Cube conventions and mathematics

The engine is documented in code comments and in this section. All of it is tested.

### Facelets

- 54 stickers, facelet indices `0..53`, in six blocks of 9 in the order **U, R, F, D, L, B**:
  `U1..U9 = 0..8`, `R1..R9 = 9..17`, `F1..F9 = 18..26`, `D1..D9 = 27..35`, `L1..L9 = 36..44`,
  `B1..B9 = 45..53`.
- Within each face, stickers are **row-major as seen from outside the cube**: indices 0,1,2 are
  the top row, 3,4,5 the middle row and 6,7,8 the bottom row (so 0,3,6 form the left column).
  For example `U1 U2 U3` is the top row of the U face and `R1 R4 R7` is its left column.
- On the net, `U`'s top row touches `B`, `D`'s top row touches `F`, `B` is drawn as seen from
  behind, `R`'s right edge runs towards the back and `L`'s right edge runs towards the front.
- Centres are at facelet indices `4, 13, 22, 31, 40, 49` and always carry `U, R, F, D, L, B`
  respectively.
- A facelet is also represented geometrically: integer lattice position `[-1..1]³` plus an outward
  unit normal (x right/R, y up/U, z front/F). `FACELET_GEOMETRY` in `src/cube/geometry.ts` holds
  all 54 pairs; `faceletIndexAt(position, normal)` is the inverse lookup.

Example solved colour string (`faceletsToString`):

```text
UUUUUUUUU RRRRRRRRR FFFFFFFFF DDDDDDDDD LLLLLLLLL BBBBBBBBB
```

(whitespace for readability only).

### Cubies

Corners and edges follow the standard Kociemba numbering:

- Corners: `URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB` (`0..7`).
- Edges: `UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR` (`0..11`).

A `CubieCube` holds four arrays:

- `cp[i]` — corner **piece** currently at corner **position** `i`;
- `co[i]` — that piece's twist at position `i` (`0, 1, 2`);
- `ep[i]` — edge piece currently at edge position `i`;
- `eo[i]` — that piece's flip at position `i` (`0, 1`).

Each corner and edge position has a fixed ordered list of facelet slots (`CORNER_FACELETS`,
`EDGE_FACELETS`). A piece with orientation `o` sends its own sticker `n` to slot `(n + o) % k`.
For corners, slot 0 is the U/D-coloured sticker; for edges, slot 0 is the primary U/D or F/B
sticker. `toFacelets(cube)` uses exactly this rule and writes the six fixed centres from
`SOLVED_FACELETS`; `validateFacelets` performs the inverse decoding.

### Composition and state semantics

- `composeCubes(a, b)` means **apply `a`, then `b`**.
- Applying move `M` to state `S` is `composeCubes(S, M)`; `applyMoves(S, moves)` folds left to right.
- `invertCube(cube)` is the two-sided group inverse.
- Verification (implemented by `src/solver/verify.ts` and used by tests) means applying the
  candidate solution to the **original** cubie state and requiring exact equality with the solved
  cubie cube.

### Moves

- Symbols: face turns `U R F D L B`, slices `M E S`, whole-cube rotations `x y z`.
- Amounts: plain = 1 quarter turn clockwise looking at that face from outside; `2` = half turn;
  `'` = 3 quarter turns (counter-clockwise). Internally `Move = { symbol, amount: 1 | 2 | 3 }`.
- The 18 face-turn tables are hand-specified clock-wise quarter turns (standard facelet
  orientation, no F/B mirroring) and are checked against the independent oracle.
- `x`, `y`, `z` are clockwise quarter turns in the direction of `R`, `U`, `F`; their tables are
  **derived from the 3D facelet geometry** (`buildCubieMoveFromGeometry`), not hand-written.
- `M`, `E`, `S` are **not** separate hand tables. They are compositions of face turns and
  rotations: `M = L' x' R`, `E = D' y' U`, `S = F' z B` (equivalently `x = R M' L'`,
  `y = U E' D'`, `z = F S B'`). `M` turns like `L`, `E` like `D`, and `S` like `F`.
- Half and three-quarter turns are cached powers of the quarter-turn base cube.

### Slice and rotation semantics (important)

Slices and rotations are represented as **cubie-frame permutations that pin the centres**: they
permute the 20 corners/edges only, and `toFacelets` always keeps the six centre stickers fixed.
On a physical cube, turning a slice or rotating the whole cube also moves the centres relative to
the outer layers. Because the editor and validator use a fixed-centre colour scheme, a single
slice or rotation quarter turn has the wrong centre-relative parity:

- each face quarter turn is odd on corners **and** odd on edges;
- each slice/rotation quarter turn is even on corners but **odd on edges**.

Therefore a move sequence maps to a reachable fixed-centre cube state **iff** the total number of
slice/rotation quarter turns is even, in addition to the usual orientation sums. Consequences:

- `M`, `M'`, `E`, `E'`, `S`, `S'`, `x`, `y`, `z` alone produce an **unreachable** fixed-centre
  state and fail the parity check. `M2`, `E2`, `S2`, `x2`, `y2`, `z2` are fine.
- Common slice algorithms whose slices cancel parity are fine, e.g. the H-perm
  `M2 U M2 U2 M2 U M2`, `M U M'`, the edge-flip algorithm
  `M' U M' U M' U2 M U M U M U2`, or `R U R' U' F2` style face-turn sequences.
- **Random scrambles and all face-turn scrambles are always legal.**
- The **Paste scramble** box parses slices and rotations like any other move and applies them
  exactly. If the resulting fixed-centre state is unreachable, the validator immediately shows
  `Invalid state` and the parity failure, and the solver stays blocked — the app never pretends the
  state is solvable. The paste hint and this section document the rule.
- Solver output is face-turn only and rotationless: the EO phase may use all six faces, and every
  later stage — including EOLine — is restricted to the EO-preserving faces `R L U D`. EOLine never
  emits `F2`/`B2` either, even though half turns of `F`/`B` preserve EO.

### Notation parser

- Accepted separators (ignored): spaces, tabs, newlines, `,`, `;`, `() [] {}`.
- Accepted prime marks: ASCII `'` and Unicode `’`, `′`, `´`, `` ` ``; all normalise to `'`.
- Moves may be written without spaces (`R2U'M'x`).
- Wide moves (`r`, `u`, `f`, …) are rejected with a specific `NotationError` explaining that they
  are not supported.
- Malformed tokens are rejected with position and reason, e.g. `R3` (unsupported amount),
  `R2'` (double suffix), a stray `'`, `Q` (unexpected character). Parsing never returns an
  algorithm built from a partial input.
- `formatAlgorithm` emits canonical space-separated Singmaster text.
- `simplifyAlgorithm` merges same-symbol moves on the same rotation axis across commuting moves
  (`R L R' → L`, `R M R' → M`), iterating until stable. It preserves the cube transformation,
  never grows the algorithm, is idempotent and does not mutate its input.

### Random scrambles

`generateScramble(length = 20, random = Math.random)` is a standard random-move generator:

- length must be a non-negative integer (otherwise `RangeError`);
- each move chooses an axis different from the previous axis, so neither the same face nor its
  opposite can repeat consecutively;
- a face from that axis, then an amount of 1, 2 or 3 quarter turns.

`createSeededRandom(seed)` in `src/utils/random.ts` is a small deterministic PRNG (mulberry32)
used by tests and available for reproducible scrambles. The snapshot for seed 42 with 20 moves is
pinned in `tests/cube/scramble.test.ts`.

## Cube validation

`validateFacelets(colors)` runs the checks below **in order**. Every check has a `status` of
`pass`, `fail` or `skipped`, a label and a human-readable message; failures also add an entry to
`errors` with `{ code, check, message }`. `cube` is non-null **only** when the whole result is
valid.

| # | Check id           | Guarantees |
| - | ------------------ | ---------- |
| 0 | `structure`        | 54 stickers, each one of `U R F D L B` (returned alone for malformed arrays) |
| 1 | `centers`          | Centres read `U R F D L B`; if not, checks 3–7 are skipped |
| 2 | `counts`           | Each colour appears exactly 9 times |
| 3 | `corners`          | Every corner position decodes to a real corner piece, and each of the 8 pieces appears exactly once |
| 4 | `edges`            | Every edge position decodes to a real edge piece, and each of the 12 pieces appears exactly once |
| 5 | `cornerOrientation`| Twist sum ≡ 0 (mod 3) |
| 6 | `edgeOrientation`  | Flip sum ≡ 0 (mod 2) |
| 7 | `parity`           | Corner and edge permutation parities agree (computed only once both are complete permutations) |

Together these are the necessary and sufficient conditions for a 3×3 sticker pattern (with fixed
centres) to be reachable by legal moves.

Error codes: `STRUCTURE`, `CENTERS`, `COLOR_COUNTS`, `CORNER_IMPOSSIBLE`, `CORNER_MISSING`,
`CORNER_DUPLICATE`, `EDGE_IMPOSSIBLE`, `EDGE_MISSING`, `EDGE_DUPLICATE`, `CORNER_TWIST`,
`EDGE_FLIP`, `PARITY`. Messages name facelets and pieces, for example:

- `Corner position ULB (U1=R, L1=L, B3=B) does not match any corner piece.`
- `Corner piece URF appears 2 times (in positions URF, UFL).`
- `Edge position UR (U6=U, R2=U) does not match any edge piece.`
- `Sum of corner twists is 1 ≡ 1 (mod 3); it must be divisible by 3. A single twisted corner is physically impossible.`
- `Permutation parity mismatch: corners are even, edges are odd.`

`checkCubieLegality(cube)` is a lower-level check on an already-decoded `CubieCube`: array
lengths, permutation validity, orientation ranges, twist/flip sums and parity agreement. It is
intended for solver output verification and tests.

The solver button is still rendered disabled: the solver module exists, but only its EO and
EOLine stages are implemented. The UI copy says a full solver arrives with the remaining Milestone
2 stages and otherwise reflects whether validation currently passes.

## ZZ solver (Milestone 2, Parts 1–4)

`src/solver/` is a pure TypeScript module (no React or DOM imports) with a typed, UI-independent
API. All four stages (EO, EOLine, F2L and LL) are implemented.

### Module layout

| File | Responsibility |
| ---- | -------------- |
| `src/solver/types.ts` | `StageId`, `StageAlgorithm`, `Solution`, `VerifiedSolution`, search limits/stats, progress events, failure reasons (including `EO_NOT_SOLVED` and `EOLINE_NOT_SOLVED`) and result unions |
| `src/solver/limits.ts` | Default budgets (`maxDepth: 30`, `maxExpandedNodes: 5_000_000`), zeroed stats and limit merging/validation |
| `src/solver/stages.ts` | Stage order and metadata (all implemented), stage-specific move sets and typed solver contracts |
| `src/solver/solution.ts` | `createStageAlgorithm`, `validateSolution`, `buildSolution`, `findStageAlgorithm` |
| `src/solver/verify.ts` | `verifySolution`: structure validation + full replay on the original cube |
| `src/solver/eo.ts` | ZZ EO convention helpers (`eoMaskOf`, `isEoSolved`), `EO_MOVE_ORDER` and `solveEo` |
| `src/solver/eoline.ts` | EOLine goal helpers, exact 132-state coordinate, `EOLINE_MOVE_ORDER` and optimal `solveEoline` |
| `src/solver/f2l.ts` | F2L goal/pair helpers, exact block pattern tables, `F2L_MOVE_ORDER` and `solveF2L` |
| `src/solver/ll.ts` | LL preconditions, exact phase-1 coordinate, phase-2 permutation PDBs, `LL_MOVE_ORDER` and `solveLl` |
| `src/solver/solve.ts` | Full EO → EOLine → F2L → LL pipeline and full-candidate verification |
| `src/solver/index.ts` | Public entry point |

### Stage and solution model

- A **`StageAlgorithm`** holds `stage`, its own `moves`, an inclusive `startIndex` and an exclusive
  `endIndex` into the flattened solution. `endIndex - startIndex === moves.length`, and the stages
  must cover the flattened algorithm **contiguously from index 0**.
- A **`Solution`** holds `metric: 'HTM'` (every face turn, including a half turn, costs one move),
  the ordered stage algorithms, the flattened moves and the total `length`.
- `validateSolution` checks stage ids are valid, unique and in ZZ order; checks integer,
  contiguous boundaries; checks every move has a valid symbol (`U R F D L B M E S x y z`) and
  amount (`1 | 2 | 3`); and checks the flattened moves and length match the stage concatenation.
  `buildSolution` throws a `RangeError` with the validation message when given invalid boundaries.
- `verifySolution(initialCube, candidate)` validates the candidate's structure, then applies the
  **complete flattened algorithm** to a clone of `initialCube` and accepts only if the result equals
  the solved cubie state (`isSolvedCube`: identity corner/edge permutations, all orientations 0).
  It never infers success from stage goals or cached state.
  - Rejections: `INVALID_CUBE` (illegal starting cube), `INVALID_SOLUTION` (malformed candidate,
    nothing applied) and `NOT_SOLVED` (algorithm applied, final state reported).
  - A `VerifiedSolution` is branded by a private symbol; only `verifySolution` constructs one, and
    it carries a `verification` summary (`verified`, `movesApplied`, `finalCube`). No unverified
    or partial algorithm is ever returned as a solution.

### EO convention

ZZ edge orientation is **positional**, matching the engine's `eo[i]` array exactly:

- Each edge piece has a **primary sticker**: its `U`/`D` colour for the eight U/D-layer pieces
  (`UR UF UL UB DR DF DL DB`), or its `F`/`B` colour for the four E-slice pieces (`FR FL BL BR`).
- Each edge position has a **primary slot** (slot 0 of `EDGE_FACELETS`): the `U`/`D`-facing sticker
  for the eight U/D-layer positions, the `F`/`B`-facing sticker for the four E-slice positions.
- An edge is **oriented iff its primary sticker is in the current position's primary slot**, which
  is precisely `eo[i] === 0`. The solved EO goal is therefore all twelve `eo[i] === 0`.

The common shorthand “a U/D edge is oriented when its U/D colour is on U/D” is only complete when
combined with the slice rule: an edge in the E slice is oriented when its primary sticker faces
`F`/`B`, so a U/D edge moved into the E slice by `R` is still oriented even though its U/D sticker
no longer faces U or D. The independent test checker in `tests/solver/helpers.ts` rebuilds edge
positions and slot normals from `FACELET_GEOMETRY` alone, reads sticker colours from
`toFacelets`, and applies this physical rule without touching `cube.eo`, `EDGE_FACELETS` ordering
or any move table. It is compared against the engine on known sequences, slices/rotations and
seeded random scrambles.

Consequences (all pinned in tests):

| Turns | EO effect |
| ----- | --------- |
| `U`, `D`, `R`, `L` (any amount) | preserve every edge's orientation |
| `F`, `F'`, `B`, `B'` | flip exactly four layer edges (`F`: UF, DF, FR, FL; `B`: UB, DB, BL, BR) |
| `F2`, `B2` | preserve EO |
| `M`, `M'` | flip the four **M-slice** edges UF, UB, DF, DB |
| `M2` | preserve EO |
| `E`, `E'` / `S`, `S'` | flip the four E-slice / S-slice edges; their half turns preserve EO |
| `x`, `y`, `z` quarter turns | `x` flips UF, UB, DF, DB; `y` flips FR, FL, BL, BR; `z` flips all 12 |

Relation to the ZZ M-slice: the M slice (between `L` and `R`) contains the edges **UF, UB, DF and
DB**. UF and DB are the EOLine line edges that EOLine must place in DF and DB; DF and DB are the
other two M-slice positions. The engine convention reproduces the standard ZZ fact that a quarter
turn of `M` flips those four edges while `M2` leaves EO unchanged (and a single `M` turn on a
fixed-centre cube is parity-illegal, so it is rejected as a state input). For the same reason the
EO search uses **face turns only** — no slices and no rotations — and `R L U D` are the only faces
allowed by the later-stage descriptors. EO-preservation under arbitrary `R/L/U/D` sequences is
tested on every solver result.

### EO search

`solveEo({ cube, limits?, onProgress? })` performs a complete **breadth-first search** on the
12-bit orientation mask (`eoMaskOf`):

- Goal: mask `0` (all edges oriented). If the input is already oriented, it returns immediately
  with an empty algorithm, zero expanded nodes and `visitedStates: 1`.
- Move set and order: all 18 face turns in the fixed order `U, U2, U', R, R2, R', F, F2, F', D, D2,
  D', L, L2, L', B, B2, B'` (`EO_MOVE_ORDER`). Slices and rotations are absent. No same-face
  pruning is used, so each mask is visited once and the first path found is optimal in HTM with
  fully deterministic tie-breaking.
- Transition: for move `b`, `next.eo[i] = eo[b.ep[i]] XOR b.eo[i]`, i.e. destination bit `i` is
  source bit `b.ep[i]` flipped when `b.eo[i]` is 1. Orientation transitions therefore depend only
  on the 12-bit mask, not on corner or edge permutations.
- Only the 2^11 = 2048 even-flip masks are reachable. The tested EO diameter over all 2048 masks is
  **7 moves**; the default `maxDepth` is 30 and `maxExpandedNodes` is 5,000,000, so the defaults
  exhaust the whole space with large headroom (worst case observed across all 2048 masks: 2038
  expanded nodes, i.e. at most 18 transition checks per expanded node).
- A found move list is cloned, applied to a clone of the actual input cube, and checked to leave
  EO solved and to contain face symbols only (`VERIFICATION_FAILED` is a defensive guard) before
  `StageSuccess<'eo'>` is returned with `algorithm`, `moves`, `cubeAfter` and `stats`. The input
  cube is never mutated.
- **Limits**: `maxDepth` must be a non-negative integer (0 permits only an already-oriented cube);
  `maxExpandedNodes` must be a positive integer. Partial `limits` are merged with the defaults.
  Invalid limits fail fast with `INVALID_LIMITS` before any search or event.
- **Failure reasons** (`StageFailure`, no `algorithm` or `cubeAfter` fields): `INVALID_LIMITS`,
  `INVALID_STATE` (illegal cube, e.g. odd flip sum or mismatched permutation parity),
  `DEPTH_LIMIT`, `NODE_LIMIT`, `UNSOLVABLE` (defensive: no reachable EO for an otherwise legal
  orientation state) and `VERIFICATION_FAILED`. Failures include deterministic `stats` and a
  human-readable message.
- **Stats**: `expandedNodes`, `transitionChecks`, `visitedStates`, `maxDepthReached` and
  `frontierSize` (non-goal states still waiting when the search stopped).
- **Progress events** (synchronous, optional `onProgress`): after validation passes,
  `stage-started` (with resolved limits), zero or more `search-progress` snapshots at completed BFS
  layers, then exactly one `stage-completed` (with the moves and stats) or `stage-failed` (with
  reason, message and stats). Validation failures emit no events.
- Solved and known cases: `F` → `F`, `B` → `B`, `F B` → `F B`, `F' B'` → `F B` (same flip mask),
  `F F` → empty. Seeded 20-move scramble 1 produces the pinned result `U L F' U R2 B`
  (6 moves, 1969 expanded nodes, 2047 visited states, 35 440 transition checks).

### EOLine goal and move restrictions

EOLine is the stage immediately after EO. Its input must be a legal cube with **all twelve edges
oriented** (`eo[i] === 0`). Its goal is:

- the **DF** edge piece (edge index `5` in `UR UF UL UB DR DF DL DB FR FL BL BR`, `DF_EDGE_INDEX`)
  is in the **DF** position (`ep[5] === 5`), correctly oriented;
- the **DB** edge piece (edge index `7`, `DB_EDGE_INDEX`) is in the **DB** position
  (`ep[7] === 7`), correctly oriented;
- every edge stays oriented throughout (`eo[i] === 0` for all `i`).

`isEolineSolved(cube)` is exactly `isEoSolved(cube) && ep[5] === 5 && ep[7] === 7`. The other ten
edges and all eight corners are deliberately unconstrained: on a real cube the line is the DF–DB
pair along the bottom of the M slice. The DF position's two stickers live on facelets `D2`/`F8`;
the DB position's on `D8`/`B8`. The independent checker in `tests/solver/helpers.ts`
(`independentEolineFromFacelets` / `independentEolineFromCube`) locates those slots purely from
`FACELET_GEOMETRY` (lattice keys `0,-1,1` and `0,-1,-1`), reads their sticker colours from the 54
facelets, and checks that D2/F8 show `D`/`F` and D8/B8 show `D`/`B` — i.e. piece identity **and**
orientation together, without reading `cube.ep`, `cube.eo`, `EDGE_FACELETS`, `EDGE_COLORS` or any
move table. It also reuses the independent EO checker to confirm all edges are oriented.

**Allowed moves (strict):** only the twelve turns generated by `R`, `L`, `U`, `D` — `R R2 R' L L2
L' U U2 U' D D2 D'` (`EOLINE_MOVE_ORDER`). `F`, `B`, slices `M E S` and rotations `x y z` are
never emitted; even `F2`/`B2`, which happen to preserve EO, are excluded because the ZZ EOLine move
set is strictly `<R, L, U, D>`.

**Why `R/L/U/D` preserve EO:** in the engine convention (see the EO table above), the base cubes
of `R`, `L`, `U` and `D` and their powers all have `eo = [0, …, 0]`. Applying a move `m` to a state
`S` gives `next.eo[i] = S.eo[m.ep[i]] XOR m.eo[i]`; if `S` is fully oriented and `m.eo` is all
zero, `next.eo` is all zero. So every single move and every prefix of an EOLine algorithm
preserves EO. The tests assert EO (engine mask, engine flag, and independent facelet checker) after
**every individual move** of every EOLine result.

### EOLine coordinate and search

The search runs on the exact EOLine coordinate:

```text
(position of the DF edge piece, position of the DB edge piece), encoded posDF * 12 + posDB
```

There are `12 × 12 = 144` slots, of which `12 × 11 = 132` are valid because the two pieces cannot
occupy the same position. For a move `m`, let `destination[p]` be where a piece currently at `p`
ends up (`destination[m.ep[q]] = q`). Then `posDF(S·m) = destination[posDF(S)]` and likewise for
DB, independently of every other piece and orientation. The projection is therefore an exact
homomorphism for the EOLine goal; losing the other pieces cannot hide or create a solution. A
shortest path in the 132-state pair graph is a shortest EOLine algorithm in HTM (every face turn,
including a half turn, costs one move).

`solveEoline({ cube, limits?, onProgress? })` performs a complete, deterministic **breadth-first
search** on that coordinate:

- Moves are tried in fixed order `R, R2, R', L, L2, L', U, U2, U', D, D2, D'` (`EOLINE_MOVE_ORDER`);
  each coordinate is visited once, so the first path found is optimal and tie-breaking is
  deterministic.
- **All 132 pair states are reachable** under `<R, L, U, D>`, so an EOLine algorithm exists for
  every EO-complete input. The tested diameter is **4 moves**, with distance distribution
  `0: 1, 1: 3, 2: 12, 3: 62, 4: 54`; the search therefore needs at most 132 states and 1,584
  transition checks, and the default budgets (`maxDepth: 30`, `maxExpandedNodes: 5_000_000`) always
  suffice. A tighter budget still fails explicitly with `DEPTH_LIMIT` or `NODE_LIMIT`.
- Before returning, the candidate moves are replayed on a clone of the actual input cube and
  checked for: only `R/L/U/D` symbols, all edges oriented, and DF/DB home. If any check fails, the
  solver returns `VERIFICATION_FAILED` and never a result.
- **Input validation order:** invalid limits → `INVALID_LIMITS`; illegal cubie state →
  `INVALID_STATE`; legal but not EO-complete → **`EO_NOT_SOLVED`** (a typed EOLine precondition
  failure listing the misoriented edges). These validation failures emit no events and return no
  algorithm/cube state.
- **Limits and events:** same contract as EO. `stage-started` with resolved limits, then zero or
  more `search-progress` snapshots at completed BFS layers, then exactly one `stage-completed` or
  `stage-failed`. An already-solved EOLine state returns immediately with an empty algorithm
  (still verified on the unchanged cube), `visitedStates: 1` and zero expansions. The synchronous
  API has no cancellation token yet, but progress events fire at every completed BFS layer (for
  depth-4 cases: after layers 1, 2 and 3, then `stage-completed`).
- **Other failure reasons:** `UNSOLVABLE` (defensive; unreachable because all 132 states are
  connected) and `VERIFICATION_FAILED` (defensive guard).
- Solved and pinned cases: solved cube → `[]`; `D` → `D'`; `D2` → `D2`; `D'` → `D`;
  `D R D'` → `D R' D'` (3 moves); `D L D' R` → `D L' D'`; after EO of `F` (`F`), EOLine is
  `U D' L2 D` (4 moves, 45 expanded nodes, 538 transition checks); after EO of `F B` (`F B`),
  EOLine is `U R2 L2 D`; after EO of `R U R' U' F2 L D R2 U' F` (`F`), EOLine is `R2 D'`.
  Seeded 20-move scramble 1 after EO (`U L F' U R2 B`) has EOLine `D' R D'`.

### ZZ F2L goal, restrictions and search

F2L accepts only a legal state that already has EO solved and EOLine solved:
`eo[i] === 0` for all twelve edges, `ep[5] === 5` (DF at DF), and
`ep[7] === 7` (DB at DB). With the verified Kociemba ordering, the four required
corner-edge pairs are:

| Slot | Corner position/piece | Edge position/piece |
| ---- | --------------------- | ------------------- |
| FR | DFR (corner index 4) | FR (edge index 8) |
| FL | DLF (corner index 5) | FL (edge index 9) |
| BL | DBL (corner index 6) | BL (edge index 10) |
| BR | DRB (corner index 7) | BR (edge index 11) |

The goal requires each named corner in its home position with orientation 0,
each named edge in its home position with orientation 0, and the DF/DB line
and EO constraints retained. The U layer is unrestricted. The block
construction also happens to solve DR and DL, but those edges are not required
by `isF2LSolved` or the independent test checker.

**Strict move set:** only `R R2 R' L L2 L' U U2 U'` (`F2L_MOVE_ORDER`). No D,
F, B, slice or rotation is allowed. Every power of R/L/U has zero edge
orientation delta in the engine move tables, so applying it to all-zero `eo`
keeps all twelve edges oriented. Their cubie move tables also leave edge
positions 5 and 7 fixed, so DF and DB are unchanged. Tests apply each of the
nine individual turns to an EO+EOLine state and independently check EO and
the line; the F2L result tests repeat both checks after every algorithm prefix.

`tests/solver/helpers.ts` supplies an independent facelet checker. It groups
stickers by 3D lattice position and identifies a target slot by the set of
face normals (e.g. D/F/R for DFR), then checks sticker colours against the
fixed centres on those faces. It never reads cubie permutation/orientation
arrays, `CORNER_FACELETS`, `EDGE_FACELETS` or move tables. The independent EO
checker is also applied to each prefix.

#### Exact pattern-coordinate block construction

A full joint coordinate for every piece is unnecessary, but a position-only
coordinate would be insufficient because it would lose corner twist. Each
block coordinate stores:

1. the positions of its two tracked corners and their two orientations modulo
   3; and
2. the positions of its three tracked edges.

Edge orientation is omitted from the coordinate because the validated input
has EO solved and every allowed move preserves it. Untracked pieces do not
affect transitions of tracked pieces, so this is an exact projection for the
goal “these two corners and three edges are home and correctly oriented.”
Distinct-position permutations are ranked exactly; every transition is
derived from the cubie move tables.

The first pattern tables use all nine R/L/U moves. The left block tracks
corners DLF/DBL and edges DL/FL/BL; the right tracks DFR/DRB and DR/FR/BR.
Each has `8×7×3²×10×9×8 = 362,880` coordinates. The second tables preserve
the first block: `<R,U>` for the right block after fixing the left, or `<L,U>`
for the left after fixing the right. Each has
`6×5×3²×7×6×5 = 56,700` coordinates. Lazy BFS construction from each block
goal visits every coordinate (verified by assertions); measured diameters are
13 moves for each full table and 14 for each two-generator table. The four
compact distance arrays together use about 0.8 MiB; queues are temporary
during initialization and are not retained.

From the input, F2L tries two orders: left block then right `<R,U>` block, and
right block then left `<L,U>` block. In each phase it repeatedly takes the
first fixed-order move that lowers the exact table distance by one. Each
phase is therefore shortest for its coordinate and preserving constraints;
all coordinates are reachable, so at least one complete order exists for
every legal EO+EOLine input when budgets allow. The shorter completed order is
returned (ties prefer left-first). This is **not a globally HTM-optimal F2L
algorithm**: it does not enumerate alternative shortest first-block paths or
interleave moves. It is a complete deterministic table-guided block solver,
not a case library or CFOP fallback.

Search stats charge input-dependent descents, not one-time table building:
`expandedNodes` counts block states whose outgoing moves are inspected,
`transitionChecks` counts those move checks, `visitedStates` counts the start
plus chosen descent states, and `maxDepthReached` is the deepest attempted
prefix (including a longer second order). The default stage limits are
`maxDepth: 30` and `maxExpandedNodes: 5_000_000`; the maximum possible sum of
the documented phase diameters is 27. Both limits are enforced without
exceeding the configured node budget. A limit that blocks both orders returns
`DEPTH_LIMIT` or `NODE_LIMIT`, never a candidate. F2L emits start, completed
phase progress and one completion/failure event. The synchronous solver API
has no cancellation token, so cancellation is not supported.

Before success, the algorithm is replayed on a clone and checked for strict
R/L/U symbols, EO, DF/DB and all four pairs. The stage result's `cubeAfter`
is the replayed state; tests independently replay the moves and compare the
complete cubie state. Failure reasons include `INVALID_STATE`,
`INVALID_LIMITS`, `EO_NOT_SOLVED`, `EOLINE_NOT_SOLVED`, `DEPTH_LIMIT`,
`NODE_LIMIT`, and defensive `UNSOLVABLE` / `VERIFICATION_FAILED`.

### LL goal, move set and complete two-phase search

The LL precondition is a physically legal cube after EO + EOLine + F2L: all 12
edges have EO zero, DF/DB pieces 5/7 are home, and DFR/FR, DLF/FL, DBL/BL and
DRB/BR pairs are solved. LL's goal is exact identity for all corner and edge
permutations and zero orientations (all 54 facelets match the solved faces).

The exact approved alphabet is `U U2 U' D D2 D' R R2 R' L L2 L' F2 B2`.
All move tables have zero EO delta; tests apply all 14 moves individually to
an F2L-complete state and independently check EO. No F/B quarter turn, slice,
or rotation is admitted. LL can temporarily disturb F2L, but the exact final
goal restores it.

**Phase 1** uses a complete coordinate consisting of the eight corner
orientations (seven independent trits; the eighth follows from twist-sum
legality) and the set of positions occupied by the four middle-slice edges
FR/FL/BL/BR. The coordinate has `3^7 × C(12,4) = 1,082,565` states. Its
transitions depend only on those fields. A lazy BFS from zero corner twist and
slice edges in positions 8–11 reaches all 1,082,565 coordinates, with diameter
10. The LL input already has that slice-edge set from F2L, and reversibility
therefore proves every valid input can reach this subgroup using the allowed
moves. Phase 1 stores parent/move links and returns the deterministic shortest
path under order `U,U2,U',D,D2,D',R,R2,R',L,L2,L',F2,B2`.

**Phase 2** starts with zero corner orientation, zero EO and the four slice
edges still in the slice. It searches the full corner and edge permutations
using the standard Kociemba subgroup generators `U/U2/U'`, `D/D2/D'`, `R2`,
`L2`, `F2`, `B2`. These generate the legal subgroup permutations with the
required corner/edge parity agreement. Phase-2 IDA* stores complete `cp` and
`ep` permutations; orientations stay zero under every phase-2 move. Two
exhaustively generated BFS PDBs give exact projected distances: 40,320 corner
permutations and 967,680 edge permutations (8! U/D edges × 4! slice edges).
Both tables validate full projected reachability. Their maximum is an
admissible lower bound for IDA*. Same-face consecutive moves are unnecessary
because the alphabet includes all powers; commuting opposite-face moves use a
canonical fixed order. Search is deterministic and complete within configured
depth/node limits. It is **not globally HTM-optimal**: phase 1 selects one
shortest coordinate path, and the max of separate phase-2 PDB distances is
admissible but not the exact joint distance. No OLL/PLL case list or CFOP
fallback is used.

Phase tables are lazy and cached; retained arrays use about 2 MiB, and
construction queues are temporary. Precomputation is not charged to the
per-call expanded-node budget. LL enforces total-stage `maxDepth` and
`maxExpandedNodes` (default 30 and 5,000,000); failures are explicit
`DEPTH_LIMIT`, `NODE_LIMIT`, or defensive `UNSOLVABLE`/`VERIFICATION_FAILED`.
The synchronous API supports progress snapshots but no cancellation token.
Before stage success, it replays the combined phases from the input, compares
that replay with the phase-separated result, checks allowed moves/EO/F2L/line,
and verifies exact solved cubies. Tests also compare final facelets using a
checker built from facelet geometry and colours, without cubie arrays.

### Complete orchestrator

`solveZZ({ cube, limits?, onProgress? })` runs EO → EOLine → F2L → LL. Each
failure returns its own stage/reason, the previously completed stage
algorithms, and the latest valid cube state. On four stage successes, it
re-binds all algorithms to contiguous boundaries, builds the full candidate,
and calls `verifySolution` against the original input. `ok: true` and the
branded `VerifiedSolution` are returned only after that full flattened replay
reaches the exact solved cubie state. A final verification failure is reported
as `ll/VERIFICATION_FAILED`; no success is fabricated.

The API remains pure TypeScript and worker-ready. The React UI now calls the
solver through a Web Worker (`src/solver/worker.ts`) via the `useSolverWorker`
hook (`src/hooks/useSolverWorker.ts`), enabling “Generate solutions” for legal
cubes with progress reporting, cancellation, and stale-request prevention.

## Milestone 3: multiple solutions, comparison & playback

Milestone 3 wires the solver into the React UI and adds multiple-solution
generation, comparison, interactive playback, and Web Worker integration.

### Multiple solution generation (`src/solver/multiple.ts`)

`generateMultipleSolutions(cube, options)` produces several genuinely distinct,
fully verified ZZ solutions by exploring deterministic variation in each stage:

- **EO**: different move orders produce different (equally optimal) BFS paths.
- **EOLine**: different move orders produce different (equally optimal) BFS paths.
- **F2L**: different block construction orders (left-first / right-first) produce different block paths.
- **LL**: deterministic for a given input, but the input differs when earlier
  stages vary, so LL results naturally differ too.

Every candidate is run through `solveZZ` (which includes `verifySolution`)
against the original cube, so only genuine, fully verified solutions are ever
returned. Solutions are deduplicated by their flattened move sequence. Results
are deterministic for identical inputs and settings. If fewer distinct solutions
than requested are found, `found` reports the actual count.

### Comparison and ranking

`compareSolutions(a, b)` compares two solutions on total HTM and per-stage
move counts (EO, EOLine, F2L, LL), plus stage boundary differences.

`rankSolutions(solutions)` ranks deterministically by:
1. Shortest total HTM
2. Shortest F2L
3. Shortest LL
4. Shortest EO
5. Shortest EOLine
6. Lexicographic move-sequence comparison (final tie-breaker)

The ranking is configurable via the `prioritize` option.

### Playback engine (`src/solver/playback.ts`)

`createPlayback(initialCube, solution, startMoveIndex?)` provides a
UI-independent playback engine:

- `next()` / `previous()` — step one move
- `jumpToMove(index)` — jump to any move index
- `jumpToStage(stageId)` — jump to the start of a named stage
- `reset()` — return to the initial state
- `selectSolution(solution)` — switch to a different solution
- `snapshot` — current move index, total moves, cube state, current stage,
  move within stage, start/end flags

Every playback state is reproducible from the original cube and the selected
solution’s flattened move list. The engine precomputes all prefix cube states
so jumps are O(1). It never mutates the original cube or shared constants.

### Web Worker (`src/solver/worker.ts`)

Long-running solution generation runs in a Web Worker. The main thread and
worker exchange structured-clone-safe messages only:

- `generate` — request ID, cube state, options
- `cancel` — request ID
- `progress` — generation progress events
- `result` — completed `MultipleSolutionsResult`
- `error` — error message

The `useSolverWorker` hook (`src/hooks/useSolverWorker.ts`) manages the worker
lifecycle, prevents stale results (a new request cancels in-flight ones),
handles cancellation, and falls back to synchronous main-thread execution when
Workers are unavailable.

### UI components (`src/components/Solver/`)

- `SolutionList` — list of solution cards, each showing solution number, total
  HTM, per-stage move counts, the algorithm, and a select button.
- `SolutionCard` — individual solution with select and copy actions.
- `SolutionComparison` — side-by-side stage move count comparison table.
- `SolutionPlayback` — playback controls (prev/next/play/pause/reset), move
  slider, speed selection, stage jump buttons, and the 3D cube viewer updated
  after every move.
- `MoveTimeline` — slider showing current move position.
- `StageSummary` — per-stage move count chips.

The “Generate solutions” button is enabled for legal cubes. During generation,
it shows a cancel button and progress events. After completion, solution cards
appear and one can be selected for playback.

### Tests

New test files:
- `tests/solver/multiple.test.ts` — multiple distinct solutions, verification,
  determinism, limits, ranking, comparison, formatting
- `tests/solver/playback.test.ts` — initialization, next/previous, jump,
  reset, stage boundaries, empty algorithms, invalid indices, snapshots
- `tests/solver/playback-timer.test.ts` — playback timer safety, step, jump,
  stage boundaries, empty algorithms, snapshot type safety
- `tests/hooks/useSolverWorker.test.ts` — worker cancellation, rapid requests,
  stale-result prevention, error handling, reset

### Known limitations

- The playback speed and auto-advance are simple timers, not frame-synced
  animations.
- The worker fallback runs on the main thread when Workers are unavailable,
  which can block the UI for large searches.
- Only one solution can be selected for playback at a time.
- No persistence of solutions across page reloads.

## EO Training Mode (Milestone 4)

### Overview

The EO Trainer (`src/components/EOTrainer/`) teaches and tests ZZ edge
orientation. It is accessed from the workspace navigation and uses the exact
same EO convention as the solver (`src/solver/eo.ts`):

- `cube.eo[i] === 0` means edge `i` is correctly oriented.
- `cube.eo[i] === 1` means edge `i` is flipped.
- EO is solved when all 12 `eo[i] === 0`.
- Edge-flip parity is always even (physically necessary).

### Training modes

**EO Recognition** — Generate a valid cube state and assess which edges are
oriented vs flipped. Submit your assessment and get detailed feedback showing
which edges were correctly or incorrectly identified, with the actual
orientation of each misidentified edge.

**EO Execution** — Generate a scramble with a non-zero EO state, then apply
face turns (U, R, F, D, L, B) to orient all edges. Move count is tracked and
EO completion is detected automatically. Slices and rotations are not needed
for EO.

**Practice** — Generate repeatable random EO cases with controllable difficulty
(easy / medium / hard / random) and practise recognition or execution.

### Case generation (`src/solver/eo-training.ts`)

Training cases are constructed by applying real face-turn moves to a solved
cube, so every generated case is a physically valid cube state. The `eo` array
is genuinely computed by the engine — never faked or hand-edited.

- Generated cases obey all physical cube constraints, including even
  edge-flip parity.
- Seeded generation is deterministic for reproducible practice.
- Difficulty levels control the approximate number of flipped edges:
  - Easy: 2–4 flipped edges
  - Medium: 6–8 flipped edges
  - Hard: 10+ flipped edges
  - Random: any non-trivial case
- EO-solved cases can be generated for demonstration.

### UI components (`src/components/EOTrainer/`)

- `EOTrainer` — main container with mode selection, case generation, and
  mode routing.
- `EORecognition` — recognition mode with edge assessment grid and feedback.
- `EOExecution` — execution mode with move input, move history, and completion
  detection.
- `EOTrainer.css` — styles consistent with the existing application.

### Session statistics

In-memory session statistics track:
- Cases attempted (total and per mode)
- Recognition accuracy (perfect assessments / total)
- Recognition edge correctness (correct vs incorrect identifications)
- Execution success rate and move counts
- Best (fewest) moves for solved execution cases

Statistics are held in memory only and are reset when the page reloads. They
are clearly labelled as session statistics — no persistence is implemented.

### Tests

New test files:
- `tests/solver/eo-training.test.ts` — case generation, assessment, execution,
  statistics, determinism, parity
- `tests/components/EOTrainer.test.tsx` — UI rendering, mode switching, case
  generation, recognition feedback, execution move application

## 3D preview

`src/components/CubeViewer/CubeViewer3D.tsx` builds 26 cubie meshes using Three.js
`RoundedBoxGeometry`; each cubie uses six `MeshStandardMaterial` slots in the BoxGeometry face
order `+x, -x, +y, -y, +z, -z`. The sticker colour for each outer slot is looked up with
`faceletIndexAt` from the **same** geometry table used by the engine, so the 3D preview cannot
drift from the 2D net. Colour changes update the material colours in place without rebuilding the
scene. A failed renderer construction sets the fallback message instead of crashing.

The viewer is code-split (`React.lazy`) so Three.js (~497 kB minified) loads in a separate chunk;
the initial app bundle is about 257 kB minified (81 kB gzip). Fonts are self-hosted via Fontsource
(Inter, Space Grotesk, JetBrains Mono).

## Project structure

```text
index.html                      Vite entry
public/favicon.svg              App mark
src/
  main.tsx                      React entry + font/CSS imports
  App.tsx / App.css             Shell: sidebar, header, workspace cards, responsive layout
  cube/                         PURE engine (no React/DOM; worker-safe)
    types.ts                    Face, cubie, move, validation types
    constants.ts                Facelet/cubie tables, colour mapping
    geometry.ts                 Facelet geometry, rotations, geometry-derived move builder
    cubie.ts                    Solved/clone/equals, toFacelets, compose, invert, parity, sums
    moves.ts                    Face tables, slice/rotation bases, powers, apply, invert
    notation.ts                 NotationError, parse/format/invert/simplify, axis groups
    facelets.ts                 Solved/clone/fromString/toString/count/equality helpers
    scramble.ts                 Random scramble generator + applyScrambleToFacelets
    validation.ts               validateFacelets, checkCubieLegality
    index.ts                    Public entry point
  solver/                       PURE ZZ solver module (no React/DOM; worker-ready)
    types.ts                    Stage/solution/verified types, limits, stats, events, results
    limits.ts                   Default budgets, zero stats, limit validation/merging
    stages.ts                   Stage order/metadata, move sets, typed solver contracts
    solution.ts                 Stage algorithm + solution assembly/validation
    verify.ts                   verifySolution: structure check + full replay, VerifiedSolution
    eo.ts                       ZZ EO convention, EO move order, optimal BFS solveEo
    eoline.ts                   EOLine goal/coordinate helpers, move order, optimal BFS solveEoline
    eo-training.ts              EO training: case generation, assessment, execution, stats
    ll.ts                       ZZ LL two-phase subgroup search and verified solveLl
    multiple.ts                 Multiple solution generation, comparison, ranking
    playback.ts                 UI-independent move playback engine
    solve.ts                    Full EO → EOLine → F2L → LL pipeline orchestrator
    worker.ts                   Web Worker for off-main-thread solution generation
    index.ts                    Public entry point
  components/
    CubeEditor/                 Palette, toolbar, paste panel, scramble strip, six-face net
    CubeViewer/                 Three.js 3D preview + WebGL fallback
    EOTrainer/                  EOTrainer, EORecognition, EOExecution, EOTrainer.css
    Solver/                     SolutionList, SolutionCard, SolutionComparison,
                                SolutionPlayback, MoveTimeline, StageSummary
    ui/Icon.tsx                 Inline icons + brand mark
  hooks/
    useCubeInput.ts             Editor state, paint/reset/scramble/paste, live validation
    useCopyToClipboard.ts       Clipboard feedback state
    useEoTrainer.ts             React hook for EO Trainer state and interactions
    useSolverWorker.ts          React hook for Web Worker solver communication
  ui/colorScheme.ts             Palette metadata and net order
  utils/
    random.ts                   Seeded PRNG (mulberry32)
    clipboard.ts                Clipboard API with legacy fallback
  styles/global.css             Design tokens, reset, shared card/button styles
tests/
  setup.ts                      jest-dom matchers + Testing Library cleanup
  cube/helpers.ts               Independent 3D facelet oracle used by the tests
  cube/*.test.ts                Engine tests (moves, slices, notation, facelets, validation,
                                geometry, scramble)
  solver/helpers.ts             Independent facelet-colour ZZ EO, EOLine and F2L checkers (no cubie arrays/move tables)
  solver/eo.test.ts             EO convention, M-slice relation, EO search, limits, events
  solver/eoline.test.ts         EOLine goal, coordinate, search, restrictions, limits, events
  solver/f2l.test.ts            F2L goal, exact block tables, strict moves, invariants, limits, events
  solver/ll.test.ts             LL coordinates/PDBs, move preservation, complete pipelines, limits
  solver/solution.test.ts       Stage metadata, solution assembly/validation, verifySolution
  solver/solve.test.ts          solveZZ orchestration, EO/EOLine/F2L failure propagation, honest LL stop
  solver/multiple.test.ts       Multiple distinct solution generation and ranking
  solver/playback.test.ts       Playback engine: step, jump, reset, stage boundaries
  solver/eo-training.test.ts    EO training: case generation, assessment, execution, stats
  solver/playback-timer.test.ts Playback engine: timer safety, step, jump, stage boundaries
  hooks/useSolverWorker.test.ts Solver worker: cancellation, rapid requests, errors, reset
  components/*.test.tsx         App integration tests + CubeViewer fallback tests
  components/EOTrainer.test.tsx EO Trainer UI: rendering, mode switching, feedback
  hooks/useCubeInput.test.ts    Editor state hook tests
  utils/random.test.ts          Seeded PRNG tests
vite.config.ts                  React plugin, jsdom test env, chunk limit note
tsconfig.json                   Strict TypeScript for src, tests and vite config
```

## Testing

```bash
npm run typecheck
npm test
```

Current result: **23 test files, 305 tests passed**, plus a clean strict type-check and production
build.

What is covered:

- **Independent oracle** (`tests/cube/helpers.ts`): rotates facelet position/normal vectors with
  elementary rotation matrices and reads stickers back off the integer lattice. It never calls the
  engine's move tables or composition functions.
- **Moves**: all 18 face turns and all 12 symbols × 3 amounts match the oracle cubie-for-cubie;
  moves on random known scrambles are validated through the oracle; explicit hand-checked facelet
  outcomes for `U`, `R`, `F`; the sexy move's exact corner/edge permutations; inverses, doubles,
  `X⁴ = identity`, `(R U)` order 105, `(R U R' U')` order 6, T-perm order 2 and exact swap pattern;
  composition laws, two-sided inversion, immutability.
- **Slices and rotations**: manual expectations for `M`, `M2`, `M'`, `E`, `E2`, `E'`, `S`, `S2`,
  `S'`; corners untouched; order 4; H-perm; relations `x = R L' M'`, `y = U E' D'`, `z = F S B'`
  and solved forms `M = L' x' R`, `E = D' y' U`, `S = F' z B`; commutation on an axis; fixed-centre
  legality for odd/even slice and rotation parity.
- **Notation**: lossless formatting/parsing of every symbol/amount, separators, Unicode primes,
  wide-move and malformed-token errors, inversion from arbitrary states, simplification
  equivalence/idempotence/no-growth over 300 randomised trials, axis grouping.
- **Facelets and geometry**: solved layout, hand-derived state after `U`, `cube → facelets → cube`
  round-trips over random scrambles, every corner/edge facelet triple sharing one lattice position
  with perpendicular normals, 54 unique sticker keys, geometry-derived tables matching the engine
  tables.
- **Validation**: all seven checks passing for solved/random/known scrambles; colour-count failure
  with facelet-level details; centre mismatch skipping piece checks; structural errors; single
  twist at all 8 positions × 2 directions; single flip at all 12 positions; legal two-corner twist
  and two-edge flip; lone corner/edge swap parity failure; one-corner-plus-one-edge and two-swap
  legal cases; duplicate/missing corners and edges; impossible corner/edge colour triples; message
  quality; `checkCubieLegality`.
- **Scrambles**: deterministic seeded generation and pinned snapshot, length/shape invariants over
  40 seeds × 5 lengths (200 scrambles), invalid lengths, boundary RNG values, 25 generated
  scrambles applying to legal non-solved cubes, empty scramble, inverse cancellation, sexy-move
  order.
- **Solver — EO convention and checkers** (`tests/solver/eo.test.ts`, `tests/solver/helpers.ts`):
  the independent facelet-colour checker agrees with `cube.eo` on 26 hand-picked sequences
  (including slices and rotations) and 30 seeded legal scrambles; solved cube; `U/D/R/L` preserve
  EO; `F/F'/B/B'` flip exactly their four edges (facelet names and edge bitmasks pinned) while
  `F2/B2` preserve EO; 10 random `R/L/U/D` sequences keep EO; M-slice test pins `M/M'` flipping
  UF, UB, DF, DB and `M2/E2/S2` preserving EO, plus `E`/`S` quarter-turn flip sets.
- **Solver — EO search** (`tests/solver/eo.test.ts`): 18-move deterministic face-only order;
  solved cube returns empty algorithm with exact stats and events; known cases `F`, `B`, `F B`,
  `F' B'`, `F F`; pinned reference result for seeded scramble 1; 30 seeded 20-move legal scrambles
  solved, replayed exactly, checked by both EO checkers and the independent checker, verified that
  the inverse restores the input, deterministic across calls, and EO preserved under 20 random
  `R/L/U/D` moves after each solve; deterministic monotonic progress events; partial-limit
  merging; invalid limits rejected with `INVALID_LIMITS` and no events; illegal states (odd flip
  sum, swapped-corner parity, lone `M`/`M'`) rejected with `INVALID_STATE`; `DEPTH_LIMIT` at
  budget depth and success at exact depth; `NODE_LIMIT` at budget and success at exact node
  count; legal slice-containing scrambles solved with face turns only; and an exhaustive sweep of
  **all 2048 reachable EO states** confirming every one is solved within the default limits,
  replayed exactly, independently checked, with diameter 7.
- **Solver — EOLine** (`tests/solver/eoline.test.ts`, independent checker in
  `tests/solver/helpers.ts`): goal definition (`DF_EDGE_INDEX = 5`, `DB_EDGE_INDEX = 7`,
  `EOLINE_GOAL_COORDINATE = 67`, `132` pair states); independent geometric facelet checker for DF
  (`0,-1,1` → `F8`, `D2`) and DB (`0,-1,-1` → `D8`, `B8`) tested on solved, `D`, `D2`, R/L/U-only
  states, a manually flipped legal cube, 28 varied legal sequences and 40 seeded states, always
  agreeing with the engine; solved-cube and R/L/U-scrambled EOLine-complete inputs return empty
  algorithms without disturbing other pieces; simple cases `D`/`D2`/`D'`/`R L U D` with pinned
  stats; coordinated cases (`D R D'`, `D R D' L`, `D L D' R`, `D' R' D2 R`, `R' D2 R`, `L' D L`)
  with pinned outputs and deterministic reruns; EO of `F`, `F B` and a mixed scramble with pinned
  EOLine solutions, stats and event streams; **all 132 legal pair coordinates** built as legal
  cubes, each solved and independently verified with the exact distance histogram `0:1, 1:3,
  2:12, 3:62, 4:54` and diameter 4; 30 seeded 20-move legal scrambles run through EO → EOLine with
  per-move EO preservation (engine and independent checker), exact replay, composition across the
  EO/EOLine boundary, inverse restoration and determinism; strict `R/L/U/D` symbol checks on every
  emitted move (explicitly excluding `F`, `B`, `F2`, `B2`, slices and rotations); invalid limits,
  illegal states (including single quarter slices/rotations) and legal non-EO states (`F`, `B`,
  `F'`, `M U M'`, seeded scrambles) rejected with typed failures and no events; `DEPTH_LIMIT` at
  depth budgets 0–3 and success at exactly 4 for EO(`F`); `NODE_LIMIT` at budgets 1 and 44 and
  success at exactly 45 expansions; deterministic monotonic progress events and a clean
  `stage-started`/`stage-completed` pair for solved and one-move cases.
- **Solver — architecture, verification and orchestration** (`tests/solver/solution.test.ts`,
  `tests/solver/solve.test.ts`): stage metadata (all four stages implemented; F2L limited to `R L U`, EOLine to `R L U D`, and LL to its 14
  approved EO-preserving turns); cumulative boundaries; defensive copies;
  `validateSolution` / `buildSolution` accepting valid solutions and rejecting every malformed
  shape (bad metric, non-array stages/moves, unknown or misordered/duplicate stage ids,
  non-integer or non-contiguous boundaries, wrong `endIndex`/length, flattened mismatch, invalid
  move symbol/amount); `verifySolution` accepting complete scramble-inverse solutions (including
  seeded random scrambles split at several cumulative offsets), rejecting wrong algorithms with
  `NOT_SOLVED` and the post-application state, rejecting an EO-only algorithm for an
  oriented-but-unsolved cube, rejecting malformed solutions with `INVALID_SOLUTION`, and rejecting
  illegal cubes with `INVALID_CUBE`; `solveZZ` runs all four stages, verifies the complete candidate from the original cube, succeeds on
  solved and deterministic seeded scrambles, preserves cumulative boundaries, emits stage progress,
  propagates stage failures with prior state preserved, and never returns success without the branded
  full-solution verifier.
- **UI** (Testing Library + jsdom): six faces × 9 stickers, fixed centres, paint + live count /
  preview / validation updates, painting back to legal, reset, random scramble legality and
  strip, hand-edit marker, paste normalisation/errors/Escape/Cancel, slice parity flagged as
  invalid, clipboard copy feedback, disabled solver and placeholder nav items (via
  `tests/components/App.test.tsx`), real hook state tests, and the real `CubeViewer3D` fallback
  when WebGL is unavailable. Because jsdom has no WebGL, the 3D viewer is stubbed in App tests;
  the live WebGL render was additionally checked in headless Brave at desktop (1440 px) and mobile
  (390 px) widths.

## Deployment

ZZ Studio is a static, browser-only application with no backend. The production build is a
standard Vite output that can be served from any static host:

```bash
npm run build      # type-checks, then builds into dist/
npm run preview    # serves dist/ locally at http://localhost:4173
```

The `dist/` directory contains only static HTML, CSS, JS, and font assets. It can be deployed to
GitHub Pages, Netlify, Vercel, Cloudflare Pages, or any static file host. No environment variables,
build-time configuration, or server-side rendering is required.

If deploying to a subpath (e.g. GitHub Pages at `https://user.github.io/repo/`), add a `base`
option to `vite.config.ts`:

```js
export default defineConfig({
  base: '/repo/',
  ...
});
```

## Known limitations (Milestone 4)

- **Solutions are not globally HTM-optimal.** EO and EOLine are individually optimal; F2L is a
  two-order block construction (not globally optimal); LL uses one phase-1 path plus bounded IDA*
  with admissible PDB heuristics. Multiple solutions explore different stage paths but none is
  claimed to be globally optimal.
- **Playback speed** uses simple timers, not frame-synced animations.
- **Worker fallback** runs on the main thread when Web Workers are unavailable, which can block
  the UI for large searches.
- **Only one solution** can be selected for playback at a time.
- **EO Training difficulty** is based on the number of flipped edges, not a proven measure of
  human solving difficulty.
- **EO Training statistics** are session-only (in-memory) and are reset on page reload. No
  persistence is implemented.
- **No persistence** of solutions or training progress across page reloads.
- **Scramble Generator and Settings** are still disabled “Soon” navigation items, not pages.
- **Slice/rotation parity caveat**: pasted sequences with odd slice/rotation quarter-turn parity
  are applied exactly and then rejected by validation because they are not fixed-centre reachable
  states. The EO solver rejects such states with `INVALID_STATE`.
- **Random scrambles** are random-move 20-move scrambles, not WCA-style random-state scrambles;
  there is no scramble length control or history yet.
- **Fixed colour scheme and fixed layout only.** No custom colours, no cube sizes other than 3×3,
  no wide moves, no slice-move input buttons on the editor (paste only).
- **3D preview is a visual mirror**, not a second editor: stickers are painted on the 2D net, the
  camera can orbit (pan and zoom are disabled), and there is no cube-turn animation.
- **No persistence**: reloading the page resets the cube to solved. No saved sessions or share links.
- English-only UI; light theme is not provided (the dark theme is the design).

## Milestone 2 plan and progress

The milestone wires in the actual ZZ solver while keeping Milestone 1's guarantees:

1. **Search engine** in `src/solver/` (UI-independent, runnable inside a Web Worker):
   - Phase A — **done**: edge orientation (`EO`) search from the validated cubie state, optimal
     and deterministic, with verification before returning.
   - Phase B — **done**: `EOLine` search (DF and DB line edges solved using only `R L U D`, EO
     preserved) from the EO result, optimal over the 132-state DF/DB pair coordinate, verified
     before returning and checked by an independent geometric facelet checker in tests.
   - Phase C — **remaining**: block-building `F2L` for the four slots (preferring ZZ-friendly free
     pairs/blocks) using only `R L U D`.
   - Phase D — **remaining**: last-layer solver for corner/edge orientation and permutation (e.g.
     OCLL/PLL or a general two-look search), also using only `R L U D`.
   - **Architecture — done**: stage representation with cumulative boundaries, solution assembly,
     legal-state and limit validation, typed failure reasons, search stats, progress events, and
     a full four-stage solver pipeline that verifies the complete candidate before success.
2. **Independent verification — done for all stages so far**: every complete candidate is replayed
   on the *original* cubie cube and accepted only if it reaches the exact solved state; `solveZZ`
   will return `ok: true` only once all four stages exist and the assembled solution passes
   `verifySolution`. EO results are additionally checked by an independent facelet-colour EO
   checker, and EOLine results by the independent geometric facelet EOLine checker, in tests.
3. **Multiple solutions and comparison — done**: `src/solver/multiple.ts` generates several
   genuinely distinct verified solutions; `compareSolutions` and `rankSolutions` compare and rank
   them; `SolutionList`, `SolutionCard`, `SolutionComparison` UI components display them.
4. **Worker integration and progress UI — done**: `src/solver/worker.ts` runs generation off the
   main thread; `useSolverWorker` manages cancellation, progress, and stale-request prevention;
   “Generate solutions” is live for legal cubes.
5. **Tests and docs — done**: new test files for multiple solutions (12 tests) and playback
   (21 tests); README updated with Milestone 3 documentation. Later milestones cover the EO
   Trainer, Scramble Generator, Settings/persistence and final polish as specified.
