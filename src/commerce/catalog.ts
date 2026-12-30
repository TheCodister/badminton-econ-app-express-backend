import { Prisma } from '@prisma/client'

// Local preview against a catalog that predates the checkout migration.
export const catalogOnly = process.env.CATALOG_ONLY === '1'
export const catalogProduct = { include: { variants: !catalogOnly } }

// The storefront has historically priced 24,000 VND at one USD.
export function cents(price: Prisma.Decimal) {
  return price
    .div(240)
    .toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP)
    .toNumber()
}
export function dollars(price: Prisma.Decimal) {
  return cents(price) / 100
}

export const inventory = {
  variants: true,
  shoes: { select: { id: true } },
} as const
type Stock = Prisma.ProductGetPayload<{ include: typeof inventory }>
export function available(product: Stock, option: string) {
  if (product.status !== 'AVAILABLE') return 0
  if (product.variants.length || product.shoes.length || option) {
    const variant = product.variants.find((row) => row.option === option)
    return variant && option ? Math.min(variant.stock, product.stock) : 0
  }
  return product.stock
}
