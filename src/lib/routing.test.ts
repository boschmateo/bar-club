import { describe, expect, it } from 'vitest';
import {
  authModeToPath,
  getAuthReturnAction,
  getDocumentTitle,
  parseAppRoute,
  readFromBoardHistoryState,
  resolveScreen,
  routeToPath,
  shouldRedirectViewToAuth,
} from './routing';

describe('app route path parsing & formatting', () => {
  it('parses /login, /join, and / with trailing slashes, casing, and query strings', () => {
    expect(parseAppRoute('/login')).toEqual({ screen: 'auth', mode: 'login' });
    expect(parseAppRoute('/LOGIN/')).toEqual({ screen: 'auth', mode: 'login' });
    expect(parseAppRoute('/login?next=board')).toEqual({ screen: 'auth', mode: 'login' });

    expect(parseAppRoute('/join')).toEqual({ screen: 'auth', mode: 'register' });
    expect(parseAppRoute('/Join///')).toEqual({ screen: 'auth', mode: 'register' });
    expect(parseAppRoute('/join#step1')).toEqual({ screen: 'auth', mode: 'register' });

    expect(parseAppRoute('/')).toEqual({ screen: 'app' });
    expect(parseAppRoute('')).toEqual({ screen: 'app' });
    expect(parseAppRoute('/unknown/path')).toEqual({ screen: 'app' });
  });

  it('converts routes and auth modes back to canonical paths', () => {
    expect(authModeToPath('login')).toBe('/login');
    expect(authModeToPath('register')).toBe('/join');

    expect(routeToPath({ screen: 'app' })).toBe('/');
    expect(routeToPath({ screen: 'auth', mode: 'login' })).toBe('/login');
    expect(routeToPath({ screen: 'auth', mode: 'register' })).toBe('/join');
  });

  it('safely extracts fromBoard flag from arbitrary history state values', () => {
    expect(readFromBoardHistoryState({ fromBoard: true })).toBe(true);
    expect(readFromBoardHistoryState({ fromBoard: false })).toBe(false);
    expect(readFromBoardHistoryState({})).toBe(false);
    expect(readFromBoardHistoryState(null)).toBe(false);
    expect(readFromBoardHistoryState(undefined)).toBe(false);
    expect(readFromBoardHistoryState('fromBoard')).toBe(false);
  });
});

describe('dedicated auth screen resolution', () => {
  it('forces first-user admin setup on the dedicated Auth screen when memberCount is 0', () => {
    for (const route of [
      { screen: 'app' } as const,
      { screen: 'auth', mode: 'login' } as const,
      { screen: 'auth', mode: 'register' } as const,
    ]) {
      const resolved = resolveScreen({
        route,
        isAuthenticated: false,
        memberCount: 0,
        guestDismissedOnboarding: true,
      });
      expect(resolved).toEqual({
        screen: 'auth',
        authMode: 'register',
        isFirstSetup: true,
        canBrowseBoard: false,
        canonicalPath: '/join',
      });
    }
  });

  it('shows the dedicated Auth screen on first unauthenticated visit to /', () => {
    const resolved = resolveScreen({
      route: { screen: 'app' },
      isAuthenticated: false,
      memberCount: 4,
      guestDismissedOnboarding: false,
    });
    expect(resolved).toEqual({
      screen: 'auth',
      authMode: 'register',
      isFirstSetup: false,
      canBrowseBoard: true,
      canonicalPath: '/join',
    });
  });

  it('honors direct /login and /join visits for unauthenticated users regardless of onboarding dismissal', () => {
    expect(
      resolveScreen({
        route: { screen: 'auth', mode: 'login' },
        isAuthenticated: false,
        memberCount: 4,
        guestDismissedOnboarding: false,
      }),
    ).toEqual({
      screen: 'auth',
      authMode: 'login',
      isFirstSetup: false,
      canBrowseBoard: true,
      canonicalPath: '/login',
    });

    expect(
      resolveScreen({
        route: { screen: 'auth', mode: 'register' },
        isAuthenticated: false,
        memberCount: 4,
        guestDismissedOnboarding: true,
      }),
    ).toEqual({
      screen: 'auth',
      authMode: 'register',
      isFirstSetup: false,
      canBrowseBoard: true,
      canonicalPath: '/join',
    });
  });

  it('shows the public read-only Board at / once a guest has chosen to browse', () => {
    const resolved = resolveScreen({
      route: { screen: 'app' },
      isAuthenticated: false,
      memberCount: 4,
      guestDismissedOnboarding: true,
    });
    expect(resolved).toEqual({
      screen: 'app',
      authMode: 'login',
      isFirstSetup: false,
      canBrowseBoard: true,
      canonicalPath: '/',
    });
  });

  it('always routes authenticated users to the main Board even if they open /login or /join', () => {
    for (const route of [
      { screen: 'app' } as const,
      { screen: 'auth', mode: 'login' } as const,
      { screen: 'auth', mode: 'register' } as const,
    ]) {
      const resolved = resolveScreen({
        route,
        isAuthenticated: true,
        memberCount: 4,
        guestDismissedOnboarding: false,
      });
      expect(resolved.screen).toBe('app');
      expect(resolved.canonicalPath).toBe('/');
    }
  });

  it('selects the right return action and protected view redirect rules', () => {
    expect(getAuthReturnAction({ canBrowseBoard: false }, false)).toBe('none');
    expect(getAuthReturnAction({ canBrowseBoard: false }, true)).toBe('none');
    expect(getAuthReturnAction({ canBrowseBoard: true }, false)).toBe('browse-board');
    expect(getAuthReturnAction({ canBrowseBoard: true }, true)).toBe('back-to-board');

    expect(shouldRedirectViewToAuth('account', false)).toBe(true);
    expect(shouldRedirectViewToAuth('account', true)).toBe(false);
    expect(shouldRedirectViewToAuth('board', false)).toBe(false);
    expect(shouldRedirectViewToAuth('matrix', false)).toBe(false);
    expect(shouldRedirectViewToAuth('leaderboard', false)).toBe(false);
  });

  it('builds descriptive document titles for each screen and mode', () => {
    expect(
      getDocumentTitle('SPBarOffice', {
        screen: 'app',
        authMode: 'login',
        isFirstSetup: false,
        canBrowseBoard: true,
        canonicalPath: '/',
      }),
    ).toBe('SPBarOffice — Office Daily Board');

    expect(
      getDocumentTitle('SPBarOffice', {
        screen: 'auth',
        authMode: 'login',
        isFirstSetup: false,
        canBrowseBoard: true,
        canonicalPath: '/login',
      }),
    ).toBe('Sign In — SPBarOffice');

    expect(
      getDocumentTitle('SPBarOffice', {
        screen: 'auth',
        authMode: 'register',
        isFirstSetup: false,
        canBrowseBoard: true,
        canonicalPath: '/join',
      }),
    ).toBe('Join SPBarOffice');

    expect(
      getDocumentTitle('SPBarOffice', {
        screen: 'auth',
        authMode: 'register',
        isFirstSetup: true,
        canBrowseBoard: false,
        canonicalPath: '/join',
      }),
    ).toBe('Set up SPBarOffice');
  });
});
