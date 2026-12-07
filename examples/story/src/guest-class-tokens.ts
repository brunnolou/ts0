function classTokens(className: string) {
  return className.split(/[ \t\r\n\f]+/).filter(Boolean)
}

function splitToken(token: string) {
  const bracket = token.indexOf("[")
  const separator = token.lastIndexOf(":", bracket < 0 ? token.length : bracket)
  const start = separator + 1
  const negative = token[start] === "-"
  return {
    start,
    signEnd: start + Number(negative),
    utility: token.slice(start),
  }
}

export { classTokens, splitToken }
