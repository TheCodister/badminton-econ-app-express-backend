const assert = require('node:assert/strict')
const { test } = require('node:test')
const { randomUUID } = require('node:crypto')
const jwt = require('jsonwebtoken')
const url = new URL(process.env.DATABASE_URL)
assert.ok(
  ['127.0.0.1', 'localhost'].includes(url.hostname) &&
    url.pathname.endsWith('_test'),
  'Use an isolated local *_test database',
)
process.env.VERCEL = '1'
process.env.JWT_SECRET = randomUUID()
process.env.COD_SHIPPING_CENTS = '350'
const app = require('../dist/server').default
const db = require('../dist/config/prisma').default

test('authenticated bag, quote, purchase, replay, last unit race and fulfillment', async (t) => {
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const base = 'http://127.0.0.1:' + server.address().port
  t.after(async () => {
    server.close()
    await db.$disconnect()
  })
  const users = await Promise.all(
    ['CUSTOMER', 'CUSTOMER', 'ADMIN'].map((role) =>
      db.user.create({
        data: {
          mail: randomUUID() + '@test.local',
          username: 'Tester',
          phone_number: '12345678',
          password: 'disabled',
          role,
        },
      }),
    ),
  )
  const [a, b, staff] = users.map((u) =>
    jwt.sign({ userId: u.user_id }, process.env.JWT_SECRET, {
      expiresIn: '1h',
    }),
  )
  async function request(token, path, method = 'GET', body, expected = 200) {
    const response = await fetch(base + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + token,
      },
      body: JSON.stringify(body),
    })
    const data = await response.text()
    if (expected) assert.equal(response.status, expected, path + ' ' + data)
    return {
      status: response.status,
      ...(data.startsWith('<') ? {} : { data: JSON.parse(data) }),
    }
  }
  const create = (stock) =>
    db.product.create({
      data: {
        product_name: 'Test gear',
        status: 'AVAILABLE',
        stock,
        price: 240000,
        description: 'test',
        image_url: '',
        brand: 'YONEX',
        available_location: [],
      },
    })
  const product = await create(1),
    spare = await create(5)
  await db.variant.create({
    data: { productId: product.id, option: 'EU 40', stock: 1 },
  })
  const shoes = await create(4)
  await db.shoes.create({
    data: {
      id: shoes.id,
      color: [],
      size: ['EU 40', 'EU 42'],
      available_size: [],
      technology: [],
    },
  })
  const counts = {
    id: shoes.id,
    before: { stock: 4, variants: [] },
    variants: [
      { option: 'EU 40', stock: 0 },
      { option: 'EU 42', stock: 3 },
    ],
  }
  await request(a, '/inventory', 'PATCH', counts, 403)
  assert.equal(
    (await request(staff, '/inventory', 'PATCH', counts)).data.stock,
    3,
  )
  await request(staff, '/inventory', 'PATCH', counts, 409)
  assert.deepEqual(
    (await request(a, '/shoes/' + shoes.id)).data.available_size,
    ['EU 42'],
  )
  const add = (token, productId, option = '', expected = 200) =>
    request(token, '/shoppingcart', 'POST', { productId, option }, expected)
  await request('', '/shoppingcart', 'GET', undefined, 401)
  await request(
    jwt.sign({}, process.env.JWT_SECRET, { expiresIn: 60 }),
    '/shoppingcart',
    'GET',
    undefined,
    401,
  )
  await request(
    jwt.sign({ userId: users[0].user_id }, process.env.JWT_SECRET, {
      expiresIn: -1,
    }),
    '/shoppingcart',
    'GET',
    undefined,
    401,
  )
  await request(a, '/shoppingcart/' + users[1].user_id, 'GET', undefined, 404)
  await request(a, '/orders/fulfillment', 'GET', undefined, 403)
  await request(a, '/shoes', 'POST', {}, 403)
  await add(a, product.id, '', 409)
  const first = (await add(a, product.id, 'EU 40')).data.item_id
  const second = (await add(b, product.id, 'EU 40')).data.item_id
  const other = (await add(a, spare.id)).data.item_id
  await request(b, '/shoppingcart', 'DELETE', { lineId: first }, 404)
  await request(
    b,
    '/shoppingcart',
    'PATCH',
    { lineId: first, quantity: 1 },
    404,
  )
  await request(
    a,
    '/shoppingcart',
    'PATCH',
    { lineId: first, quantity: -1 },
    400,
  )
  await request(
    a,
    '/shoppingcart',
    'PATCH',
    { lineId: first, quantity: 2 },
    409,
  )
  const shipping = {
    name: 'Tester',
    email: 'test@example.com',
    phone: '123456789',
    address: '12 Example Road',
  }
  const quote = (token, lineId, expected) =>
    request(
      token,
      '/orders/quotes',
      'POST',
      { shipping, lineIds: [lineId] },
      expected,
    )
  const place = (token, quoteId, expected) =>
    request(token, '/orders', 'POST', { quoteId, totalCents: 1 }, expected)
  await quote(a, second, 409)
  const stale = (await quote(a, other)).data
  await db.product.update({ where: { id: spare.id }, data: { price: 480000 } })
  await place(a, stale.id, 409)
  const expired = (await quote(a, other)).data
  await db.checkoutQuote.update({
    where: { id: expired.id },
    data: { expiresAt: new Date(0) },
  })
  await place(a, expired.id, 409)
  const qa = (await quote(a, first)).data,
    qb = (await quote(b, second)).data
  assert.equal(qa.totalCents, 1350)
  await place(b, qa.id, 409)
  const results = await Promise.all([place(a, qa.id, 0), place(b, qb.id, 0)])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
  const i = results.findIndex((r) => r.status === 200)
  const winner = [a, b][i],
    loser = [b, a][i],
    id = results[i].data.order_id
  assert.equal((await place(winner, [qa, qb][i].id)).data.order_id, id)
  assert.equal((await request(loser, '/orders')).data.length, 0)
  assert.equal(
    (await request(winner, '/orders')).data[0].receipt.totalCents,
    1350,
  )
  assert.ok(
    (await request(a, '/shoppingcart')).data.cart_items.some(
      (x) => x.item_id === other,
    ),
  )
  assert.ok(
    (await request(loser, '/shoppingcart')).data.cart_items.some(
      (x) => x.product.id === product.id,
    ),
  )
  await request(loser, '/orders', 'PATCH', { id }, 404)
  await Promise.all(
    [1, 2].map(() => request(winner, '/orders', 'PATCH', { id })),
  )
  assert.equal(
    (await db.product.findUnique({ where: { id: product.id } })).stock,
    1,
  )
  assert.equal(
    (await db.variant.findFirst({ where: { productId: product.id } })).stock,
    1,
  )
  const same = (await quote(a, other)).data
  const both = await Promise.all([place(a, same.id), place(a, same.id)])
  assert.equal(both[0].data.order_id, both[1].data.order_id)
  const orderId = both[0].data.order_id
  const advance = (status, expected) =>
    request(
      staff,
      '/orders/fulfillment',
      'PATCH',
      { id: orderId, status, tracking: 'ABC123' },
      expected,
    )
  await advance('SHIPPED', 409)
  await advance('PACKING')
  await request(a, '/orders', 'PATCH', { id: orderId }, 409)
  await advance('SHIPPED')
  await advance('DELIVERED')
  await advance('CANCELLED', 409)
  assert.equal((await request(a, '/orders')).data[0].tracking, 'ABC123')
})
