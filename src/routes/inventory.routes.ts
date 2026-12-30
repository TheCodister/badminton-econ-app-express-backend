import { Router } from 'express'
import { isDeepStrictEqual } from 'node:util'
import { requireAdmin } from '../middleware/auth'
import { endpoint, field, Problem, transaction } from '../commerce/http'

const router: Router = Router()
function count(value: unknown) {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > 1_000_000
  )
    throw new Problem('Enter a whole stock count between 0 and 1,000,000.', 400)
  return value
}
router.patch(
  '/',
  ...requireAdmin,
  endpoint((_, { body }) =>
    transaction(async (tx) => {
      const id = field(body?.id)
      const product = await tx.product.findUnique({
        where: { id },
        include: {
          variants: { select: { option: true, stock: true } },
          shoes: { select: { size: true } },
        },
      })
      if (!product) throw new Problem('Product no longer listed.', 404)
      const before = body.before
      if (
        product.stock !== before?.stock ||
        !Array.isArray(before.variants) ||
        before.variants.length !== product.variants.length ||
        product.variants.some(
          (v) => !before.variants.some((row) => isDeepStrictEqual(row, v)),
        )
      )
        throw new Problem('Inventory changed. Reload before recounting.')
      const choices = new Set(product.variants.map((v) => v.option))
      for (const shoe of product.shoes) {
        if (Array.isArray(shoe.size))
          for (const size of shoe.size)
            if (typeof size === 'string' && size.trim())
              choices.add(size.trim())
      }
      if (!choices.size && product.shoes.length)
        throw new Problem('Add sizes to this shoe in the catalog first.')
      let stock = 0
      if (!choices.size) stock = count(body.stock)
      else {
        if (
          !Array.isArray(body.variants) ||
          body.variants.length !== choices.size
        )
          throw new Problem('Enter a count for every option.', 400)
        for (const row of body.variants) {
          const option = field(row?.option)
          if (!choices.delete(option)) throw new Problem('Invalid option.', 400)
          const units = count(row.stock)
          stock += units
          await tx.variant.upsert({
            where: { productId_option: { productId: id, option } },
            create: { productId: id, option, stock: units },
            update: { stock: units },
          })
        }
      }
      return tx.product.update({
        where: { id },
        data: { stock: count(stock) },
        select: { stock: true },
      })
    }),
  ),
)
export default router
