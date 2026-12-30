import { Router } from 'express'
import { Prisma } from '@prisma/client'
import { authenticateToken, requireAdmin } from '../middleware/auth'
import prisma from '../config/prisma'
import { endpoint, field } from '../commerce/http'
import { orderFields, place, quote, transition } from '../commerce/orders'

const router: Router = Router()
const list = (customer?: string) =>
  prisma.order.findMany({
    where: {
      receipt: { not: Prisma.DbNull },
      ...(customer ? { customer_id: customer } : {}),
    },
    orderBy: { order_date: 'desc' },
    select: orderFields,
  })
router.get(
  '/fulfillment',
  ...requireAdmin,
  endpoint(() => list()),
)
router.patch(
  '/fulfillment',
  ...requireAdmin,
  endpoint((_, { body }) =>
    transition(field(body?.id), field(body.status), undefined, body.tracking),
  ),
)
router.use(authenticateToken)
router.get(
  '/',
  endpoint((customer) => list(customer)),
)
router.post(
  '/quotes',
  endpoint((customer, { body }) => quote(customer, body)),
)
router.post(
  '/',
  endpoint((customer, { body }) => place(customer, field(body?.quoteId))),
)
router.patch(
  '/',
  endpoint((customer, { body }) =>
    transition(field(body?.id), 'CANCELLED', customer),
  ),
)
export default router
