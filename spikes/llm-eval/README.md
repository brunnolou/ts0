# LLM first-try validity

This spike measures how often a model writes valid ts0 guest source for
malleable data reports, interactive controls, logic rules, and targeted edits.
It runs the built core and React packages with Node 24 and adds no dependencies.
The fixtures use synthetic data.

## Verify offline

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm build
node spikes/llm-eval/verify.mjs
```

The verifier runs 14 reference solutions across multiple inputs, including
empty data, sort ties, threshold boundaries, and a sequence of state updates.
It also checks 19 intentionally invalid solutions against the real diagnostic
code, message, and source position when present. The edit tasks use
`view.sourceOf` to choose a line, compare the rest of the source, then exercise
`jsxElements` and the corresponding prop or child edit against the accepted edit. The verifier also
checks diagnostic repair and scorecard accounting with mocked responses from
all three providers.

## Run Luna & Codex (default, using `OPENAI_API_KEY`)

By default, `run.mjs` runs both **Luna** (`gpt-6-luna`, low reasoning) and
**Codex** (`gpt-6.2-sol`, high reasoning) through the
[OpenAI Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)
using `OPENAI_API_KEY` (read from the environment, `--env-file`, or
`examples/story/.env.local`):

```sh
# Run both Luna and Codex back-to-back and write comparison.md
OPENAI_API_KEY=sk-... node spikes/llm-eval/run.mjs \
  --preset luna-and-codex --with-reference --max-repairs 1

# Run only Luna or only Codex (override model IDs if desired)
OPENAI_API_KEY=sk-... node spikes/llm-eval/run.mjs --preset luna
OPENAI_API_KEY=sk-... node spikes/llm-eval/run.mjs --preset codex --codex-model gpt-6.2-astra
```

Other providers (`anthropic`, `gemini`) remain supported via `--provider` and
`--model`:

```sh
# ANTHROPIC_API_KEY
node spikes/llm-eval/run.mjs --provider anthropic --model "$ANTHROPIC_MODEL" \
  --with-reference --max-repairs 1 --out /tmp/ts0-anthropic-reference

# GEMINI_API_KEY
node spikes/llm-eval/run.mjs --provider gemini --model "$GEMINI_MODEL" \
  --with-reference --max-repairs 1 --out /tmp/ts0-gemini-reference
```

Run the same model with `--no-reference` and a separate output directory to
measure the effect of including [the guest reference](../../docs/guest-reference.md).
Use `--max-repairs 0` for one model response per task. The default includes the
reference and allows one repair after an engine diagnostic, for up to 28 API
requests per run. Each task starts with a fresh conversation. The repair turn
contains the prior reply and the engine's exact message and position, when
available. Tests, additional inputs, and reference solutions stay local. An
HTTP or transport failure aborts the run.

## Read the results

The runner writes `results.json` and `scorecard.md` to `--out`, or to the
ignored `results/` directory beside the scripts. Use a separate directory for
each run to preserve prior results.

- **First-try compile rate** counts successful compilation and required export
  checks. Catalog admission and runtime restrictions can still fail when the
  compiled guest runs.
- **Pass@0-repair** counts first responses that pass all behavioral checks.
  **Pass@1-repair** also counts successful repairs. Both use the full corpus as
  the denominator. A functional mismatch or an empty response receives no
  repair. Pass@1-repair is disabled when repairs are disabled.
- **Paper cuts** group first-try engine failures by the rejected method,
  builtin, or syntax when identifiable, with the diagnostic code as a fallback.
  Each task contributes at most one first-try failure.
- **Timing and resources** report the duration of the attempted compilation,
  total fuel for completed logic calls or view renders, and peak guest memory
  across those calls. Stateful initialization, reducer calls, host validation
  and literal-edit probes fall outside the fuel and memory totals. Guest memory
  is in engine units.

JSON retains the exact submitted prompts, model replies, extracted source,
reported model version where available, and per-attempt diagnostics and
metrics. Keep the same repository checkout, Node version, and model ID for
comparisons. Provider generation can vary between runs. The 14 tasks describe
this corpus and are too few to estimate general model reliability.
