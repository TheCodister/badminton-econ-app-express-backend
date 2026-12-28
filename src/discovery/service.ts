import { isDeepStrictEqual } from 'node:util'
import { Prisma } from '@prisma/client'
import { PrismaClient } from '@prisma/client'
import { fetchYonexFeed, Listing, parseYonexFeed } from './yonex'

export class DiscoveryConflict extends Error {}

export class DiscoveryService {
  constructor(private readonly prisma: PrismaClient) {}

  async scan() {
    const startedAt = new Date()
    try {
      const { listings, rejected } = parseYonexFeed(await fetchYonexFeed())
      return await this.prisma.$transaction(
        async (db) => {
          const [lock] = await db.$queryRaw<{ acquired: boolean }[]>`
          SELECT pg_try_advisory_xact_lock(270612271) AS acquired
        `
          if (!lock.acquired)
            throw new DiscoveryConflict('Another scan is running')
          const existing = await db.discoveryListing.findMany({
            select: {
              id: true,
              snapshot: true,
              publication: true,
              lastSeenAt: true,
            },
          })
          const byId = new Map(existing.map((row) => [row.id, row]))
          const skuOwners = new Map<string, Set<string>>()
          for (const row of existing) {
            for (const state of [row.snapshot, row.publication]) {
              const listing = state as Listing | null
              for (const { sku } of listing?.variants ?? []) {
                const owners = skuOwners.get(sku) ?? new Set<string>()
                owners.add(row.id)
                skuOwners.set(sku, owners)
              }
            }
          }
          let created = 0
          let changed = 0
          let conflicts = 0
          for (const listing of listings) {
            const conflict = listing.variants.some(({ sku }) =>
              [...(skuOwners.get(sku) ?? [])].some(
                (owner) => owner !== listing.id,
              ),
            )
            if (conflict) {
              conflicts++
              continue
            }
            const current = byId.get(listing.id)
            const snapshot = JSON.parse(
              JSON.stringify(listing),
            ) as Prisma.InputJsonObject
            if (!current) {
              await db.discoveryListing.create({
                data: { id: listing.id, snapshot },
              })
              created++
            } else if (current.lastSeenAt <= startedAt) {
              const materialChange = !isDeepStrictEqual(
                current.snapshot,
                snapshot,
              )
              await db.discoveryListing.update({
                where: { id: current.id },
                data: {
                  lastSeenAt: startedAt,
                  ...(materialChange && {
                    snapshot,
                    revision: { increment: 1 },
                    reviewedAt: null,
                    reviewedBy: null,
                  }),
                },
              })
              if (materialChange) changed++
            }
          }
          return db.discoveryRun.create({
            data: {
              startedAt,
              created,
              changed,
              rejected: rejected + conflicts,
            },
          })
        },
        { timeout: 20_000 },
      )
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Discovery failed'
      console.error(message)
      await this.prisma.discoveryRun.create({
        data: { startedAt, error: message.slice(0, 300) },
      })
      throw error
    }
  }

  async dashboard() {
    const [tracked, pending, published, runs] = await Promise.all([
      this.prisma.discoveryListing.count(),
      this.prisma.discoveryListing.count({ where: { reviewedAt: null } }),
      this.prisma.discoveryListing.count({
        where: { publishedAt: { not: null } },
      }),
      this.prisma.discoveryRun.findMany({
        take: 10,
        orderBy: { id: 'desc' },
        select: {
          id: true,
          finishedAt: true,
          created: true,
          changed: true,
          rejected: true,
          error: true,
        },
      }),
    ])
    return {
      tracked,
      pending,
      published,
      runs: runs.map(({ error, ...run }) => ({
        ...run,
        failed: Boolean(error),
      })),
    }
  }

  async queue() {
    const [listings, lastRun] = await Promise.all([
      this.prisma.discoveryListing.findMany({
        where: { OR: [{ reviewedAt: null }, { publishedAt: { not: null } }] },
        orderBy: [
          { reviewedAt: { sort: 'asc', nulls: 'first' } },
          { lastSeenAt: 'desc' },
          { id: 'asc' },
        ],
        take: 100,
      }),
      this.prisma.discoveryRun.findFirst({ orderBy: { id: 'desc' } }),
    ])
    return { listings, lastRun }
  }

  async review(
    id: string,
    revision: number,
    action: 'publish' | 'ignore' | 'unpublish',
    reviewer: string,
  ) {
    return this.prisma.$transaction(async (db) => {
      const current = await db.discoveryListing.findUnique({ where: { id } })
      if (!current || current.revision !== revision)
        throw new DiscoveryConflict('Reload the listing before reviewing it')
      const now = new Date()
      const publication =
        action === 'publish'
          ? {
              publication: current.snapshot as Prisma.InputJsonObject,
              publishedAt: current.publishedAt ?? now,
            }
          : action === 'unpublish'
            ? { publication: Prisma.DbNull, publishedAt: null }
            : {}
      const result = await db.discoveryListing.updateMany({
        where: { id, revision },
        data: {
          ...publication,
          revision: { increment: 1 },
          reviewedAt: now,
          reviewedBy: reviewer,
        },
      })
      if (result.count !== 1)
        throw new DiscoveryConflict('Reload the listing before reviewing it')
    })
  }

  async published() {
    const rows = await this.prisma.discoveryListing.findMany({
      where: { publishedAt: { not: null } },
      orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
      take: 8,
      select: { publication: true, publishedAt: true },
    })
    return rows.map(({ publication, publishedAt }) => ({
      listing: publication,
      publishedAt,
    }))
  }
}
