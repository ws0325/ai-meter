// Select the usage fields in the file picker itself, before sending anything to localhost.
export async function claudeMetadata(file: Blob) {
  const reader = file.stream().getReader(),
    decoder = new TextDecoder()
  const rows: string[] = []
  let tail = '',
    invalid = 0,
    bytes = 0
  function line(value: string) {
    if (!value.includes('"usage"')) return
    let d
    try {
      d = JSON.parse(value)
    } catch {
      invalid++
      return
    }
    const m = d?.message,
      u = m?.usage
    if (d?.type !== 'assistant' || !u || m.model === '<synthetic>') return
    const str = (x: unknown) => (typeof x === 'string' ? x.slice(0, 180) : undefined)
    const n = (x: unknown) => (typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 ? x : undefined)
    const record = JSON.stringify({
      type: 'assistant',
      timestamp: str(d.timestamp) ?? n(d.timestamp),
      sessionId: str(d.sessionId),
      requestId: str(d.requestId),
      uuid: str(d.uuid),
      message: {
        id: str(m.id),
        model: str(m.model),
        usage: {
          input_tokens: n(u.input_tokens),
          output_tokens: n(u.output_tokens),
          cache_read_input_tokens: n(u.cache_read_input_tokens),
          cache_creation_input_tokens: n(u.cache_creation_input_tokens),
          cache_creation: { ephemeral_1h_input_tokens: n(u.cache_creation?.ephemeral_1h_input_tokens) },
          output_tokens_details: { thinking_tokens: n(u.output_tokens_details?.thinking_tokens) },
        },
      },
    })
    bytes += record.length
    if (bytes > 24 * 1024 * 1024 || rows.length >= 100000) throw Error('用量条目过多，请按会话拆分后再导入')
    rows.push(record)
  }
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const chunk = decoder.decode(value, { stream: true })
      if (!chunk.includes('\n')) tail += chunk
      else {
        const lines = (tail + chunk).split('\n')
        tail = lines.pop()!
        for (const l of lines) line(l)
      }
      if (tail.length > 64 * 1024 * 1024) throw Error('单行过长，请使用本地日志目录扫描')
    }
    line(tail + decoder.decode())
  } finally {
    await reader.cancel()
  }
  if (!rows.length)
    throw Error('没有找到 Claude Code 的 assistant.usage 记录。纯文本或额度百分比无法换算为 Token。')
  return { content: rows.join('\n'), invalid }
}
