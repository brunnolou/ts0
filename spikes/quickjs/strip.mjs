import { transform } from "sucrase"

function stripTypes(source) {
  return transform(source, {
    transforms: ["typescript"],
    disableESTransforms: true,
  }).code
}

export { stripTypes }
