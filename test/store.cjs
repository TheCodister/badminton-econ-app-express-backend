const { PrismaClient } = require('@prisma/client')
const db = new PrismaClient()
const bcrypt = require('bcryptjs')
async function main() {
  const password = process.env.BMB_TEST_PASSWORD
  if (!password) throw new Error('Set BMB_TEST_PASSWORD for the test accounts')
  const url = new URL(process.env.DATABASE_URL)
  if (
    !['127.0.0.1', 'localhost'].includes(url.hostname) ||
    !url.pathname.endsWith('_test')
  )
    throw new Error('Use a disposable local *_test database')
  await db.user.upsert({
    where: { mail: 'staff@example.test' },
    update: {},
    create: {
      username: 'Test Staff',
      password: await bcrypt.hash(password, 10),
      mail: 'staff@example.test',
      phone_number: '12345678',
      role: 'ADMIN',
    },
  })

  await db.user.upsert({
    where: { mail: 'buyer@example.test' },
    update: {},
    create: {
      username: 'Test Buyer',
      password: await bcrypt.hash(password, 10),
      mail: 'buyer@example.test',
      phone_number: '12345678',
      role: 'CUSTOMER',
    },
  })
  await db.product.upsert({
    where: { id: 'test-shoe' },
    update: {},
    create: {
      id: 'test-shoe',
      product_name: 'Court Test Shoe',
      brand: 'YONEX',
      price: 2400000,
      stock: 6,
      status: 'AVAILABLE',
      description: 'Court testing',
      image_url: '',
      available_location: [],
      shoes: {
        create: {
          available_size: [],
          color: ['Black'],
          size: ['EU 40', 'EU 42'],
          technology: [],
        },
      },
      variants: {
        create: [
          { option: 'EU 40', stock: 0 },
          { option: 'EU 42', stock: 6 },
        ],
      },
    },
  })
  await db.$disconnect()
  process.env.JWT_SECRET = require('node:crypto').randomUUID()
  process.env.PORT = '3317'
  process.env.STOREFRONT_ORIGINS = 'http://127.0.0.1:3198'
  process.env.COD_SHIPPING_CENTS = '350'
  process.env.HOST = '127.0.0.1'
  require('../dist/server')
}
main()
