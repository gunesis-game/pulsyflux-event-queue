import { OpenAPIHono } from '@hono/zod-openapi'
import { getLimitsRoute } from '../routes.ts'
import { services } from '../../services.ts'
import type { ApiEnv } from '../../api-env.ts'

// GET /limits: the spec's getLimits, served by LimitsHandler.
const app: OpenAPIHono<ApiEnv> = services.router(getLimitsRoute)

export const limitsHandler = app.openapi(getLimitsRoute, (c) => services.limits().handle(c))
