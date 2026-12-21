import type { Express } from 'express';
import { authRoutes } from './auth.routes.js';
import { createAuthService, type AuthServiceDeps } from './auth.service.js';
import { Sessions, userTokenStore, type SessionDenylist } from './sessions.js';

export type { SessionDenylist } from './sessions.js';
export type { AuthSettings } from './settings.js';

export type AuthModuleDeps = Omit<AuthServiceDeps, 'sessions'> & { denylist: SessionDenylist };

export function createAuthModule(deps: AuthModuleDeps) {
  const sessions = new Sessions(
    userTokenStore(deps.db),
    deps.denylist,
    deps.settings.refreshTokenTtlDays,
    deps.logger,
  );
  return { auth: createAuthService({ ...deps, sessions }), sessions };
}

export function mountAuthModule(app: Express, deps: AuthModuleDeps) {
  const { auth } = createAuthModule(deps);
  app.use(authRoutes(auth, { cookieSecure: deps.settings.cookieSecure }));
}
