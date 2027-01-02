import { describe, expect, it } from 'vitest'
import { readRecording, storySteps, player } from '../../src/replay/acceptance'
import recording from '../../src/replay/demo.json'

// The checked-in sanitized demo must be regenerated independently in CI.
// acceptance.ts may translate the production API. No separate replay logic.
function story() {
  const result = readRecording(structuredClone(recording))
  if (!result.ok) throw new Error(result.problem)
  return storySteps(result.recording)
}
function refuse(input: unknown) {
  const r = readRecording(input)
  expect(r.ok).toBe(false)
  if (!r.ok) expect(r.problem).toMatch(/\S/)
}
describe('T-018 offline replay', () => {
  it('requires an explicit simulation marker', () => {
    expect(recording.simulated).toBe(true)
    refuse({ ...recording, simulated: false })
    refuse({ ...recording, simulated: undefined })
  })
  it('refuses malformed input and extra private fields', () => {
    for (const bad of [null, [], {}, { ...recording, sessionId: 'private' }]) refuse(bad)
  })
  it('needs the ending and the complete sequence', () => {
    const events = recording.events
    expect(events.length).toBeGreaterThan(9)
    refuse({ ...recording, events: events.slice(0,-1) })
    refuse({ ...recording, events: events.filter((_,i) => i !== 5) })
    refuse({ ...recording, events: [{type:'unknown'}, ...events.slice(1)] })
  })
  it('refuses an approval for another commit with the same prefix', () => {
    const sha = story()[5]!.headSha!
    expect(sha).toMatch(/^[0-9a-f]{40}$/)
    const raw = JSON.stringify(recording)
    expect(raw.split(sha).length).toBeGreaterThan(2)
    refuse(JSON.parse(raw.replace(sha, sha.slice(0,39) + (sha.endsWith('a') ? 'b' : 'a'))))
  })
  it('refuses rewritten evidence even when decisions still match', () => {
    const raw = JSON.stringify(recording)
    for (const phrase of ['Two different commits','src/outdated.js']) {
      expect(raw).toContain(phrase)
      refuse(JSON.parse(raw.replaceAll(phrase,'forged')))
    }
  })
  it('shows nine sourced stages in order', () => {
    const steps = story()
    expect(steps.map(s => s.id)).toEqual(['task','built','review','rejected','fixed','approved','published','was-ready','outdated'])
    for (const step of steps) {
      expect(step.events.length).toBeGreaterThan(0)
      expect(step.view.desks.length).toBeGreaterThan(0)
    }
  })
  it('preserves the passing check on the rejected candidate', () => {
    const s = story()[3]!
    expect(s.nextActor).toBe('builder')
    expect(s.view.desksById.builder?.lampColor).toBe('green')
    expect(s.view.readyToInspect).toHaveLength(0)
  })
  it('keeps the fix distinct and tracks the same reviewed head through base drift', () => {
    const steps = story()
    const before = steps[1]!.headSha
    const after = steps[4]!.headSha
    for (const sha of [before,after]) expect(sha).toMatch(/^[0-9a-f]{40}$/)
    expect(before).not.toBe(after)
    expect(steps[3]!.headSha).toBe(before)
    for (const s of steps.slice(4)) expect(s.headSha).toBe(after)
    expect(steps[7]!.baseSha).toMatch(/^[0-9a-f]{40}$/)
    expect(steps[8]!.baseSha).toMatch(/^[0-9a-f]{40}$/)
    expect(steps[7]!.baseSha).not.toBe(steps[8]!.baseSha)
  })
  it('distinguishes local approval, pending checks, historical readiness and expiry', () => {
    const steps = story()
    expect(steps.slice(5).map(s => s.status)).toEqual(['reviewed-locally','paused','ready','blocked'])
    expect(steps.slice(5).map(s => s.view.readyToInspect.length)).toEqual([0,0,1,0])
    expect(steps.slice(5).map(s => s.nextActor)).toEqual(['boss',null,'boss','boss'])
    expect(steps[8]!.view.decisionsNeeded.length).toBe(1)
  })
  it('stays in bounds and restarts paused', () => {
    const start = {index:0, playing:false}
    expect(player(start,'back')).toEqual(start)
    expect(player(start,'play').playing).toBe(true)
    expect(player(player(start,'play'),'pause')).toEqual(start)
    expect(player(start,'next').index).toBe(1)
    const end = {index:8, playing:false}
    expect(player(end,'next')).toEqual(end)
    expect(player(end,'back').index).toBe(7)
    expect(player(end,'restart')).toEqual(start)
  })
})
