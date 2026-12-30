import { isDeepStrictEqual } from 'node:util'
import { Prisma } from '@prisma/client'
import { available, cents, inventory } from './catalog'
import { field, Problem, transaction } from './http'

function delivery(input: Record<string, unknown>) {
  const name = field(input?.name, 100),
    email = field(input?.email, 254),
    phone = field(input?.phone, 30),
    address = field(input?.address, 500)
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !/^[+\d(). -]+$/.test(phone) ||
    phone.replace(/\D/g, '').length < 7 ||
    address.length < 8
  )
    throw new Problem('Check your email, phone and delivery address.', 400)
  return { name, email, phone, address }
}

function shippingFee() {
  const fee = process.env.COD_SHIPPING_CENTS
  if (!/^\d{1,7}$/.test(fee ?? ''))
    throw new Problem('Cash on delivery is currently unavailable.', 503)
  return Number(fee)
}

async function snapshot(
  tx: Prisma.TransactionClient,
  customer: string,
  ids: string[],
  shipping: ReturnType<typeof delivery>,
) {
  const shippingCents = shippingFee()
  const items = await tx.cartItem.findMany({
    where: { item_id: { in: ids }, cart: { customer_id: customer } },
    include: { product: { include: inventory } },
    orderBy: { item_id: 'asc' },
  })
  if (items.length !== ids.length)
    throw new Problem('Your bag changed. Review your selection.')
  const lines = items.map(({ item_id, product, option, quantity }) => {
    const unitCents = cents(product.price)
    if (
      unitCents <= 0 ||
      quantity < 1 ||
      quantity > 999 ||
      quantity > available(product, option)
    )
      throw new Problem('Check prices and availability in your bag.')
    return {
      lineId: item_id,
      productId: product.id,
      name: product.product_name,
      option,
      quantity,
      unitCents,
    }
  })
  const totalCents = lines.reduce(
    (sum, line) => sum + line.quantity * line.unitCents,
    shippingCents,
  )
  if (totalCents > 9999999999)
    throw new Problem('Order exceeds the supported total.')
  return {
    shipping,
    lines,
    shippingCents,
    totalCents,
    currency: 'USD',
    payment: 'Cash on delivery',
  }
}
type Receipt = Awaited<ReturnType<typeof snapshot>>

export function quote(customer: string, body: Record<string, unknown>) {
  if (
    !Array.isArray(body?.lineIds) ||
    !body.lineIds.length ||
    body.lineIds.length > 100
  )
    throw new Problem('Choose 1 to 100 bag items.', 400)
  const ids = body.lineIds.map((id) => field(id))
  const shipping = delivery(body.shipping as Record<string, unknown>)
  return transaction(async (tx) => {
    await tx.checkoutQuote.deleteMany({
      where: { expiresAt: { lte: new Date() } },
    })
    const data = await snapshot(tx, customer, ids, shipping)
    const expiresAt = new Date(Date.now() + 15 * 60_000)
    const { id } = await tx.checkoutQuote.create({
      data: { customerId: customer, expiresAt, snapshot: data },
    })
    return { id, expiresAt, ...data }
  })
}

export const orderFields = {
  order_id: true,
  order_date: true,
  status: true,
  tracking: true,
  receipt: true,
} as const

export function place(customer: string, quoteId: string) {
  return transaction(async (tx) => {
    // A quote is single-use. Replaying its ID always returns the same receipt.
    const prior = await tx.order.findFirst({
      where: { customer_id: customer, quoteId },
      select: orderFields,
    })
    if (prior) return prior
    const quote = await tx.checkoutQuote.findFirst({
      where: { customerId: customer, id: quoteId },
    })
    if (!quote || quote.expiresAt <= new Date())
      throw new Problem('Quote expired. Review your order again.')
    const approved = quote.snapshot as Receipt
    const ids = approved.lines.map((line) => line.lineId)
    const current = await snapshot(tx, customer, ids, approved.shipping)
    if (!isDeepStrictEqual(current, approved))
      throw new Problem('Your order changed. Review the new total.')
    for (const line of current.lines) {
      const { productId, option, quantity } = line
      const product = await tx.product.updateMany({
        where: { id: productId, status: 'AVAILABLE', stock: { gte: quantity } },
        data: { stock: { decrement: quantity } },
      })
      if (!product.count) throw new Problem('Insufficient stock.')
      if (option) {
        const variant = await tx.variant.updateMany({
          where: { productId, option, stock: { gte: quantity } },
          data: { stock: { decrement: quantity } },
        })
        if (!variant.count)
          throw new Problem('Insufficient stock for this option.')
      }
    }
    const removed = await tx.cartItem.deleteMany({
      where: { item_id: { in: ids }, cart: { customer_id: customer } },
    })
    if (removed.count !== ids.length) throw new Problem('Your bag changed.')
    const order = await tx.order.create({
      data: {
        customer_id: customer,
        quoteId,
        order_date: new Date(),
        total_price: new Prisma.Decimal(current.totalCents).div(100),
        receipt: current,
        order_items: {
          create: current.lines.map((line) => ({
            product_id: line.productId,
            quantity: line.quantity,
          })),
        },
      },
      select: orderFields,
    })
    await tx.checkoutQuote.delete({ where: { id: quoteId } })
    return order
  })
}

export function transition(
  id: string,
  status: string,
  customer?: string,
  tracking?: string,
) {
  return transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: { order_id: id, ...(customer ? { customer_id: customer } : {}) },
    })
    if (!order?.receipt) throw new Problem('Order not found.', 404)
    if (order.status === status)
      return tx.order.findUnique({
        where: { order_id: id },
        select: orderFields,
      })
    const allowed: Record<string, string[]> = {
      PLACED: ['PACKING', 'CANCELLED'],
      PACKING: ['SHIPPED', 'CANCELLED'],
      SHIPPED: ['DELIVERED'],
    }
    if (
      !allowed[order.status]?.includes(status) ||
      (customer && (order.status !== 'PLACED' || status !== 'CANCELLED'))
    )
      throw new Problem('This order can no longer be changed that way.')
    if (status === 'CANCELLED') {
      for (const { productId, option, quantity } of (order.receipt as Receipt)
        .lines) {
        await tx.product.update({
          where: { id: productId },
          data: { stock: { increment: quantity } },
        })
        if (option)
          await tx.variant.update({
            where: { productId_option: { productId, option } },
            data: { stock: { increment: quantity } },
          })
      }
    }
    return tx.order.update({
      where: { order_id: id },
      data: {
        status,
        ...(status === 'SHIPPED' ? { tracking: field(tracking) } : {}),
      },
      select: orderFields,
    })
  })
}
