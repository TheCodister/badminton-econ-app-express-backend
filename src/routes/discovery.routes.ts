import { timingSafeEqual } from 'node:crypto'
import { Router, RequestHandler } from 'express'
import prisma from '../config/prisma'
import { authenticateToken, AuthRequest } from '../middleware/auth'
import { DiscoveryConflict, DiscoveryService } from '../discovery/service'

const router: Router = Router()
const discovery = new DiscoveryService(prisma)

function handler(fn: RequestHandler): RequestHandler {
  return async (req, res, next) => {
    try {
      await fn(req, res, next)
    } catch (error) {
      if (error instanceof DiscoveryConflict) {
        res.status(409).json({ message: error.message })
        return
      }
      console.error('Discovery request failed', error)
      res.status(500).json({ message: 'Catalog service unavailable' })
    }
  }
}

const requireAdmin = [
  handler((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store')
    if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
      res.status(503).json({ message: 'Catalog review is unavailable' })
      return
    }
    next()
  }),
  authenticateToken,
  handler(async (req: AuthRequest, res, next) => {
    const user =
      typeof req.userId === 'string' &&
      (await prisma.user.findUnique({
        where: { user_id: req.userId },
        select: { role: true },
      }))
    if (!user || user.role !== 'ADMIN') {
      res.status(403).json({ message: 'Administrator access is required' })
      return
    }
    next()
  }),
]

router.get(
  '/published',
  handler(async (_req, res) => {
    res.json(await discovery.published())
  }),
)

router.get(
  '/dashboard',
  ...requireAdmin,
  handler(async (_req, res) => {
    res.json(await discovery.dashboard())
  }),
)

router.post(
  '/dashboard/scan',
  ...requireAdmin,
  handler(async (_req, res) => {
    const { created, changed, rejected } = await discovery.scan()
    res.json({ created, changed, rejected })
  }),
)

router.get(
  '/review',
  ...requireAdmin,
  handler(async (_req, res) => {
    res.json(await discovery.queue())
  }),
)

router.patch(
  '/review/:id',
  ...requireAdmin,
  handler(async (req: AuthRequest, res) => {
    const { revision, action } = req.body ?? {}
    if (
      !Number.isSafeInteger(revision) ||
      revision < 1 ||
      (action !== 'publish' && action !== 'ignore' && action !== 'unpublish')
    ) {
      res.status(400).json({ message: 'Enter a valid revision and action' })
      return
    }
    await discovery.review(
      req.params.id as string,
      revision,
      action,
      req.userId,
    )
    res.status(204).end()
  }),
)

router.post(
  '/scan',
  handler(async (req, res) => {
    const secret = process.env.CATALOG_SCAN_SECRET
    const supplied = Buffer.from(req.get('Authorization') ?? '')
    const expected = Buffer.from(`Bearer ${secret ?? ''}`)
    if (
      !secret ||
      secret.length < 32 ||
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    ) {
      res.status(401).json({ message: 'Invalid scan credential' })
      return
    }
    res.json(await discovery.scan())
  }),
)

export default router
