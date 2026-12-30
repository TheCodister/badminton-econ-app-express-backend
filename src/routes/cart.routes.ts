import { Router } from 'express'
import prisma from '../config/prisma'
import { authenticateToken } from '../middleware/auth'
import { available, dollars, inventory } from '../commerce/catalog'
import { endpoint, field, Problem, transaction } from '../commerce/http'

const router: Router = Router()
router.use(authenticateToken)
router.get(
  '/',
  endpoint(async (customer) => {
    const cart = await prisma.shoppingCart.findUnique({
      where: { customer_id: customer },
      include: {
        cart_items: {
          orderBy: { createdAt: 'asc' },
          include: { product: { include: inventory } },
        },
      },
    })
    if (!cart) return null
    return {
      cart_items: cart.cart_items.map(
        ({ item_id, quantity, option, product }) => ({
          item_id,
          quantity,
          option,
          available: available(product, option),
          product: {
            id: product.id,
            product_name: product.product_name,
            image_url: product.image_url,
            price: dollars(product.price),
          },
        }),
      ),
    }
  }),
)

function quantity(value: unknown) {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 999
  )
    throw new Problem('Choose a quantity from 1 to 999.', 400)
  return value
}

router.post(
  '/',
  endpoint((customer, { body }) =>
    transaction(async (tx) => {
      const productId = field(body?.productId)
      const option =
        body.option === undefined || body.option === ''
          ? ''
          : field(body.option)
      const product = await tx.product.findUnique({
        where: { id: productId },
        include: inventory,
      })
      if (!product) throw new Problem('Product not found.', 404)
      const cart = await tx.shoppingCart.upsert({
        where: { customer_id: customer },
        create: { customer_id: customer },
        update: {},
      })
      const key = { cart_id: cart.cart_id, product_id: productId, option }
      const line = await tx.cartItem.findFirst({ where: key })
      const next = quantity(
        (line?.quantity ?? 0) +
          quantity(body.quantity === undefined ? 1 : body.quantity),
      )
      if (next > available(product, option))
        throw new Problem('Not enough stock for this selection.')
      return line
        ? tx.cartItem.update({
            where: { item_id: line.item_id },
            data: { quantity: next },
          })
        : tx.cartItem.create({ data: { ...key, quantity: next } })
    }),
  ),
)

router.patch(
  '/',
  endpoint((customer, { body }) =>
    transaction(async (tx) => {
      const line = await tx.cartItem.findFirst({
        where: {
          item_id: field(body?.lineId),
          cart: { customer_id: customer },
        },
        include: { product: { include: inventory } },
      })
      if (!line) throw new Problem('Bag item not found.', 404)
      const next = quantity(body.quantity)
      if (next > available(line.product, line.option))
        throw new Problem('Not enough stock for this selection.')
      return tx.cartItem.update({
        where: { item_id: line.item_id },
        data: { quantity: next },
      })
    }),
  ),
)
router.delete(
  '/',
  endpoint(async (customer, { body }) => {
    const result = await prisma.cartItem.deleteMany({
      where: { item_id: field(body?.lineId), cart: { customer_id: customer } },
    })
    if (!result.count) throw new Problem('Bag item not found.', 404)
    return result
  }),
)
export default router
