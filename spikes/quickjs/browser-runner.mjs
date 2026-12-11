import { firstResult } from "./cold.mjs"
import jsSource from "./pricing-source.mjs"

const query = new URLSearchParams(location.search)
const load = (name) => import(`./${name}.mjs`)

try {
  if (query.has("warm")) {
    const [{ measureWarm }, { compile }, { loadQuickJS }, { stripTypes }] =
      await Promise.all(["warm", "ts0", "minimal", "strip"].map(load))
    globalThis.spikeResult = {
      warm: await measureWarm(compile, loadQuickJS, stripTypes),
    }
  } else {
    globalThis.spikeResult = {
      elapsed: await firstResult(query.get("engine"), load, jsSource),
    }
  }
} catch (error) {
  globalThis.spikeResult = { error: String(error) }
}
