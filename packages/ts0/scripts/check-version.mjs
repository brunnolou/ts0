import { equal } from "node:assert/strict"
import core from "../../core/package.json" with { type: "json" }
import runtime from "../package.json" with { type: "json" }

equal(runtime.version, core.version, "ts0 and @ts0/core versions must match")
