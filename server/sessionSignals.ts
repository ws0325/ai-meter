import type { LiveSession } from '../shared/types'
import { anon } from './parse'

export type CallState = Extract<LiveSession['state'], 'awaiting' | 'planning' | 'executing'>
export function callState(name: unknown): CallState {
  if (typeof name === 'string') {
    if (
      /^(?:AskUserQuestion|ExitPlanMode|exit_plan_mode|ask_user(?:_question)?|request_user_input(?:_async)?)$/i.test(
        name,
      )
    )
      return 'awaiting'
    if (/^(?:EnterPlanMode|enter_plan_mode|TodoWrite|todo_write|update_plan|mcp__.*update_plan)$/i.test(name))
      return 'planning'
  }
  return 'executing'
}
export type CallSignal = {
  tool: 'begin' | 'end'
  call?: string
  state?: CallState
  plan?: boolean
  exitPlan?: boolean
}
export function callSignal(begin: boolean, id?: unknown, name?: unknown): CallSignal {
  const call = typeof id === 'string' || typeof id === 'number' ? anon(id) : undefined
  if (!begin) return { tool: 'end', call }
  const state = callState(name)
  // Updating a checklist alone is not proof that the turn must end in approval.
  const signal: CallSignal = { tool: 'begin', call, state }
  if (typeof name === 'string' && /^(?:EnterPlanMode|enter_plan_mode)$/i.test(name)) signal.plan = true
  if (typeof name === 'string' && /^(?:ExitPlanMode|exit_plan_mode)$/i.test(name)) signal.exitPlan = true
  return signal
}
export function calls(d: any): CallSignal[] {
  const result: CallSignal[] = []
  const emit = (x: any, begin: boolean) => {
    if (!x) return
    const id =
      x.tool_use_id ?? x.tool_call_id ?? x.call_id ?? x.toolCallId ?? (x !== d || begin ? x.id : undefined)
    result.push(callSignal(begin, id, x.name ?? x.function?.name))
  }
  const parts = d.message?.parts ?? d.message?.content ?? d.parts ?? d.content
  if (Array.isArray(parts))
    for (const part of parts) {
      if (part?.functionCall) emit(part.functionCall, true)
      else if (part?.functionResponse) emit(part.functionResponse, false)
      else if (part?.type === 'tool_use' || part?.type === 'tool_result') emit(part, part.type === 'tool_use')
    }
  emit(d.functionCall, true)
  emit(d.functionResponse, false)
  const list = d.toolCalls ?? d.message?.toolCalls
  if (Array.isArray(list))
    for (const x of list) {
      const done =
        x?.result != null ||
        x?.response != null ||
        /^(success|completed|error|failed|cancelled|canceled)$/i.test(x?.status)
      emit(x, !done)
    }
  const replies = d.toolResults ?? d.message?.toolResults
  if (Array.isArray(replies)) for (const x of replies) emit(x, false)
  if (
    !result.length &&
    (d.toolUseResult != null ||
      d.tool_use_id ||
      d.toolCallId ||
      d.type === 'tool_result' ||
      d.type === 'tool_use')
  )
    emit(d, d.type === 'tool_use')
  return result
}
