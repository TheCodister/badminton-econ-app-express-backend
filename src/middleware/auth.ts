import prisma from '../config/prisma'
import { Request, Response, NextFunction } from 'express'
import jwt from 'jsonwebtoken'

export interface AuthRequest extends Request {
  userId?: string
}

export const authenticateToken = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  const authHeader = req.headers['authorization']
  const token = authHeader?.match(/^Bearer (\S+)$/i)?.[1]

  if (!token) {
    return res.status(401).json({ message: 'No token provided' })
  }

  const jwtSecret = process.env.JWT_SECRET
  if (!jwtSecret || jwtSecret.length < 32) {
    return res.status(503).json({ message: 'Sign-in service unavailable' })
  }

  jwt.verify(token, jwtSecret, { algorithms: ['HS256'] }, (err, decoded) => {
    if (err) {
      return res.status(401).json({ message: 'Invalid or expired token' })
    }

    if (
      !decoded ||
      typeof decoded !== 'object' ||
      typeof decoded.userId !== 'string' ||
      !decoded.userId.trim() ||
      typeof decoded.exp !== 'number'
    ) {
      return res.status(401).json({ message: 'Invalid session' })
    }
    req.userId = decoded.userId
    next()
  })
}

export const requireAdmin = [
  authenticateToken,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const user = await prisma.user.findUnique({
        where: { user_id: req.userId },
        select: { role: true },
      })
      if (user?.role !== 'ADMIN')
        return res
          .status(403)
          .json({ message: 'Administrator access is required' })
      next()
    } catch (error) {
      next(error)
    }
  },
]
