import { OpenAPIHono } from '@hono/zod-openapi'
import { postChannelsRoute } from '../routes.ts'
import { services } from '../../services.ts'
import type { ApiEnv } from '../../api-env.ts'

// POST /channels: the spec's createChannel, served by CreateChannelHandler.
const app: OpenAPIHono<ApiEnv> = services.router(postChannelsRoute)

export const channelsHandler = app.openapi(postChannelsRoute, (c) =>
  services.channels(c.env).handle(c),
)
