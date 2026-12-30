import { Prisma } from '@prisma/client'
import { RequestHandler } from 'express'
import prisma from '../config/prisma'
import { AuthRequest } from '../middleware/auth'

export class Problem extends Error {
  constructor(
    message: string,
    readonly status = 409,
  ) {
    super(message)
  }
}
export function field(value: unknown, max = 128) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    throw new Problem('Check the required fields.', 400)
  return value.trim()
}

export function endpoint(
  run: (customer: string, req: AuthRequest) => Promise<unknown>,
): RequestHandler {
  return async (req: AuthRequest, res) => {
    res.setHeader('Cache-Control', 'private, no-store')
    try {
      if (!req.userId) throw new Problem('Please sign in again.', 401)
      res.json(await run(req.userId, req))
    } catch (error) {
      if (error instanceof Problem) {
        res.status(error.status).json({ message: error.message })
        return
      }
      console.error(
        'Commerce operation failed',
        error instanceof Prisma.PrismaClientKnownRequestError
          ? error.code
          : 'unexpected error',
      )
      res.status(500).json({ message: 'Could not complete this request.' })
    }
  }
}

export async function transaction<T>(
  run: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(run, { isolationLevel: 'Serializable' })
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        !['P2034', 'P2002'].includes(error.code)
      )
        throw error
      if (attempt >= 3) throw new Problem('Your bag changed. Please try again.')
    }
  }
}
