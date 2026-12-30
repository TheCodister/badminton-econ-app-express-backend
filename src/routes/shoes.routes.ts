import { requireAdmin } from '../middleware/auth'
import { catalogProduct, dollars } from '../commerce/catalog'
import { Brand, Prisma } from '@prisma/client'
import express, { Request, Response, Router } from 'express'
import prisma from '../config/prisma'

const router: Router = express.Router()

function availableSizes(
  product: {
    stock: number
    status: string
    variants?: { option: string; stock: number }[]
  },
  listed: Prisma.JsonValue,
) {
  if (!product.variants)
    return Array.isArray(listed)
      ? listed.filter((size): size is string => typeof size === 'string')
      : []
  return product.stock > 0 && product.status === 'AVAILABLE'
    ? product.variants.filter((v) => v.stock > 0).map((v) => v.option)
    : []
}

// Create shoe
router.post('/', ...requireAdmin, async (req: Request, res: Response) => {
  try {
    const { shoes, ...productData } = req.body

    const created = await prisma.product.create({
      data: {
        ...productData,
        shoes: {
          create: {
            ...shoes,
          },
        },
      },
    })

    return res.status(201).json(created)
  } catch (error) {
    console.error('Create shoe error:', error)
    return res.status(500).json({ message: 'Internal server error' })
  }
})

// Bulk create shoes
router.post('/bulk', ...requireAdmin, async (req: Request, res: Response) => {
  try {
    const data = req.body

    if (!Array.isArray(data)) {
      return res.status(400).json({ message: 'Expected an array of shoes' })
    }

    const created = await prisma.$transaction(
      data.map((entry: any) =>
        prisma.shoes.create({
          data: {
            color: entry.shoes.color,
            size: entry.shoes.size,
            available_size: entry.shoes.available_size,
            technology: entry.shoes.technology,
            product: {
              create: {
                image_url: entry.image_url,
                product_name: entry.product_name,
                brand: entry.brand,
                price: entry.price,
                description: entry.description,
                status: entry.status,
                sales: entry.sales,
                stock: entry.stock,
                available_location: entry.available_location,
              },
            },
          },
        }),
      ),
    )

    return res.status(201).json(created)
  } catch (error) {
    console.error('Bulk create shoes error:', error)
    return res.status(500).json({ message: 'Internal server error' })
  }
})

// Get all shoes with filters (specific route must come before parameterized route)
router.get('/', async (req: Request, res: Response) => {
  try {
    const filters = req.query
    const where: Prisma.ShoesWhereInput = {}

    if (filters.brand) {
      const brands = (filters.brand as string)
        .toUpperCase()
        .split(',') as Brand[]
      where.product = {
        brand: { in: brands },
      }
    }

    // Parse size filters
    const requestedAvailableSizes = filters.available_size
      ? (filters.available_size as string).split(',').map((s) => s.trim())
      : null
    const requestedSizes = filters.size
      ? (filters.size as string).split(',').map((s) => s.trim())
      : null

    const orderBy: Prisma.ShoesOrderByWithRelationInput[] = []
    if (filters.price) {
      orderBy.push({
        product: {
          price:
            (filters.price as string).toLowerCase() === 'asc' ? 'asc' : 'desc',
        },
      })
    }

    // Fetch all shoes matching brand filter first
    let allShoes = await prisma.shoes.findMany({
      where,
      orderBy,
      include: { product: catalogProduct },
    })

    if (requestedAvailableSizes?.length) {
      allShoes = allShoes.filter(({ product, available_size }) =>
        availableSizes(product, available_size).some((size) =>
          requestedAvailableSizes.includes(size),
        ),
      )
    }
    if (requestedSizes && requestedSizes.length > 0) {
      allShoes = allShoes.filter((shoe) => {
        const sizes = Array.isArray(shoe.size)
          ? shoe.size
          : typeof shoe.size === 'string'
            ? JSON.parse(shoe.size)
            : []
        return requestedSizes.some((size) => sizes.includes(size))
      })
    }

    // Apply pagination after filtering
    const take = filters.limit
      ? parseInt(filters.limit as string, 10)
      : undefined
    const page = filters.page ? parseInt(filters.page as string, 10) : 1
    const skip = take ? (page - 1) * take : undefined

    const totalCount = allShoes.length
    const shoes = take ? allShoes.slice(skip, skip! + take) : allShoes

    return res.json({
      total: totalCount,
      data: shoes.map((s) => ({
        ...s,
        available_size: availableSizes(s.product, s.available_size),
        product: {
          ...s.product,
          price: dollars(s.product.price),
        },
      })),
    })
  } catch (error) {
    console.error('Get shoes error:', error)
    return res.status(500).json({ message: 'Internal server error' })
  }
})

// Get shoe by ID (parameterized route must come after specific routes)
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params

    const shoe = await prisma.shoes.findUnique({
      where: { id },
      include: { product: catalogProduct },
    })

    if (!shoe) {
      return res.status(404).json({ message: 'Shoe not found' })
    }

    return res.json({
      ...shoe,
      available_size: availableSizes(shoe.product, shoe.available_size),
      product: {
        ...shoe.product,
        price: dollars(shoe.product.price),
      },
    })
  } catch (error) {
    console.error('Get shoe by ID error:', error)
    return res.status(500).json({ message: 'Internal server error' })
  }
})

export default router
