const maxOutputTokens = 8192

const providers = {
  anthropic: {
    key: "ANTHROPIC_API_KEY",
    url: () => "https://api.anthropic.com/v1/messages",
    headers: (key) => ({ "x-api-key": key, "anthropic-version": "2023-06-01" }),
    body: (model, system, messages) => ({
      model,
      system,
      messages,
      max_tokens: maxOutputTokens,
    }),
    response: (data) => ({
      text: data.content
        .filter(({ type }) => type === "text")
        .map(({ text }) => text)
        .join("\n"),
      model: data.model,
      finishReason: data.stop_reason,
    }),
  },
  openai: {
    key: "OPENAI_API_KEY",
    url: () => "https://api.openai.com/v1/responses",
    headers: (key) => ({ Authorization: `Bearer ${key}` }),
    body: (model, system, messages, options) => ({
      model,
      instructions: system,
      input: messages,
      max_output_tokens: maxOutputTokens,
      store: false,
      ...(options?.reasoningEffort
        ? { reasoning: { effort: options.reasoningEffort } }
        : {}),
    }),
    response: (data) => ({
      text: data.output
        .filter(({ type }) => type === "message")
        .flatMap(({ content }) => content)
        .filter(({ type }) => type === "output_text")
        .map(({ text }) => text)
        .join("\n"),
      model: data.model,
      finishReason: data.incomplete_details?.reason ?? data.status,
    }),
  },
  gemini: {
    key: "GEMINI_API_KEY",
    url: (model) =>
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    headers: (key) => ({ "x-goog-api-key": key }),
    body: (_model, system, messages) => ({
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map(({ role, content }) => ({
        role: role === "assistant" ? "model" : "user",
        parts: [{ text: content }],
      })),
      generationConfig: { maxOutputTokens },
    }),
    response: (data) => ({
      text: (data.candidates?.[0]?.content?.parts ?? [])
        .filter(({ thought, text }) => !thought && typeof text === "string")
        .map(({ text }) => text)
        .join("\n"),
      model: data.modelVersion,
      finishReason:
        data.candidates?.[0]?.finishReason ?? data.promptFeedback?.blockReason,
    }),
  },
}

function connect(provider, model, key, fetchImpl = fetch, options = {}) {
  const api = providers[provider]
  return async (system, messages) => {
    const response = await fetchImpl(api.url(model), {
      method: "POST",
      headers: { "content-type": "application/json", ...api.headers(key) },
      body: JSON.stringify(api.body(model, system, messages, options)),
      signal: AbortSignal.timeout(180_000),
    })
    if (!response.ok) {
      throw new Error(`${provider} returned HTTP ${response.status}.`)
    }
    const result = api.response(await response.json())
    return {
      text: result.text,
      model: result.model ?? null,
      finishReason: result.finishReason ?? null,
    }
  }
}

export { connect, maxOutputTokens, providers }
