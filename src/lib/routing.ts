import type { AppView } from '../types';

export type AuthMode = 'login' | 'register';

export type AppRoute =
  | { screen: 'app' }
  | { screen: 'auth'; mode: AuthMode };

export interface AuthHistoryState {
  fromBoard?: boolean;
}

export interface ResolveScreenInput {
  route: AppRoute;
  isAuthenticated: boolean;
  memberCount: number;
  guestDismissedOnboarding: boolean;
}

export interface ResolvedScreen {
  screen: 'app' | 'auth';
  authMode: AuthMode;
  isFirstSetup: boolean;
  canBrowseBoard: boolean;
  canonicalPath: '/' | '/login' | '/join';
}

export type AuthReturnAction = 'none' | 'back-to-board' | 'browse-board';

function normalizePathname(rawPathname: string): string {
  const withoutQueryOrHash = rawPathname.split(/[?#]/, 1)[0] ?? '';
  const trimmed = withoutQueryOrHash.trim().toLowerCase();
  if (!trimmed || trimmed === '/') return '/';
  const leading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const stripped = leading.replace(/\/+$/, '');
  return stripped || '/';
}

export function parseAppRoute(pathname: string): AppRoute {
  const normalized = normalizePathname(pathname);
  if (normalized === '/login') {
    return { screen: 'auth', mode: 'login' };
  }
  if (normalized === '/join') {
    return { screen: 'auth', mode: 'register' };
  }
  return { screen: 'app' };
}

export function authModeToPath(mode: AuthMode): '/login' | '/join' {
  return mode === 'login' ? '/login' : '/join';
}

export function routeToPath(route: AppRoute): '/' | '/login' | '/join' {
  if (route.screen === 'auth') {
    return authModeToPath(route.mode);
  }
  return '/';
}

export function readFromBoardHistoryState(state: unknown): boolean {
  if (!state || typeof state !== 'object') return false;
  return (state as AuthHistoryState).fromBoard === true;
}

export function resolveScreen(input: ResolveScreenInput): ResolvedScreen {
  if (input.isAuthenticated) {
    return {
      screen: 'app',
      authMode: 'login',
      isFirstSetup: false,
      canBrowseBoard: true,
      canonicalPath: '/',
    };
  }

  if (input.memberCount <= 0) {
    return {
      screen: 'auth',
      authMode: 'register',
      isFirstSetup: true,
      canBrowseBoard: false,
      canonicalPath: '/join',
    };
  }

  if (input.route.screen === 'auth') {
    return {
      screen: 'auth',
      authMode: input.route.mode,
      isFirstSetup: false,
      canBrowseBoard: true,
      canonicalPath: authModeToPath(input.route.mode),
    };
  }

  if (!input.guestDismissedOnboarding) {
    return {
      screen: 'auth',
      authMode: 'register',
      isFirstSetup: false,
      canBrowseBoard: true,
      canonicalPath: '/join',
    };
  }

  return {
    screen: 'app',
    authMode: 'login',
    isFirstSetup: false,
    canBrowseBoard: true,
    canonicalPath: '/',
  };
}

export function getAuthReturnAction(
  resolved: Pick<ResolvedScreen, 'canBrowseBoard'>,
  cameFromBoard: boolean,
): AuthReturnAction {
  if (!resolved.canBrowseBoard) return 'none';
  return cameFromBoard ? 'back-to-board' : 'browse-board';
}

export function shouldRedirectViewToAuth(view: AppView, isAuthenticated: boolean): boolean {
  return view === 'account' && !isAuthenticated;
}

export function getDocumentTitle(clubName: string, resolved: ResolvedScreen): string {
  if (resolved.screen === 'app') {
    return `${clubName} — Office Daily Board`;
  }
  if (resolved.isFirstSetup) {
    return `Set up ${clubName}`;
  }
  return resolved.authMode === 'login' ? `Sign In — ${clubName}` : `Join ${clubName}`;
}
