<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { productApi, type Product } from '@/api/client'
import { MOCK_HERO_SLIDES } from '@/data/mock'
import { getProductImage } from '@/utils/productImage'

const slides = ref<any[]>([])
const current = ref(0)
let timer: ReturnType<typeof setInterval> | null = null
let pointerId: number | null = null
let startPoint = { x: 0, y: 0 }
let swiped = false

function productToSlide(product: Product) {
  return {
    id: product.id,
    title: product.name,
    subtitle: 'Producto destacado',
    description: 'Descubre este producto destacado.',
    image: getProductImage(product),
    ctaLabel: 'Ver producto',
    ctaLink: `/product/${product.id}`,
  }
}

async function loadSlides() {
  try {
    const products = await productApi.getCarrusel()
    slides.value = products.map(productToSlide)
    if (slides.value.length === 0) slides.value = MOCK_HERO_SLIDES
  } catch {
    slides.value = MOCK_HERO_SLIDES
  }
}

function restartTimer() {
  if (timer) clearInterval(timer)
  timer = slides.value.length > 1 ? setInterval(next, 5000) : null
}

function next() {
  if (!slides.value.length) return
  current.value = (current.value + 1) % slides.value.length
  restartTimer()
}
function prev() {
  if (!slides.value.length) return
  current.value = (current.value - 1 + slides.value.length) % slides.value.length
  restartTimer()
}
function goTo(i: number) {
  current.value = i
  restartTimer()
}

function startSwipe(event: PointerEvent) {
  if (event.pointerType === 'mouse' || !event.isPrimary) return
  pointerId = event.pointerId
  startPoint = { x: event.clientX, y: event.clientY }
  swiped = false
  if (timer) clearInterval(timer)
}

function finishSwipe(event: PointerEvent) {
  if (event.pointerId !== pointerId) return
  const deltaX = event.clientX - startPoint.x
  const deltaY = event.clientY - startPoint.y
  if (slides.value.length > 1 && Math.abs(deltaX) >= 45 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
    swiped = true
    if (deltaX < 0) current.value = (current.value + 1) % slides.value.length
    else current.value = (current.value - 1 + slides.value.length) % slides.value.length
  }
  pointerId = null
  restartTimer()
}

function cancelSwipe(event: PointerEvent) {
  if (event.pointerId !== pointerId) return
  pointerId = null
  restartTimer()
}

function preventClickAfterSwipe(event: MouseEvent) {
  if (!swiped) return
  event.preventDefault()
  event.stopPropagation()
  swiped = false
}

onMounted(async () => {
  await loadSlides()
  restartTimer()
})
onUnmounted(() => { if (timer) clearInterval(timer) })
</script>

<template>
  <!--
    Mobile:  apila imagen arriba + texto abajo, altura automática
    Desktop: lado a lado, ocupa casi todo el viewport
  -->
  <div
    class="relative touch-pan-y overflow-hidden bg-gray-50 min-h-[520px] md:min-h-0 md:h-[calc(100vh-4rem)]"
    aria-label="Carrusel de productos destacados. Deslizá para cambiar de producto."
    @pointerdown="startSwipe"
    @pointerup="finishSwipe"
    @pointercancel="cancelSwipe"
    @click.capture="preventClickAfterSwipe"
  >
    <transition-group name="fade" tag="div" class="h-full">
      <div
        v-for="(slide, i) in slides"
        v-show="i === current"
        :key="slide.id"
        class="absolute inset-0 w-full h-full"
      >
        <div class="max-w-7xl mx-auto px-4 h-full flex items-center">
          <div class="flex flex-col md:flex-row items-center gap-6 md:gap-10 w-full py-10 md:py-0">

            <!-- Imagen — arriba en mobile, derecha en desktop -->
            <div class="w-full md:flex-1 flex justify-center">
              <img
                :src="slide.image"
                :alt="slide.title"
                class="w-full max-w-xs sm:max-w-sm md:max-w-lg object-contain rounded-xl shadow-md"
                style="max-height: 280px; md:max-height: calc(100vh - 10rem)"
              />
            </div>

            <!-- Texto — debajo en mobile, izquierda en desktop -->
            <div class="flex-1 text-center md:text-left order-2 md:order-first">
              <h1 class="text-2xl sm:text-4xl md:text-5xl font-bold text-brand mb-2 md:mb-3 leading-tight">
                {{ slide.title }}
              </h1>
              <!-- <h2 class="text-base sm:text-xl md:text-2xl font-semibold text-gray-800 mb-3 md:mb-5">
                {{ slide.subtitle }}
              </h2> -->
              <p class="text-gray-600 mb-5 md:mb-8 max-w-md mx-auto md:mx-0 text-sm sm:text-base md:text-lg line-clamp-3">
                {{ slide.description }}
              </p>
              <router-link :to="slide.ctaLink" class="btn-primary text-sm sm:text-base md:text-lg px-7 py-3 md:px-9 md:py-4">
                {{ slide.ctaLabel }}
              </router-link>
            </div>

          </div>
        </div>
      </div>
    </transition-group>

    <!-- Flechas: ocultas en mobile para no tapar contenido -->
    <button
      class="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 bg-white/80 hover:bg-white shadow rounded-full w-11 h-11 items-center justify-center transition z-10"
      @click="prev"
    >
      <i class="fas fa-chevron-left text-gray-700" />
    </button>
    <button
      class="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 bg-white/80 hover:bg-white shadow rounded-full w-11 h-11 items-center justify-center transition z-10"
      @click="next"
    >
      <i class="fas fa-chevron-right text-gray-700" />
    </button>

    <!-- Dots -->
    <div class="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-2 z-10">
      <button
        v-for="(_, i) in slides"
        :key="i"
        :class="['h-2.5 rounded-full transition-all', i === current ? 'bg-brand w-7' : 'bg-gray-400 w-2.5']"
        @click="goTo(i)"
      />
    </div>
  </div>
</template>

<style scoped>
.fade-enter-active, .fade-leave-active { transition: opacity 0.5s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
</style>
