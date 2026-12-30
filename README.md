# Backend Express.js

Express.js backend for the badminton e-commerce application, migrated from NestJS.

## Features

- Express.js with TypeScript
- Prisma ORM for database management
- JWT authentication
- RESTful API endpoints
- CORS enabled for frontend integration

## Project Setup

```bash
# Install dependencies
pnpm install

# Generate Prisma client
npx prisma generate

# Run database migrations
npx prisma migrate deploy
```

## Environment Variables

Create a `.env` file in the root directory:

```env
DATABASE_URL="your_postgresql_connection_string"
JWT_SECRET="your_jwt_secret_key"
PORT=3001
```

## Development

```bash
# Start development server with hot reload
pnpm run start:dev

# Build for production
pnpm run build

# Start production server
pnpm run start:prod
```

## API Endpoints

### Authentication
- `POST /auth/login` - User login
- `POST /auth/register` - User registration
- `GET /auth/verify` - Verify JWT token

### Products
- `GET /products` - Get all products (with optional search query)

### Rackets
- `GET /rackets` - Get all rackets (with filters)
- `GET /rackets/:id` - Get racket by ID
- `POST /rackets` - Create a new racket
- `POST /rackets/bulk` - Bulk create rackets

### Bag and orders

Use a bearer token from email sign-in. The server reads the customer from
that token. Admin access is required for product creation and bulk imports.

| Route | Action |
| --- | --- |
| GET /shoppingcart | Read your bag |
| POST /shoppingcart | Add `productId`, optional `option` and `quantity` |
| PATCH /shoppingcart | Set `quantity` by `lineId` |
| DELETE /shoppingcart | Remove `lineId` |
| POST /orders/quotes | Submit `lineIds` and `shipping` with name, email, phone and address |
| POST /orders | Place or retry an order with `quoteId` |
| GET /orders | List personal receipts |
| PATCH /orders | Cancel a placed order by `id` |
| GET or PATCH /orders/fulfillment | Staff list orders or submit `id`, `status` and shipping `tracking` |
| PATCH /inventory | Staff send product `id`, previous counts in `before`, and new `stock` or `variants` |

For local browsing before migration, set `CATALOG_ONLY=1`. This skips variant
queries and disables bag, order and inventory routes. It does not disable
registration or admin catalog imports. Remove the flag after migration.

Set `JWT_SECRET` to at least 32 characters. Leave `COD_SHIPPING_CENTS` blank
to keep checkout closed. Set a whole number of USD cents to enable cash
orders. Apply migrations before starting the new API and deploy the matching
storefront. Existing shoes need counted stock by size.

Run `node --test test/commerce.cjs` after building against a disposable
local database ending in `_test`. This writes sample accounts and orders.

## Database

This project uses Prisma ORM with PostgreSQL. The schema is defined in `prisma/schema.prisma`.

## License

UNLICENSED

