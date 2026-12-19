import fs from 'node:fs'
import path from 'node:path'
import { Router } from 'express'

export const dashboardRouter = Router()

const dashboardPath = path.resolve('public', 'dashboard.html')

dashboardRouter.get('/', (_req, res) => {
  res.type('html').send(fs.readFileSync(dashboardPath))
})
