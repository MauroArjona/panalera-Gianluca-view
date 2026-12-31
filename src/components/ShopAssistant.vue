<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useCartStore } from '@/stores/cart'
import { productApi } from '@/api/client'
import type { Product, ProductSize } from '@/api/client'

interface Message { role: 'assistant' | 'user'; text: string }
interface ChatResponse { answer: string; session_id: string; site_id: string; products?: Product[]; add_to_cart?: boolean; requested_quantity?: number }
interface SpeechAlternative { transcript: string }
interface SpeechResult extends ArrayLike<SpeechAlternative> { isFinal: boolean }
interface SpeechEventLike { resultIndex: number; results: ArrayLike<SpeechResult> }
interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((event: SpeechEventLike) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike

const route = useRoute()
const router = useRouter()
const cart = useCartStore()
const visible = computed(() => ['home', 'shop'].includes(String(route.name)))
const opened = ref(false)
const orbOffset = ref({ x: 0, y: 0 })
let dragPointerId: number | null = null
let dragStart = { x: 0, y: 0, offsetX: 0, offsetY: 0 }
let dragMoved = false
let skipNextClick = false
const busy = ref(false)
const isListening = ref(false)
const voiceMode = ref(false)
const voicePaused = ref(false)
const draft = ref('')
const composerEl = ref<HTMLTextAreaElement | null>(null)
const sessionId = ref<string | null>(null)
const messages = ref<Message[]>([
  { role: 'assistant', text: '¡Hola! Soy el asistente de Panalera Gianluca. ¿Qué producto estás buscando?' },
])
const listEl = ref<HTMLElement | null>(null)
const products = ref<Product[]>([])
const addRequested = ref(false)
const selectedProduct = ref<Product | null>(null)
const selectedVariant = ref<ProductSize | null>(null)
const quantity = ref(1)
const variants = computed(() => selectedProduct.value?.talles.filter((item) => item.stock > 0) ?? [])
const unitPrice = computed(() => selectedVariant.value?.price ?? selectedProduct.value?.price ?? 0)
const stock = computed(() => selectedVariant.value?.stock ?? selectedProduct.value?.stock ?? 0)
const lineTotal = computed(() => unitPrice.value * quantity.value)
let speechRecognition: SpeechRecognitionLike | null = null

function money(value: number) {
  return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 }).format(value)
}

function scrollToBottom() {
  void nextTick(() => listEl.value?.scrollTo({ top: listEl.value.scrollHeight, behavior: 'smooth' }))
}

function resizeComposer() {
  const field = composerEl.value
  if (!field) return
  const maxHeight = 132
  field.style.height = 'auto'
  field.style.height = `${Math.min(field.scrollHeight, maxHeight)}px`
  field.style.overflowY = field.scrollHeight > maxHeight ? 'auto' : 'hidden'
  if (field.scrollHeight > maxHeight) field.scrollTop = field.scrollHeight
}

watch(draft, () => { void nextTick(resizeComposer) })

function startVoiceRecognition() {
  const speechWindow = window as Window & {
    SpeechRecognition?: SpeechRecognitionConstructor
    webkitSpeechRecognition?: SpeechRecognitionConstructor
  }
  const Recognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition
  if (!Recognition) {
    voiceMode.value = false
    messages.value.push({ role: 'assistant', text: 'Este navegador no tiene dictado por voz disponible. Podés escribir tu consulta.' })
    scrollToBottom()
    return
  }

  speechRecognition = new Recognition()
  speechRecognition.lang = 'es-AR'
  speechRecognition.continuous = true
  speechRecognition.interimResults = false
  speechRecognition.onresult = (event) => {
    const transcript = Array.from({ length: event.results.length - event.resultIndex }, (_, index) => {
      const result = event.results[index + event.resultIndex]
      return result.isFinal ? result[0]?.transcript ?? '' : ''
    }).filter(Boolean).join(' ').trim()
    if (transcript) draft.value = [draft.value.trim(), transcript].filter(Boolean).join(' ')
  }
  speechRecognition.onerror = () => {
    isListening.value = false
    voicePaused.value = true
    messages.value.push({ role: 'assistant', text: 'No pude usar el micrófono. Revisá el permiso y probá de nuevo.' })
    scrollToBottom()
  }
  speechRecognition.onend = () => { isListening.value = false }
  try {
    speechRecognition.start()
    isListening.value = true
    voicePaused.value = false
  } catch {
    isListening.value = false
    voicePaused.value = true
    messages.value.push({ role: 'assistant', text: 'No pude iniciar el dictado. Probá de nuevo.' })
    scrollToBottom()
  }
}

function toggleVoiceInput() {
  voiceMode.value = true
  voicePaused.value = false
  startVoiceRecognition()
}

function toggleVoicePause() {
  if (isListening.value) {
    voicePaused.value = true
    isListening.value = false
    speechRecognition?.stop()
  } else {
    startVoiceRecognition()
  }
}

function discardVoiceDraft() {
  speechRecognition?.stop()
  voiceMode.value = false
  voicePaused.value = false
  isListening.value = false
  draft.value = ''
}

function startOrbDrag(event: PointerEvent) {
  if (window.innerWidth >= 768 || !event.isPrimary || event.button !== 0 || opened.value) return
  dragPointerId = event.pointerId
  dragMoved = false
  dragStart = { x: event.clientX, y: event.clientY, offsetX: orbOffset.value.x, offsetY: orbOffset.value.y }
  ;(event.currentTarget as HTMLButtonElement).setPointerCapture(event.pointerId)
}

function moveOrb(event: PointerEvent) {
  if (event.pointerId !== dragPointerId) return
  const deltaX = event.clientX - dragStart.x
  const deltaY = event.clientY - dragStart.y
  if (Math.abs(deltaX) + Math.abs(deltaY) > 5) dragMoved = true
  if (!dragMoved) return
  event.preventDefault()
  const button = event.currentTarget as HTMLButtonElement
  const bounds = button.getBoundingClientRect()
  const baseLeft = bounds.left - orbOffset.value.x
  const baseTop = bounds.top - orbOffset.value.y
  const x = dragStart.offsetX + deltaX
  const y = dragStart.offsetY + deltaY
  orbOffset.value = {
    x: Math.max(-baseLeft + 10, Math.min(window.innerWidth - (baseLeft + bounds.width) - 10, x)),
    y: Math.max(-baseTop + 10, Math.min(window.innerHeight - (baseTop + bounds.height) - 10, y)),
  }
}

function endOrbDrag(event: PointerEvent) {
  if (event.pointerId !== dragPointerId) return
  if (dragMoved) skipNextClick = true
  dragPointerId = null
}

function toggleAssistant() {
  if (skipNextClick) {
    skipNextClick = false
    return
  }
  opened.value = !opened.value
}

function closeAssistant() {
  if (isListening.value) voicePaused.value = true
  speechRecognition?.stop()
  isListening.value = false
  opened.value = false
}

async function submit() {
  const message = draft.value.trim()
  if (!message || busy.value) return
  if (voiceMode.value) {
    speechRecognition?.stop()
    voiceMode.value = false
    voicePaused.value = false
    isListening.value = false
  }
  const baseUrl = (import.meta.env.VITE_CHATBOT_API_URL?.trim() || 'https://chatbot-panalera.onrender.com').replace(/\/$/, '')
  if (!baseUrl) {
    messages.value.push({ role: 'user', text: message }, { role: 'assistant', text: 'El asistente todavía no está conectado. Probá más tarde.' })
    draft.value = ''
    scrollToBottom()
    return
  }

  messages.value.push({ role: 'user', text: message })
  products.value = []
  selectedProduct.value = null
  addRequested.value = false
  draft.value = ''
  busy.value = true
  scrollToBottom()
  try {
    const response = await fetch(`${baseUrl}/api/v1/public/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, session_id: sessionId.value, site_id: 'panalera-gianluca' }),
    })
    const data = await response.json().catch(() => ({})) as Partial<ChatResponse> & { detail?: string }
    const responseProducts = data.products ?? []
    if (!response.ok || !data.session_id || (!data.answer?.trim() && responseProducts.length === 0)) {
      throw new Error(data.detail || 'El asistente no pudo responder ahora.')
    }
    sessionId.value = data.session_id
    if (data.answer?.trim() && responseProducts.length === 0) {
      messages.value.push({ role: 'assistant', text: data.answer })
    }
    products.value = responseProducts
    addRequested.value = Boolean(data.add_to_cart)
    quantity.value = Math.max(1, Math.min(20, data.requested_quantity ?? 1))
    if (addRequested.value && products.value.length === 1) selectProduct(products.value[0])
  } catch (error) {
    messages.value.push({ role: 'assistant', text: error instanceof Error ? error.message : 'No pude conectar con el asistente. Probá de nuevo.' })
  } finally {
    busy.value = false
    scrollToBottom()
  }
}

function selectProduct(product: Product) {
  selectedProduct.value = product
  selectedVariant.value = product.talles.filter((item) => item.stock > 0).length === 1
    ? product.talles.find((item) => item.stock > 0) ?? null
    : null
}

function openProduct(product: Product) {
  void router.push(`/product/${product.id}`)
}

async function confirmAdd() {
  const product = selectedProduct.value
  if (!product || stock.value <= 0 || quantity.value < 1 || quantity.value > stock.value || busy.value) return
  busy.value = true
  try {
    const current = await productApi.getById(product.id)
    const currentVariant = selectedVariant.value
      ? current.talles.find((item) => selectedVariant.value?.id ? item.id === selectedVariant.value.id : item.talle === selectedVariant.value?.talle && item.units === selectedVariant.value?.units)
      : null
    const currentStock = currentVariant?.stock ?? current.stock
    const currentPrice = currentVariant?.price ?? current.price
    if (currentStock < quantity.value) {
      messages.value.push({ role: 'assistant', text: currentStock > 0 ? `El stock cambió: ahora quedan ${currentStock}. Ajustá la cantidad para continuar.` : 'Ese producto o presentación ya no tiene stock. Elegí otra opción.' })
      selectedProduct.value = current
      if (selectedVariant.value && currentVariant) selectedVariant.value = currentVariant
      else if (selectedVariant.value) selectedVariant.value = null
      products.value = [current]
      scrollToBottom()
      return
    }
    if (selectedVariant.value && !currentVariant) {
      messages.value.push({ role: 'assistant', text: 'La presentación ya no está disponible. Elegí una de las opciones actuales.' })
      selectedProduct.value = current
      selectedVariant.value = null
      products.value = [current]
      scrollToBottom()
      return
    }
    const size = currentVariant?.talle ?? current.talle?.split(',')[0]?.trim() ?? ''
    cart.add(current, quantity.value, size, currentVariant)
    messages.value.push({ role: 'assistant', text: `Agregué ${quantity.value} × ${current.name}${currentVariant ? ` (${currentVariant.talle}${currentVariant.units ? `, ${currentVariant.units}` : ''})` : ''} al carrito por ${money(currentPrice * quantity.value)}.` })
    products.value = []
    selectedProduct.value = null
    addRequested.value = false
    scrollToBottom()
  } catch {
    messages.value.push({ role: 'assistant', text: 'No pude verificar el precio y el stock actuales. No agregué el producto; intentá de nuevo.' })
  } finally {
    busy.value = false
  }
}

watch(() => route.name, () => { if (!visible.value) closeAssistant() })
onUnmounted(() => speechRecognition?.stop())
</script>

<template>
  <div v-if="visible" class="assistant-root fixed right-4 z-[80] font-sans sm:right-6">
    <Transition name="assistant-sheet">
      <section v-if="opened" class="assistant-panel mb-3 flex w-[min(390px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-2xl" aria-label="Asistente de compras">
      <div class="assistant-sheet-handle md:hidden" aria-hidden="true"><span /></div>
      <header class="assistant-header flex items-center justify-between px-4 py-3 text-white">
        <div class="flex min-w-0 items-center gap-3">
          <button class="assistant-back rounded-full px-2 py-1 text-xl leading-none hover:bg-white/15 md:hidden" aria-label="Volver a la tienda" @click="closeAssistant">←</button>
          <div class="assistant-avatar" aria-hidden="true"><i class="fa fa-comments" /></div>
          <div class="min-w-0"><p class="font-bold tracking-tight">Asistente de compras</p><p class="flex items-center gap-1.5 text-xs text-sky-100"><span class="assistant-status-dot" />Pañalera Gianluca</p></div>
        </div>
        <button class="hidden rounded-full p-2 transition hover:bg-white/15 md:block" aria-label="Cerrar chat" @click="closeAssistant">✕</button>
      </header>
      <div ref="listEl" class="assistant-messages flex-1 overflow-y-auto px-3 py-4 sm:px-4" aria-live="polite">
        <div class="assistant-day-divider"><span>Hoy</span></div>
        <TransitionGroup name="chat-message" tag="div" class="space-y-3">
          <div v-for="(message, index) in messages" :key="index" :class="message.role === 'user' ? 'assistant-bubble--user ml-auto' : 'assistant-bubble--bot mr-auto'" class="assistant-bubble whitespace-pre-wrap">{{ message.text }}</div>
        </TransitionGroup>
        <div v-if="busy" class="assistant-bubble assistant-bubble--bot assistant-typing mt-3" role="status" aria-label="Buscando respuesta">
          <span>Buscando en la tienda</span><i /><i /><i />
        </div>
        <p v-if="isListening" class="assistant-listening mt-3 rounded-2xl px-4 py-3 text-sm">Te escucho… hablá y después revisá el texto antes de enviarlo.</p>
        <div v-for="product in products" :key="product.id" class="assistant-product mt-3 rounded-2xl border bg-white p-3 text-sm">
          <div class="flex gap-3">
            <img v-if="product.image" :src="product.image" alt="" class="h-16 w-16 rounded-lg object-cover" />
            <div class="min-w-0 flex-1">
              <p class="font-semibold text-slate-800">{{ product.name }}</p>
              <p class="text-xs text-slate-500">{{ product.category }}<span v-if="product.subcategory"> · {{ product.subcategory }}</span></p>
              <p class="mt-1 font-bold text-sky-800">Desde {{ money(product.price) }}</p>
              <p class="text-xs" :class="product.stock > 0 ? 'text-emerald-700' : 'text-red-600'">{{ product.stock > 0 ? `Stock total: ${product.stock}` : 'Sin stock' }}</p>
            </div>
          </div>
          <button v-if="addRequested" class="mt-2 w-full rounded-lg border border-sky-200 px-3 py-2 font-medium text-sky-800 hover:bg-sky-50 disabled:opacity-50" :disabled="product.stock <= 0" @click="selectProduct(product)">Elegir este producto</button>
          <button v-else class="mt-2 w-full rounded-lg border border-sky-200 px-3 py-2 font-medium text-sky-800 hover:bg-sky-50" @click="openProduct(product)">Ver talles y stock</button>
        </div>
        <div v-if="selectedProduct" class="space-y-3 rounded-xl border border-sky-200 bg-white p-3 text-sm">
          <p class="font-semibold">{{ addRequested ? 'Confirmá el producto' : 'Variantes disponibles' }}: {{ selectedProduct.name }}</p>
          <label v-if="variants.length > 1" class="block text-xs text-slate-600">Talle / presentación
            <select v-model="selectedVariant" class="mt-1 w-full rounded-lg border-slate-300 text-sm">
              <option :value="null" disabled>Elegí una opción</option>
              <option v-for="(item, index) in variants" :key="item.id ?? index" :value="item">{{ item.talle }}{{ item.units ? ` · ${item.units}` : '' }} · {{ money(item.price ?? selectedProduct.price) }} · stock {{ item.stock }}</option>
            </select>
          </label>
          <p v-else-if="selectedVariant">Talle / presentación: {{ selectedVariant.talle }}{{ selectedVariant.units ? ` · ${selectedVariant.units}` : '' }} · {{ money(unitPrice) }} · stock {{ stock }}</p>
          <p v-else-if="variants.length === 0">No hay variantes con stock disponible.</p>
          <div v-if="addRequested" class="flex items-center justify-between gap-2">
            <label class="text-xs text-slate-600">Cantidad <input v-model.number="quantity" type="number" min="1" :max="stock" class="ml-2 w-20 rounded-lg border-slate-300 text-sm" /></label>
            <span class="font-bold text-sky-900">{{ money(lineTotal) }}</span>
          </div>
          <button v-if="addRequested" class="w-full rounded-lg bg-sky-700 px-3 py-2 font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-50" :disabled="stock <= 0 || variants.length > 1 && !selectedVariant || quantity < 1 || quantity > stock" @click="confirmAdd">Confirmar y agregar al carrito</button>
          <p v-else class="text-xs text-slate-500">El agregado al carrito requiere que lo pidas explícitamente.</p>
        </div>
      </div>
      <form class="assistant-composer" @submit.prevent="submit">
        <div v-if="voiceMode" class="assistant-voice-card space-y-3">
          <textarea ref="composerEl" v-model="draft" rows="1" maxlength="4000" class="assistant-textarea min-h-10 w-full resize-none rounded-2xl px-4 py-3 text-sm leading-5" placeholder="La transcripción aparece acá…" aria-label="Texto dictado; podés editarlo" @input="resizeComposer" />
          <div class="flex items-center justify-between gap-3">
            <div class="flex min-w-0 items-center gap-2 text-sm text-slate-600">
              <span :class="['assistant-record-dot h-2.5 w-2.5 shrink-0 rounded-full', isListening ? 'is-recording' : voicePaused ? 'bg-amber-500' : 'bg-slate-400']" />
              <span>{{ isListening ? 'Dictando…' : voicePaused ? 'En pausa' : 'Dictado detenido' }}</span>
            </div>
            <div class="flex shrink-0 items-center gap-2">
              <button type="button" class="assistant-icon-button rounded-full p-3 text-slate-700" :aria-label="isListening ? 'Pausar dictado' : 'Reanudar dictado'" :aria-pressed="isListening" @click="toggleVoicePause">
                <i :class="['fa', isListening ? 'fa-pause' : 'fa-play']" aria-hidden="true" />
              </button>
              <button type="button" class="assistant-icon-button assistant-icon-button--delete rounded-full p-3 text-red-600" aria-label="Eliminar dictado" @click="discardVoiceDraft">
                <i class="fa fa-trash" aria-hidden="true" />
              </button>
              <button type="button" class="assistant-send rounded-full p-3 text-white disabled:opacity-40" aria-label="Enviar texto dictado" :disabled="busy || !draft.trim()" @click="submit">
                <i class="fa fa-arrow-up" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
        <div v-else class="assistant-composer-row flex items-end gap-2">
          <button type="button" class="assistant-icon-button assistant-mic rounded-full p-3 text-slate-600" aria-label="Dictar consulta por voz" @click="toggleVoiceInput">
            <i class="fa fa-microphone" aria-hidden="true" />
          </button>
          <textarea ref="composerEl" v-model="draft" rows="1" maxlength="4000" class="assistant-textarea min-h-11 min-w-0 flex-1 resize-none rounded-3xl px-4 py-3 text-sm leading-5" placeholder="Escribí un mensaje…" aria-label="Escribí tu consulta" @input="resizeComposer" @keydown.enter.exact.prevent="submit" />
          <button class="assistant-send rounded-full p-3 text-white disabled:opacity-40" :aria-label="draft.trim() ? 'Enviar mensaje' : 'Escribí un mensaje para enviar'" :disabled="busy || !draft.trim()"><i class="fa fa-arrow-up" aria-hidden="true" /></button>
        </div>
      </form>
      </section>
    </Transition>
    <button
      v-if="!opened"
      class="assistant-launcher ml-auto flex h-14 w-14 touch-none items-center justify-center rounded-full bg-sky-700 font-semibold text-white shadow-lg hover:bg-sky-800 md:h-auto md:w-auto md:gap-2 md:px-5 md:py-3"
      :style="{ transform: `translate3d(${orbOffset.x}px, ${orbOffset.y}px, 0)` }"
      :aria-label="opened ? 'Cerrar asistente' : 'Abrir asistente de compras'"
      :aria-expanded="opened"
      @pointerdown="startOrbDrag"
      @pointermove="moveOrb"
      @pointerup="endOrbDrag"
      @pointercancel="endOrbDrag"
      @click="toggleAssistant"
    >
      <span class="assistant-orb" aria-hidden="true"><span class="assistant-orb__glow" /><span class="assistant-orb__dot assistant-orb__dot--one" /><span class="assistant-orb__dot assistant-orb__dot--two" /><span class="assistant-orb__dot assistant-orb__dot--three" /><span class="assistant-orb__symbol">{{ opened ? '×' : '✦' }}</span></span>
      <span class="hidden md:inline">{{ opened ? 'Cerrar' : '¿Te ayudo a comprar?' }}</span>
    </button>
  </div>
</template>

<style scoped>
.assistant-root {
  bottom: max(12px, env(safe-area-inset-bottom, 0px));
}

.assistant-panel {
  height: min(620px, calc(100dvh - env(safe-area-inset-top, 0px) - 104px));
  box-shadow: 0 24px 70px rgb(15 38 58 / 20%), 0 4px 14px rgb(15 38 58 / 10%);
  animation: panel-arrive 240ms cubic-bezier(.2,.8,.2,1) both;
}

.assistant-header {
  min-height: 76px;
  background: linear-gradient(125deg, #0879ad, #08659a 65%, #075985);
  box-shadow: 0 2px 12px rgb(7 89 133 / 16%);
}

.assistant-avatar {
  display: grid;
  width: 42px;
  height: 42px;
  flex: 0 0 auto;
  place-items: center;
  border: 1px solid rgb(255 255 255 / 28%);
  border-radius: 50%;
  background: rgb(255 255 255 / 15%);
  font-size: 18px;
}

.assistant-status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #9bf3c5;
  box-shadow: 0 0 0 3px rgb(155 243 197 / 16%);
}

.assistant-messages {
  background-color: #f4f7fa;
  background-image: radial-gradient(rgb(13 116 164 / 4%) .7px, transparent .7px);
  background-size: 15px 15px;
  overscroll-behavior: contain;
  scroll-behavior: smooth;
}

.assistant-day-divider {
  display: flex;
  justify-content: center;
  margin: 1px 0 14px;
}

.assistant-day-divider span {
  border: 1px solid #e4ebf0;
  border-radius: 999px;
  background: rgb(255 255 255 / 88%);
  padding: 4px 11px;
  color: #718096;
  font-size: 11px;
  box-shadow: 0 1px 4px rgb(15 38 58 / 5%);
}

.assistant-bubble {
  width: fit-content;
  max-width: min(86%, 310px);
  border-radius: 19px;
  padding: 10px 14px;
  font-size: 14px;
  line-height: 1.48;
  box-shadow: 0 2px 5px rgb(23 43 61 / 7%);
}

.assistant-bubble--bot {
  border: 1px solid #e9eef2;
  border-bottom-left-radius: 7px;
  background: #fff;
  color: #253746;
}

.assistant-bubble--user {
  border-bottom-right-radius: 7px;
  background: linear-gradient(135deg, #1688bc, #0874a8);
  color: white;
  box-shadow: 0 3px 8px rgb(8 116 168 / 18%);
}

.chat-message-enter-active {
  transition: opacity 180ms ease, transform 220ms cubic-bezier(.2,.8,.2,1);
}

.chat-message-enter-from {
  opacity: 0;
  transform: translateY(9px) scale(.98);
}

.assistant-typing {
  display: flex;
  align-items: center;
  gap: 4px;
  color: #6c7d89;
  font-size: 12px;
}

.assistant-typing i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #1380b1;
  animation: typing-bounce 900ms ease-in-out infinite;
}

.assistant-typing i:nth-of-type(2) { animation-delay: 120ms; }
.assistant-typing i:nth-of-type(3) { animation-delay: 240ms; }

.assistant-listening {
  border: 1px solid #d8ecf7;
  background: #edf8ff;
  color: #075985;
}

.assistant-product {
  border-color: #e5ebf0;
  box-shadow: 0 4px 14px rgb(23 43 61 / 7%);
  transition: transform 160ms ease, box-shadow 160ms ease;
}

.assistant-product:hover { transform: translateY(-1px); box-shadow: 0 7px 18px rgb(23 43 61 / 10%); }

.assistant-composer {
  flex: 0 0 auto;
  border-top: 1px solid #edf0f3;
  background: rgb(255 255 255 / 96%);
  padding: 11px 12px max(11px, env(safe-area-inset-bottom, 0px));
  box-shadow: 0 -5px 18px rgb(21 45 64 / 4%);
}

.assistant-composer-row { min-height: 48px; }

.assistant-textarea {
  border: 1px solid #e4eaf0;
  background: #f5f7f9;
  color: #243746;
  outline: none;
  transition: background-color 160ms ease, border-color 160ms ease, box-shadow 160ms ease;
}

.assistant-textarea:focus {
  border-color: #8cc9e2;
  background: #fff;
  box-shadow: 0 0 0 3px rgb(14 133 184 / 10%);
}

.assistant-textarea::placeholder { color: #8795a1; }

.assistant-icon-button {
  display: grid;
  width: 44px;
  height: 44px;
  flex: 0 0 auto;
  place-items: center;
  border: 1px solid #e7edf1;
  background: #f7f9fa;
  transition: transform 150ms ease, background-color 150ms ease;
}

.assistant-icon-button:hover { background: #edf4f7; transform: translateY(-1px); }
.assistant-icon-button--delete:hover { background: #fff1f2; }

.assistant-send {
  display: grid;
  width: 44px;
  height: 44px;
  flex: 0 0 auto;
  place-items: center;
  background: linear-gradient(145deg, #1594c5, #0874a8);
  box-shadow: 0 4px 10px rgb(8 116 168 / 22%);
  transition: transform 150ms ease, box-shadow 150ms ease, opacity 150ms ease;
}

.assistant-send:not(:disabled):hover { transform: translateY(-1px) scale(1.03); box-shadow: 0 6px 14px rgb(8 116 168 / 28%); }

.assistant-voice-card {
  border: 1px solid #e7edf1;
  border-radius: 20px;
  background: #f8fafb;
  padding: 10px;
}

.assistant-record-dot.is-recording { background: #ef4444; animation: record-pulse 1.25s ease-out infinite; }

@keyframes panel-arrive { from { opacity: .85; } to { opacity: 1; } }
@keyframes typing-bounce { 0%, 60%, 100% { transform: translateY(0); opacity: .55; } 30% { transform: translateY(-3px); opacity: 1; } }
@keyframes record-pulse { 0% { box-shadow: 0 0 0 0 rgb(239 68 68 / 36%); } 100% { box-shadow: 0 0 0 7px rgb(239 68 68 / 0%); } }

.assistant-sheet-handle {
  display: none;
}

.assistant-sheet-enter-active,
.assistant-sheet-leave-active {
  transition: transform 260ms cubic-bezier(.2,.8,.2,1), opacity 180ms ease;
}

.assistant-sheet-enter-from,
.assistant-sheet-leave-to {
  opacity: 0;
  transform: translateY(18px);
}

@supports not (height: 100dvh) {
  .assistant-panel {
    height: min(620px, calc(100vh - 104px));
  }
}

.assistant-launcher {
  transition: box-shadow 180ms ease, background-color 180ms ease;
}

.assistant-orb {
  position: relative;
  display: grid;
  width: 100%;
  height: 100%;
  place-items: center;
  overflow: hidden;
  border-radius: 9999px;
  background: radial-gradient(circle at 28% 25%, #53d9e9 0, transparent 38%),
    radial-gradient(circle at 75% 76%, #9b7cff 0, transparent 42%),
    linear-gradient(145deg, #0877b9, #1256a2 62%, #633fc1);
  isolation: isolate;
}

.assistant-orb__glow {
  position: absolute;
  inset: -30%;
  background: conic-gradient(from 0deg, transparent, #8ef5ff88, transparent 30%, #d2a3ff88, transparent 65%);
  animation: orb-turn 7s linear infinite;
}

.assistant-orb__dot {
  position: absolute;
  z-index: 1;
  width: 13px;
  height: 13px;
  border: 1px solid #ffffffa8;
  border-radius: 50%;
  background: #75e8ffcc;
  box-shadow: 0 0 12px #70e5ffb3;
  animation: orb-drift 3.8s ease-in-out infinite alternate;
}

.assistant-orb__dot--one { top: 12px; left: 15px; }
.assistant-orb__dot--two { right: 11px; bottom: 17px; width: 10px; height: 10px; background: #d5a6ffdd; animation-delay: -1.3s; }
.assistant-orb__dot--three { right: 17px; top: 13px; width: 7px; height: 7px; background: #fff4a6dd; animation-delay: -2.4s; }
.assistant-orb__symbol { position: relative; z-index: 2; font-size: 26px; line-height: 1; text-shadow: 0 1px 8px #153a7a; }

@keyframes orb-turn { to { transform: rotate(360deg); } }
@keyframes orb-drift {
  from { transform: translate3d(-4px, 4px, 0) scale(.8); }
  to { transform: translate3d(5px, -5px, 0) scale(1.15); }
}

@media (min-width: 768px) {
  .assistant-orb { width: 22px; height: 22px; overflow: visible; background: transparent; }
  .assistant-orb__glow, .assistant-orb__dot { display: none; }
  .assistant-orb__symbol { font-size: inherit; }
}

@media (max-width: 767px) {
  .assistant-panel {
    position: fixed;
    inset: 0;
    z-index: 90;
    width: 100vw;
    height: 100dvh;
    max-height: 100dvh;
    margin: 0;
    border: 0;
    border-radius: 0;
    padding-bottom: env(safe-area-inset-bottom, 0px);
    animation: none;
  }

  .assistant-sheet-handle {
    display: flex;
    height: max(18px, env(safe-area-inset-top, 0px));
    flex: 0 0 auto;
    align-items: center;
    justify-content: center;
    background: linear-gradient(125deg, #0879ad, #075985);
  }

  .assistant-sheet-handle span {
    width: 36px;
    height: 4px;
    border-radius: 9999px;
    background: #ffffffa8;
  }

  .assistant-sheet-enter-from,
  .assistant-sheet-leave-to {
    transform: translateY(100%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .assistant-orb__glow, .assistant-orb__dot, .assistant-typing i, .assistant-record-dot.is-recording { animation: none; }
  .assistant-panel, .assistant-product, .assistant-icon-button, .assistant-send, .chat-message-enter-active { transition: none; animation: none; }
}
</style>
