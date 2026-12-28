import cors from 'cors'
import 'dotenv/config'
import express, { Express } from 'express'
import discoveryRoutes from './routes/discovery.routes'
import authRoutes from './routes/auth.routes'
import cartRoutes from './routes/cart.routes'
import productsRoutes from './routes/products.routes'
import racketsRoutes from './routes/rackets.routes'
import shoesRoutes from './routes/shoes.routes'
import shuttlecocksRoutes from './routes/shuttlecocks.routes'

const app: Express = express()
const PORT = process.env.PORT || 3001

// Middleware
app.use(
  cors({
    origin: [
      'http://localhost:3000',
      ...(process.env.STOREFRONT_ORIGINS ?? '')
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
      'https://badminton-econ-app.vercel.app',
      'https://badminton-econ-app-nkv4.vercel.app',
    ],
    credentials: true,
  }),
)

app.use(express.json())
app.use(express.urlencoded({ extended: true }))

// Routes
app.use('/auth', authRoutes)
app.use('/discovery', discoveryRoutes)
app.use('/products', productsRoutes)
app.use('/rackets', racketsRoutes)
app.use('/shuttlecocks', shuttlecocksRoutes)
app.use('/shoes', shoesRoutes)
app.use('/shoppingcart', cartRoutes)

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', message: 'Server is running' })
})

// Start server only if not in serverless environment (Vercel)
if (process.env.VERCEL !== '1') {
  app.listen(Number(PORT), process.env.HOST || '127.0.0.1', () => {
    console.log(`🚀 Server is running on port ${PORT}`)
  })
}

export default app
