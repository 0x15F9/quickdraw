<script setup lang="ts">
import type { ClientCommand, Point, Stroke } from '@quickdraw/shared'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps<{
  strokes: Stroke[]
  active: boolean
  turnId: number
  phaseRevision: number
}>()
const emit = defineEmits<{ command: [command: ClientCommand] }>()

const copyStrokes = (strokes: readonly Stroke[]): Stroke[] => strokes.map((stroke) => ({
  ...stroke,
  points: stroke.points.map((point) => ({ ...point }))
}))

const canvas = ref<HTMLCanvasElement | null>(null)
const display = ref<Stroke[]>(copyStrokes(props.strokes))
let resizeObserver: ResizeObserver | null = null
let activeStroke: Stroke | null = null
let pending: Point[] = []
let lastFlush = 0

const createStrokeId = () => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  if (typeof crypto.getRandomValues === 'function') {
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    return `stroke-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
  }
  return `stroke-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

const context = () => canvas.value?.getContext('2d') ?? null

const resize = () => {
  const element = canvas.value
  if (!element) return
  const rect = element.getBoundingClientRect()
  const ratio = window.devicePixelRatio || 1
  element.width = Math.max(1, Math.floor(rect.width * ratio))
  element.height = Math.max(1, Math.floor(rect.height * ratio))
  drawAll()
}

const drawStroke = (stroke: Stroke) => {
  const element = canvas.value
  const ctx = context()
  if (!element || !ctx || stroke.points.length === 0) return
  const width = element.width
  const height = element.height
  ctx.beginPath()
  ctx.strokeStyle = stroke.color
  ctx.lineWidth = stroke.width * Math.min(width, height)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const first = stroke.points[0]!
  ctx.moveTo(first.x * width, first.y * height)
  for (const point of stroke.points.slice(1)) ctx.lineTo(point.x * width, point.y * height)
  if (stroke.points.length === 1) ctx.lineTo(first.x * width + 0.01, first.y * height + 0.01)
  ctx.stroke()
}

const drawAll = () => {
  const element = canvas.value
  const ctx = context()
  if (!element || !ctx) return
  ctx.clearRect(0, 0, element.width, element.height)
  ctx.fillStyle = '#fffdf6'
  ctx.fillRect(0, 0, element.width, element.height)
  for (const stroke of display.value) drawStroke(stroke)
}

const normalizedPoint = (event: PointerEvent): Point => {
  const rect = canvas.value!.getBoundingClientRect()
  return {
    x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
    y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height))
  }
}

const flush = (ending = false) => {
  if (!activeStroke) return
  const points = pending.splice(0, 64)
  if (ending) {
    emit('command', { type: 'endStroke', turnId: props.turnId, phaseRevision: props.phaseRevision, strokeId: activeStroke.id, points })
    activeStroke.complete = true
    activeStroke = null
  } else if (points.length > 0) {
    emit('command', { type: 'appendStroke', turnId: props.turnId, phaseRevision: props.phaseRevision, strokeId: activeStroke.id, points })
  }
  lastFlush = performance.now()
}

const pointerDown = (event: PointerEvent) => {
  if (!props.active || !canvas.value) return
  event.preventDefault()
  try {
    canvas.value.setPointerCapture(event.pointerId)
  } catch {
    // Older mobile Safari versions can reject pointer capture while still
    // delivering pointer events to the touch-action controlled canvas.
  }
  const point = normalizedPoint(event)
  activeStroke = {
    id: createStrokeId(),
    color: '#111827',
    width: 0.012,
    points: [point],
    complete: false
  }
  display.value.push(activeStroke)
  emit('command', {
    type: 'beginStroke',
    turnId: props.turnId,
    phaseRevision: props.phaseRevision,
    strokeId: activeStroke.id,
    style: { color: activeStroke.color, width: activeStroke.width },
    point
  })
  drawAll()
}

const pointerMove = (event: PointerEvent) => {
  if (!activeStroke || !props.active) return
  event.preventDefault()
  const point = normalizedPoint(event)
  activeStroke.points.push(point)
  pending.push(point)
  drawAll()
  if (performance.now() - lastFlush >= 50) flush(false)
}

const pointerUp = () => {
  if (!activeStroke) return
  while (pending.length > 64) flush(false)
  flush(true)
}

watch(() => props.strokes, (strokes) => {
  display.value = copyStrokes(strokes)
  drawAll()
}, { deep: true })

watch(() => props.active, (active) => {
  if (!active && activeStroke) pointerUp()
})

onMounted(() => {
  resizeObserver = new ResizeObserver(resize)
  if (canvas.value) resizeObserver.observe(canvas.value)
  resize()
})
onBeforeUnmount(() => resizeObserver?.disconnect())
</script>

<template>
  <canvas
    ref="canvas"
    class="drawing-canvas"
    :class="{ active }"
    aria-label="Current drawing"
    :aria-disabled="!active"
    @pointerdown="pointerDown"
    @pointermove="pointerMove"
    @pointerup="pointerUp"
    @pointercancel="pointerUp"
  />
</template>

<style scoped>
.drawing-canvas {
  width: 100%;
  aspect-ratio: 4 / 3;
  display: block;
  border-radius: 1.25rem;
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow: 0 24px 80px rgba(0, 0, 0, 0.35);
  touch-action: none;
  cursor: default;
}
.drawing-canvas.active { cursor: crosshair; }
</style>
