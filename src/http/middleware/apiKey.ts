import { timingSafeEqual } from 'node:crypto'
import type { RequestHandler } from 'express'
import { env } from '../../config/env.js'

export const requireApiKey: RequestHandler = (req, res, next) => {
  const provided = headerValue(req.header('x-api-key'))
  if (!sameSecret(provided, env.apiKey)) {
    res.status(401).json({ error: 'Missing or incorrect API key. Send it in the x-api-key header.' })
    return
  }
  next()
}

function headerValue(value: string | undefined): string {
  return value?.trim() ?? ''
}

function sameSecret(provided: string, expected: string): boolean {
  const left = Buffer.from(provided)
  const right = Buffer.from(expected)
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}
