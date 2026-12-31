import type { CartItem } from '@/types'

interface WhatsappOrderOptions {
  phone?: string
  items: CartItem[]
  shipping: number | null
  subtotal: number
  productUrl: (item: CartItem) => string
}

function money(value: number) {
  return `$${value.toFixed(0)}`
}

function getPublicProductImage(item: CartItem) {
  const image = item.selectedVariant?.image?.trim()
    || item.product.image?.trim()
    || item.product.images?.find((url) => url.trim().length > 0)?.trim()
    || ''

  return image.startsWith('http') ? image : ''
}

function isDiaperProduct(item: CartItem) {
  const label = `${item.product.category} ${item.product.subcategory}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
  return label.includes('panal')
}


export function buildWhatsappOrderMessage({
  items,
  shipping,
  subtotal,
  productUrl,
}: WhatsappOrderOptions) {
  const lines = [
    'Hola! Pedido Web:',
    '',
    ...items.map((item) => {
      const product = item.product
      const image = getPublicProductImage(item)
      const unitPrice = item.unitPrice ?? product.price
      const details = [
        isDiaperProduct(item) && item.selectedSize ? `Talle: ${item.selectedSize}` : '',
        item.selectedVariant?.units ? `Presentación: ${item.selectedVariant.units}` : '',
      ].filter(Boolean)

      return [
        `(Cantidad: ${item.quantity}) ${product.name} - ${money(unitPrice)}`,
        details.length ? details.join(' - ') : '',
        image ? `Ver foto: ${image}` : `Ver producto: ${productUrl(item)}`,
      ].filter(Boolean).join('\n')
    }),
    '',
    shipping === null ? 'Envío: a coordinar con la tienda según ubicación.' : `Envío: ${money(shipping)}`,
    `Subtotal de productos: ${money(subtotal)}`,
  ]

  return lines.join('\n\n')
}

export function getWhatsappOrderUrl(options: WhatsappOrderOptions) {
  const phone = (options.phone ?? '').replace(/\D/g, '')
  const message = buildWhatsappOrderMessage(options)

  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
}
