// A stand-in for the model, for the package test (scripts/test-package.sh): an OpenAI-compatible
// chat API on 127.0.0.1 that answers without any model, so the test needs no GPU, key or network.
//
//   bun e2e/mock-model.ts <port file>     listens on a free port and writes the port to the file
//
// It answers like a model that uses tools: when the agent (a request that offers the bash tool)
// is asked something containing RUN-PYTHON, it first calls bash with the command given after
// RUN-PYTHON (up to the end of the line), then shows the files that command wrote to outputs/
// (present_files); once that is done it answers with what the command printed.
// Everything else (titles, memory, suggestions, plain chat) gets a short fixed answer.
// Streaming (stream: true) and plain answers are both supported, as LangChain uses either.

type Message = { role: string; content?: unknown; tool_calls?: unknown[] }

const text = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part) => (typeof part === 'string' ? part : (part?.text ?? ''))).join('')
      : ''

function reply(body: { messages?: Message[]; tools?: { function?: { name?: string } }[] }) {
  const messages = body.messages ?? []
  const offersBash = (body.tools ?? []).some((tool) => tool.function?.name === 'bash')
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')
  const ask = text(lastUser?.content)
  const afterUser = messages.slice(messages.lastIndexOf(lastUser as Message) + 1)
  const called = afterUser.flatMap((m) => (m.tool_calls ?? []) as { function?: { name?: string } }[]).map((c) => c.function?.name)
  // The bash tool's answer (the first tool message: bash is called first).
  const toolResult = text(afterUser.find((m) => m.role === 'tool')?.content)
  const command = /RUN-PYTHON (.*)/.exec(ask)?.[1]
  const call = (name: string, args: object) => ({ toolCall: { id: `call_${Date.now()}`, name, arguments: JSON.stringify(args) } })
  if (offersBash && command && !called.includes('bash')) return call('bash', { description: 'run it', command })
  // As DeerFlow asks of its model: files written to outputs/ are then shown to the person (a run
  // that leaves one unshown ends as "Artifact delivery incomplete").
  const written = [...new Set(command?.match(/\/mnt\/user-data\/outputs\/[\w.-]+/g) ?? [])]
  if (offersBash && command && /open\([^)]*,\s*'w'/.test(command) && written.length && !called.includes('present_files')) {
    return call('present_files', { filepaths: written })
  }
  if (offersBash && toolResult) return { content: `MOCK-RESULT: ${toolResult.trim().slice(0, 400)}` }
  if (offersBash) return { content: 'MOCK-ANSWER: hello from the stand-in model' }
  return { content: 'Mock title' }
}

const model = 'mock-model'
const port = Number(process.argv[3] ?? 0)

const server = Bun.serve({
  hostname: '127.0.0.1',
  port,
  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname.endsWith('/models')) return Response.json({ object: 'list', data: [{ id: model, object: 'model' }] })
    if (!url.pathname.endsWith('/chat/completions')) return new Response('not found', { status: 404 })
    const body = await request.json()
    const answer = reply(body)
    const id = `chatcmpl-${Date.now()}`
    const created = Math.floor(Date.now() / 1000)
    const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
    const toolCalls = answer.toolCall && [
      { index: 0, id: answer.toolCall.id, type: 'function', function: { name: answer.toolCall.name, arguments: answer.toolCall.arguments } },
    ]
    const finish = toolCalls ? 'tool_calls' : 'stop'
    if (!body.stream) {
      return Response.json({
        id, object: 'chat.completion', created, model,
        choices: [{ index: 0, finish_reason: finish, message: { role: 'assistant', content: answer.content ?? null, ...(toolCalls && { tool_calls: toolCalls }) } }],
        usage,
      })
    }
    const chunk = (delta: object, finish_reason: string | null, extra = {}) =>
      `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta, finish_reason }], ...extra })}\n\n`
    const events = [
      chunk({ role: 'assistant', content: toolCalls ? null : '' }, null),
      toolCalls ? chunk({ tool_calls: toolCalls }, null) : chunk({ content: answer.content }, null),
      chunk({}, finish),
      ...(body.stream_options?.include_usage ? [`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [], usage })}\n\n`] : []),
      'data: [DONE]\n\n',
    ]
    return new Response(events.join(''), { headers: { 'content-type': 'text/event-stream' } })
  },
})

await Bun.write(process.argv[2], String(server.port))
console.log(`mock model on 127.0.0.1:${server.port}`)
