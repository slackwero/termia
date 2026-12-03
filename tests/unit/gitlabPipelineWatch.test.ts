import { describe, expect, it } from 'vitest'
import type { GitlabPipeline, PipelineStatus } from '../../src/shared/gitlab'
import { PipelineWatch, type PipelineNotice } from '../../src/main/gitlab/PipelineWatch'

const p = (id: number, status: PipelineStatus): GitlabPipeline => ({
  id,
  projectId: 7,
  ref: 'master',
  status,
  url: null,
  updatedAt: null,
  finishedAt: null,
  progress: null,
  failedJobs: [],
  security: null
})

function make(now = () => 0) {
  const shown: PipelineNotice[] = []
  const watch = new PipelineWatch({ notify: (n) => shown.push(n), now })
  return { watch, shown }
}

describe('PipelineWatch', () => {
  it('avisa una vez cuando un pipeline visto corriendo termina', () => {
    const { watch, shown } = make()
    watch.observe([{ pipeline: p(1, 'running'), repo: 'api-cambios', label: '!34', failedJob: null }])
    expect(watch.watching()).toEqual([{ projectId: 7, pipelineId: 1, repo: 'api-cambios', label: '!34' }])
    watch.observe([{ pipeline: p(1, 'failed'), repo: 'api-cambios', label: '!34', failedJob: 'test-unit' }])
    watch.observe([{ pipeline: p(1, 'failed'), repo: 'api-cambios', label: '!34', failedJob: 'test-unit' }])
    // El aviso lleva el pipeline terminado, para mostrarlo al hacerle clic aunque no sea una fila.
    expect(shown).toEqual([
      { title: '✗ api-cambios: falló el pipeline de !34', body: 'test-unit · hace un momento', reveal: { pipeline: p(1, 'failed'), repo: 'api-cambios', label: '!34' } }
    ])
    expect(watch.watching()).toEqual([])
  })

  it('un pendiente visto una vez basta', () => {
    const { watch, shown } = make()
    watch.observe([{ pipeline: p(2, 'pending'), repo: 'api-pagos', label: 'master', failedJob: null }])
    watch.observe([{ pipeline: p(2, 'success'), repo: 'api-pagos', label: 'master', failedJob: null }])
    expect(shown.map((s) => [s.title, s.body])).toEqual([['✓ api-pagos: pasó el pipeline de master', 'hace un momento']])
  })

  it('cancelado tiene su propio título', () => {
    const { watch, shown } = make()
    watch.observe([{ pipeline: p(3, 'running'), repo: 'x', label: '!1', failedJob: null }])
    watch.observe([{ pipeline: p(3, 'canceled'), repo: 'x', label: '!1', failedJob: null }])
    expect(shown[0]!.title).toBe('■ x: se canceló el pipeline de !1')
  })

  it('no avisa un pipeline que ya llegó terminado', () => {
    const { watch, shown } = make()
    watch.observe([{ pipeline: p(4, 'success'), repo: 'x', label: '!1', failedJob: null }])
    expect(shown).toEqual([])
    expect(watch.watching()).toEqual([])
  })

  it('skipped no avisa', () => {
    const { watch, shown } = make()
    watch.observe([{ pipeline: p(5, 'running'), repo: 'x', label: '!1', failedJob: null }])
    watch.observe([{ pipeline: p(5, 'skipped'), repo: 'x', label: '!1', failedJob: null }])
    expect(shown).toEqual([])
    expect(watch.watching()).toEqual([])
  })

  it('manual sigue vigilado sin avisar', () => {
    const { watch, shown } = make()
    watch.observe([{ pipeline: p(6, 'running'), repo: 'x', label: '!1', failedJob: null }])
    watch.observe([{ pipeline: p(6, 'manual'), repo: 'x', label: '!1', failedJob: null }])
    expect(shown).toEqual([])
    expect(watch.watching()).toHaveLength(1)
  })

  it('tope de 6 por minuto', () => {
    let t = 0
    const { watch, shown } = make(() => t)
    const many = Array.from({ length: 8 }, (_, i) => i + 10)
    watch.observe(many.map((id) => ({ pipeline: p(id, 'running'), repo: 'x', label: `!${id}`, failedJob: null })))
    watch.observe(many.map((id) => ({ pipeline: p(id, 'success'), repo: 'x', label: `!${id}`, failedJob: null })))
    expect(shown).toHaveLength(6)
    t = 61_000
    watch.observe([{ pipeline: p(30, 'running'), repo: 'x', label: '!30', failedJob: null }])
    watch.observe([{ pipeline: p(30, 'success'), repo: 'x', label: '!30', failedJob: null }])
    expect(shown).toHaveLength(7)
  })

  it('vigila como máximo 200 pipelines: lo nuevo desplaza a lo más viejo', () => {
    const { watch } = make()
    watch.observe(Array.from({ length: 250 }, (_, i) => ({ pipeline: p(i + 1, 'running'), repo: 'x', label: 'm', failedJob: null })))
    const ids = watch.watching().map((w) => w.pipelineId)
    expect(ids).toHaveLength(200)
    expect(ids).toContain(250)
    expect(ids).not.toContain(1)
  })

  it('watching devuelve primero lo visto más recientemente', () => {
    let t = 0
    const { watch } = make(() => t)
    watch.observe([{ pipeline: p(1, 'running'), repo: 'x', label: 'a', failedJob: null }])
    t = 1000
    watch.observe([{ pipeline: p(2, 'running'), repo: 'x', label: 'b', failedJob: null }])
    expect(watch.watching().map((w) => w.pipelineId)).toEqual([2, 1])
  })

  it('deja de vigilar lo que lleva más de 24 h sin terminar', () => {
    let t = 0
    const { watch, shown } = make(() => t)
    watch.observe([{ pipeline: p(1, 'manual'), repo: 'x', label: 'a', failedJob: null }])
    t = 24 * 60 * 60_000 + 1
    expect(watch.watching()).toEqual([])
    watch.observe([{ pipeline: p(1, 'success'), repo: 'x', label: 'a', failedJob: null }])
    expect(shown).toEqual([])
  })

  it('forget deja de vigilar un pipeline', () => {
    const { watch } = make()
    watch.observe([{ pipeline: p(1, 'running'), repo: 'x', label: 'a', failedJob: null }])
    watch.forget(7, 1)
    expect(watch.watching()).toEqual([])
  })
})
