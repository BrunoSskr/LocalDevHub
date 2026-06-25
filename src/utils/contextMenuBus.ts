type ActionPayload = { action: string; id: string; extra?: Record<string, string> }
type Handler = (data: ActionPayload) => void

const handlers = new Set<Handler>()

export function dispatchAction(action: string, id: string, extra?: Record<string, string>): void {
  handlers.forEach((fn) => fn({ action, id, extra }))
}

export function onAction(handler: Handler): () => void {
  handlers.add(handler)
  return () => void handlers.delete(handler)
}
