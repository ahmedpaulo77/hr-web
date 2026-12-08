import type { FastifyReply, FastifyRequest } from 'fastify'
import type { AuthContext, JwtPayload } from '../auth/types.js'

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext
  }

  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: JwtPayload
    user: JwtPayload
  }
}
