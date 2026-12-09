import { OpenAPIHono } from '@hono/zod-openapi'
import { postPublishRoute } from '../routes.ts'
import { services } from '../../services.ts'
import type { ApiEnv } from '../../api-env.ts'

// POST /publish: the spec's publish, served by PublishHandler.
const app: OpenAPIHono<ApiEnv> = services.router(postPublishRoute)

export const publishHandler = app.openapi(postPublishRoute, (c) =>
  services.publish(c.env).handle(c),
)
