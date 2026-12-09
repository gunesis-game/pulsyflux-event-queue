import { OpenAPIHono } from '@hono/zod-openapi'
import { getSubscribeRoute } from '../routes.ts'
import { services } from '../../services.ts'
import type { ApiEnv } from '../../api-env.ts'

// GET /subscribe: the spec's subscribe, served by SubscribeHandler.
const app: OpenAPIHono<ApiEnv> = services.router(getSubscribeRoute)

export const subscribeHandler = app.openapi(getSubscribeRoute, (c) =>
  services.subscribe(c.env).handle(c),
)
