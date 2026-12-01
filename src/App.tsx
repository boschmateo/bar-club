import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppState,
  AppView,
  BadgeCategory,
  BadgeDefinition,
  BadgeIconKind,
  BadgeMaterial,
  BadgeRule,
  BadgeShape,
  ClubSettings,
  DayLog,
  ExerciseIconKind,
  ExerciseUnit,
  Member,
  PhysicalBadgeStatus,
  ProgressionAction,
  SessionLog,
  SessionPeriod,
  UserBadge,
} from './types';
import {
  DEFAULT_CLUB_TIMEZONE,
  evaluateDayWindows,
  formatSlotLockReason,
  getStartOfWeekKey,
  isSlotEditableNow,
  parseDateKey,
  resolveSessionWindows,
} from './lib/dates';
import { triggerHaptic } from './lib/audio';
import {
  ApiError,
  adminDeleteUser,
  adminResetPassword,
  createBadge,
  createExercise,
  exportBoardData,
  fetchBoard,
  grantBadge,
  loginAccount,
  logoutAccount,
  pinBadge,
  registerAccount,
  saveSlotLog,
  updateBadge,
  updateBadgePhysicalStatus,
  updateClubSettings,
  updateExercise,
  updateProfile,
  updateProgression,
} from './lib/api';
import { getBadgeUnlockCounts } from './lib/badges';
import {
  DEFAULT_REQUIRED_EXERCISES,
  computeMemberStats,
  computeTeamTotals,
  createEmptyDayLog,
  getActiveExercises,
  getDayLog,
  getSlotStatus,
  getUserExerciseTarget,
  getVisibleExercisesForUser,
  getWeeklyLevelUpItems,
  isSessionComplete,
  selectExercisesToCompleteSlot,
  sortLeaderboard,
} from './lib/stats';
import {
  dismissWelcomeBanner,
  hasGuestDismissedOnboarding,
  hasSeenLevelUpCelebration,
  hasUserLoggedAnyExercise,
  isWelcomeBannerPending,
  markGuestDismissedOnboarding,
  markLevelUpCelebrationSeen,
  markWelcomeBannerPending,
} from './lib/onboarding';
import {
  getDocumentTitle,
  parseAppRoute,
  readFromBoardHistoryState,
  resolveScreen,
  routeToPath,
  shouldRedirectViewToAuth,
} from './lib/routing';
import type { AppRoute, AuthMode } from './lib/routing';
import { Header } from './components/Header';
import { AuthScreen } from './components/AuthScreen';
import { WelcomeLaunchpad } from './components/WelcomeLaunchpad';
import { SessionConsole } from './components/SessionConsole';
import { MonthlyCalendar } from './components/MonthlyCalendar';
import { SideRail } from './components/SideRail';
import { WallMatrix } from './components/WallMatrix';
import { LeaderboardView } from './components/LeaderboardView';
import { AccountSettingsView } from './components/AccountSettingsView';
import { WeeklyLevelUpCelebration } from './components/WeeklyLevelUpCelebration';
import { BadgeInspectModal } from './components/BadgeInspectModal';
import { BadgeCoin2D } from './components/BadgeCoin2D';

function sessionLogToChecks(sessionLog: SessionLog): Record<string, boolean> {
  const checks: Record<string, boolean> = {};
  for (const [exId, entry] of Object.entries(sessionLog.exercises)) {
    if (entry?.completed) checks[exId] = true;
  }
  return checks;
}

const SLOT_LABEL: Record<SessionPeriod, string> = {
  am: 'Morning AM',
  pm: 'Afternoon PM',
  night: 'Night',
};

export function App() {
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [state, setState] = useState<AppState | null>(null);
  const stateRef = useRef<AppState | null>(null);
  stateRef.current = state;

  const clubTimezone = state?.settings.clubTimezone ?? DEFAULT_CLUB_TIMEZONE;
  const sessionWindows = useMemo(
    () => resolveSessionWindows(state?.settings.sessionWindows),
    [state?.settings.sessionWindows],
  );
  const daySchedule = useMemo(
    () => evaluateDayWindows(new Date(nowMs + clockOffsetMs), sessionWindows, clubTimezone),
    [nowMs, clockOffsetMs, sessionWindows, clubTimezone],
  );
  const todayKey = daySchedule.todayKey;
  const todayDate = useMemo(() => parseDateKey(todayKey), [todayKey]);
  const prevTodayKeyRef = useRef<string>(todayKey);

  const authGenRef = useRef(0);
  const hydrateSeqRef = useRef(0);
  const lastHydrateOkRef = useRef(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<AppView>('board');
  const [focusedMemberId, setFocusedMemberId] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [calendarScope, setCalendarScope] = useState<'member' | 'office'>('member');
  const [route, setRoute] = useState<AppRoute>(() => parseAppRoute(window.location.pathname));
  const [cameFromBoard, setCameFromBoard] = useState<boolean>(() =>
    readFromBoardHistoryState(window.history.state),
  );
  const [guestDismissed, setGuestDismissed] = useState<boolean>(() =>
    hasGuestDismissedOnboarding(),
  );
  const [welcomeVisible, setWelcomeVisible] = useState(false);
  const [levelUpDismissedKey, setLevelUpDismissedKey] = useState<string | null>(null);
  const [replayingLevelUp, setReplayingLevelUp] = useState(false);
  const [timerStartSignal, setTimerStartSignal] = useState(0);
  const [toast, setToast] = useState<{
    id: number;
    text: string;
    tone: SessionPeriod | 'emerald' | 'error';
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [badgeToast, setBadgeToast] = useState<{
    id: number;
    badge: BadgeDefinition;
    award: UserBadge;
    extraCount: number;
  } | null>(null);
  const badgeToastTimerRef = useRef<number | null>(null);
  const [leaderboardTab, setLeaderboardTab] = useState<'standings' | 'trophies'>('standings');
  const [inspectedBadge, setInspectedBadge] = useState<{
    badgeId: string;
    ownerId: string;
    stlPreview?: boolean;
  } | null>(null);
  const [viewMonth, setViewMonth] = useState<{ year: number; monthIndex: number }>({
    year: todayDate.getFullYear(),
    monthIndex: todayDate.getMonth(),
  });

  const syncServerClock = useCallback((board: AppState) => {
    if (board.serverNow) {
      const parsed = Date.parse(board.serverNow);
      if (!Number.isNaN(parsed)) {
        setClockOffsetMs(parsed - Date.now());
      }
    }
    setNowMs(Date.now());
  }, []);

  const navigateToRoute = useCallback(
    (
      nextRoute: AppRoute,
      options: { replace?: boolean; fromBoard?: boolean } = {},
    ) => {
      const nextPath = routeToPath(nextRoute);
      const nextFromBoard = nextRoute.screen === 'auth' ? Boolean(options.fromBoard) : false;
      const historyState = { fromBoard: nextFromBoard };
      const currentPath = window.location.pathname;
      const currentFromBoard = readFromBoardHistoryState(window.history.state);

      if (options.replace) {
        if (currentPath !== nextPath || currentFromBoard !== nextFromBoard) {
          window.history.replaceState(historyState, '', nextPath);
        }
      } else if (currentPath !== nextPath) {
        window.history.pushState(historyState, '', nextPath);
      } else if (currentFromBoard !== nextFromBoard) {
        window.history.replaceState(historyState, '', nextPath);
      }

      setRoute(nextRoute);
      setCameFromBoard(nextFromBoard);
    },
    [],
  );

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const parsed = parseAppRoute(window.location.pathname);
      setRoute(parsed);
      setCameFromBoard(
        parsed.screen === 'auth' ? readFromBoardHistoryState(event.state) : false,
      );
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const showToast = useCallback(
    (text: string, tone: SessionPeriod | 'emerald' | 'error' = 'emerald') => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToast({ id: Date.now(), text, tone });
      toastTimerRef.current = window.setTimeout(
        () => {
          setToast(null);
          toastTimerRef.current = null;
        },
        tone === 'error' ? 3800 : 2400,
      );
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (badgeToastTimerRef.current !== null) {
        window.clearTimeout(badgeToastTimerRef.current);
      }
    };
  }, []);

  // Live 1-second clock only on countdown views (and paused while inspecting a 3D trophy)
  useEffect(() => {
    if ((activeView !== 'board' && activeView !== 'matrix') || inspectedBadge) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeView, inspectedBadge]);

  const hydrate = useCallback(async (options: { force?: boolean } = {}) => {
    const now = Date.now();
    if (!options.force && stateRef.current && now - lastHydrateOkRef.current < 1_000) {
      return;
    }

    const seq = ++hydrateSeqRef.current;
    const genAtStart = authGenRef.current;

    try {
      const board = await fetchBoard();
      if (seq !== hydrateSeqRef.current || genAtStart !== authGenRef.current) {
        return;
      }

      lastHydrateOkRef.current = Date.now();
      syncServerClock(board);
      setState(board);
      setLoadError(null);
      setFocusedMemberId((prev) => {
        if (prev && board.members.some((m) => m.id === prev)) return prev;
        return board.currentUser?.id ?? board.members[0]?.id ?? null;
      });

      if (board.currentUser) {
        const hasPendingWelcome = isWelcomeBannerPending(board.currentUser.id);
        if (hasPendingWelcome) {
          if (hasUserLoggedAnyExercise(board.logs[board.currentUser.id])) {
            dismissWelcomeBanner(board.currentUser.id);
            setWelcomeVisible(false);
          } else {
            setWelcomeVisible(true);
          }
        }
      } else {
        setWelcomeVisible(false);
      }
    } catch (err) {
      if (seq !== hydrateSeqRef.current || genAtStart !== authGenRef.current) {
        return;
      }
      // Never wipe an already-hydrated session/board on transient deploy restarts (e.g. 502/503)
      if (!stateRef.current) {
        setLoadError(err instanceof Error ? err.message : 'Unable to reach SPBarOffice API.');
      }
    }
  }, [syncServerClock]);

  // Roll over selectedDate, calendar month, and Monday progression cleanly when midnight passes
  useEffect(() => {
    const prevToday = prevTodayKeyRef.current;
    if (prevToday === todayKey) return;
    prevTodayKeyRef.current = todayKey;
    setSelectedDate((prevSelected) => (prevSelected === prevToday ? todayKey : prevSelected));
    const parsed = parseDateKey(todayKey);
    setViewMonth({ year: parsed.getFullYear(), monthIndex: parsed.getMonth() });
    void hydrate({ force: true });
  }, [todayKey, hydrate]);

  useEffect(() => {
    void hydrate({ force: true });
  }, [hydrate]);

  useEffect(() => {
    const onResume = () => {
      setNowMs(Date.now());
      void hydrate();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        onResume();
      }
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setNowMs(Date.now());
        void hydrate({ force: true });
      }
    };
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [hydrate]);

  const resolvedScreen = useMemo(() => {
    if (!state) return null;
    return resolveScreen({
      route,
      isAuthenticated: Boolean(state.currentUser),
      memberCount: state.members.length,
      guestDismissedOnboarding: guestDismissed,
    });
  }, [state, route, guestDismissed]);

  useEffect(() => {
    if (!resolvedScreen) return;
    const currentPath = window.location.pathname;
    if (currentPath !== resolvedScreen.canonicalPath) {
      const nextFromBoard = resolvedScreen.screen === 'auth' ? cameFromBoard : false;
      window.history.replaceState(
        { fromBoard: nextFromBoard },
        '',
        resolvedScreen.canonicalPath,
      );
      setRoute(parseAppRoute(resolvedScreen.canonicalPath));
      if (resolvedScreen.screen !== 'auth') {
        setCameFromBoard(false);
      }
    }
  }, [resolvedScreen, cameFromBoard]);

  useEffect(() => {
    if (state && shouldRedirectViewToAuth(activeView, Boolean(state.currentUser))) {
      setActiveView('board');
      navigateToRoute({ screen: 'auth', mode: 'login' }, { replace: true, fromBoard: true });
    }
  }, [state, activeView, navigateToRoute]);

  useEffect(() => {
    if (state?.clubName && resolvedScreen) {
      document.title = getDocumentTitle(state.clubName, resolvedScreen);
    }
  }, [state?.clubName, resolvedScreen]);

  const handleSelectDate = useCallback((dateKey: string) => {
    setSelectedDate(dateKey);
    const parsed = parseDateKey(dateKey);
    setViewMonth({ year: parsed.getFullYear(), monthIndex: parsed.getMonth() });
  }, []);

  const handleChangeMonth = useCallback((delta: number) => {
    setViewMonth((prev) => {
      const d = new Date(prev.year, prev.monthIndex + delta, 1, 12, 0, 0, 0);
      return { year: d.getFullYear(), monthIndex: d.getMonth() };
    });
  }, []);

  const handleJumpToday = useCallback(() => {
    setSelectedDate(todayKey);
    const d = parseDateKey(todayKey);
    setViewMonth({ year: d.getFullYear(), monthIndex: d.getMonth() });
  }, [todayKey]);

  const persistOwnSlotLog = useCallback(
    (
      dateKey: string,
      slot: SessionPeriod,
      computeNext: (current: DayLog) => DayLog,
    ): boolean => {
      if (!state?.currentUser) return false;
      const liveSchedule = evaluateDayWindows(
        new Date(Date.now() + clockOffsetMs),
        state.settings.sessionWindows,
        state.settings.clubTimezone,
      );
      if (!isSlotEditableNow(dateKey, slot, liveSchedule)) {
        showToast(formatSlotLockReason(dateKey, slot, liveSchedule), 'error');
        setNowMs(Date.now());
        return false;
      }

      const myId = state.currentUser.id;
      const prevDay = getDayLog(state.logs, myId, dateKey);
      const nextDay = computeNext(prevDay);
      const nextSlot = nextDay[slot];

      setState((prev) => {
        if (!prev) return prev;
        const existingDay = getDayLog(prev.logs, myId, dateKey);
        return {
          ...prev,
          logs: {
            ...prev.logs,
            [myId]: {
              ...(prev.logs[myId] ?? {}),
              [dateKey]: {
                ...existingDay,
                [slot]: nextSlot,
              },
            },
          },
        };
      });

      void saveSlotLog(dateKey, slot, sessionLogToChecks(nextSlot))
        .then((res) => {
          const unlocked = res.newlyUnlockedBadges ?? [];
          setState((prev) => {
            if (!prev) return prev;
            const prevAwards = prev.userBadges ?? [];
            const nextAwards =
              unlocked.length > 0
                ? [
                    ...unlocked,
                    ...prevAwards.filter(
                      (existing) =>
                        !unlocked.some(
                          (u) => u.userId === existing.userId && u.badgeId === existing.badgeId,
                        ),
                    ),
                  ]
                : prevAwards;
            return {
              ...prev,
              logs: {
                ...prev.logs,
                [myId]: {
                  ...(prev.logs[myId] ?? {}),
                  [dateKey]: res.dayLog,
                },
              },
              userBadges: nextAwards,
            };
          });

          if (unlocked.length > 0) {
            const firstAward = unlocked[0];
            const def = stateRef.current?.badges?.find((b) => b.id === firstAward.badgeId);
            if (def) {
              triggerHaptic('sweep');
              if (badgeToastTimerRef.current !== null) {
                window.clearTimeout(badgeToastTimerRef.current);
              }
              setBadgeToast({
                id: Date.now(),
                badge: def,
                award: firstAward,
                extraCount: Math.max(0, unlocked.length - 1),
              });
              badgeToastTimerRef.current = window.setTimeout(() => {
                setBadgeToast(null);
                badgeToastTimerRef.current = null;
              }, 6000);
            }
          }
        })
        .catch((err: unknown) => {
          const msg =
            err instanceof ApiError && err.status >= 400 && err.status < 500
              ? err.message
              : 'Could not save — refreshing board';
          showToast(msg, 'error');
          setNowMs(Date.now());
          void hydrate({ force: true });
        });
      return true;
    },
    [state, clockOffsetMs, hydrate, showToast],
  );

  const handleToggleExercise = useCallback(
    (period: SessionPeriod, exerciseId: string) => {
      if (!state?.currentUser) return;
      const ex = state.exercises.find((e) => e.id === exerciseId);
      if (!ex) return;
      const activeExercises = getActiveExercises(state.exercises);
      const requiredPerSession =
        state.settings.requiredExercisesPerSession ?? DEFAULT_REQUIRED_EXERCISES;
      const { target } = getUserExerciseTarget(state.currentUser, ex, selectedDate);
      const prevDay = getDayLog(state.logs, state.currentUser.id, selectedDate);
      const wasChecked = Boolean(prevDay[period].exercises[exerciseId]?.completed);

      let completedSlotNow = false;
      let completedSweepNow = false;
      let bonusLoggedText: string | null = null;

      const accepted = persistOwnSlotLog(selectedDate, period, (currentDay) => {
        const wasSlotDone = isSessionComplete(
          currentDay[period],
          activeExercises,
          requiredPerSession,
        );
        const wasFullDay =
          isSessionComplete(currentDay.am, activeExercises, requiredPerSession) &&
          isSessionComplete(currentDay.pm, activeExercises, requiredPerSession) &&
          isSessionComplete(currentDay.night, activeExercises, requiredPerSession);

        const nextExercises = { ...currentDay[period].exercises };
        if (nextExercises[exerciseId]?.completed) {
          delete nextExercises[exerciseId];
        } else {
          nextExercises[exerciseId] = {
            completed: true,
            target,
            completedAt: new Date().toISOString(),
          };
        }
        const nextDay: DayLog = {
          ...currentDay,
          [period]: { ...currentDay[period], exercises: nextExercises },
        };
        const nextStatus = getSlotStatus(nextDay[period], activeExercises, requiredPerSession);
        const isSlotDone = nextStatus.done;
        const isFullDay =
          isSessionComplete(nextDay.am, activeExercises, requiredPerSession) &&
          isSessionComplete(nextDay.pm, activeExercises, requiredPerSession) &&
          isSessionComplete(nextDay.night, activeExercises, requiredPerSession);

        completedSlotNow = !wasSlotDone && isSlotDone;
        completedSweepNow = !wasFullDay && isFullDay;
        if (wasSlotDone && isSlotDone && !wasChecked && nextStatus.bonusCount > 0) {
          bonusLoggedText = `Bonus! ${ex.name} logged (${nextStatus.completedCount}/${nextStatus.requiredCount})`;
        }
        return nextDay;
      });
      if (!accepted) return;

      if (completedSweepNow) {
        triggerHaptic('sweep');
        showToast('3/3 Daily Sweep! All sessions locked in.', 'emerald');
      } else if (completedSlotNow) {
        triggerHaptic('success');
        showToast(`${SLOT_LABEL[period]} complete!`, period);
      } else if (bonusLoggedText) {
        triggerHaptic('tap');
        showToast(bonusLoggedText, 'emerald');
      } else {
        triggerHaptic('tap');
      }
    },
    [state, selectedDate, persistOwnSlotLog, showToast],
  );

  const handleToggleWholeSession = useCallback(
    (dateKey: string, period: SessionPeriod) => {
      if (!state?.currentUser) return;
      const activeExercises = getActiveExercises(state.exercises);
      const requiredPerSession =
        state.settings.requiredExercisesPerSession ?? DEFAULT_REQUIRED_EXERCISES;
      const me = state.currentUser;
      const visibleExercises = getVisibleExercisesForUser(
        activeExercises,
        me.hiddenExerciseIds,
        requiredPerSession,
      );

      let markedDone = false;
      let sweptDay = false;
      let doneSummary = '';

      const accepted = persistOwnSlotLog(dateKey, period, (currentDay) => {
        const alreadyDone = isSessionComplete(
          currentDay[period],
          activeExercises,
          requiredPerSession,
        );
        const wasFullDay =
          isSessionComplete(currentDay.am, activeExercises, requiredPerSession) &&
          isSessionComplete(currentDay.pm, activeExercises, requiredPerSession) &&
          isSessionComplete(currentDay.night, activeExercises, requiredPerSession);

        if (alreadyDone) {
          const remaining = { ...currentDay[period].exercises };
          for (const ex of activeExercises) {
            delete remaining[ex.id];
          }
          return { ...currentDay, [period]: { exercises: remaining } };
        }
        const toCheck = selectExercisesToCompleteSlot(
          currentDay[period],
          activeExercises,
          requiredPerSession,
          visibleExercises,
        );
        markedDone = toCheck.length > 0;
        const nowIso = new Date().toISOString();
        const nextExercises = { ...currentDay[period].exercises };
        for (const ex of toCheck) {
          const prev = nextExercises[ex.id];
          const { target } = getUserExerciseTarget(me, ex, dateKey);
          nextExercises[ex.id] = {
            completed: true,
            target: prev?.completed && prev.target > 0 ? prev.target : target,
            completedAt: prev?.completedAt ?? nowIso,
          };
        }
        const nextDay: DayLog = {
          ...currentDay,
          [period]: { exercises: nextExercises, completedAt: nowIso },
        };
        const nextStatus = getSlotStatus(nextDay[period], activeExercises, requiredPerSession);
        doneSummary =
          activeExercises.length > nextStatus.requiredCount
            ? ` (${nextStatus.completedCount}/${nextStatus.requiredCount})`
            : '';
        const isFullDay =
          isSessionComplete(nextDay.am, activeExercises, requiredPerSession) &&
          isSessionComplete(nextDay.pm, activeExercises, requiredPerSession) &&
          isSessionComplete(nextDay.night, activeExercises, requiredPerSession);
        sweptDay = !wasFullDay && isFullDay;
        return nextDay;
      });
      if (!accepted) return;

      if (sweptDay) {
        triggerHaptic('sweep');
        showToast('3/3 Daily Sweep! All sessions locked in.', 'emerald');
      } else if (markedDone) {
        triggerHaptic('success');
        showToast(`${SLOT_LABEL[period]} complete${doneSummary}!`, period);
      } else {
        triggerHaptic('tap');
      }
    },
    [state, persistOwnSlotLog, showToast],
  );

  const handleLogTimedExercise = useCallback(
    (period: SessionPeriod, exerciseId: string) => {
      if (!state?.currentUser) return;
      const ex = state.exercises.find((e) => e.id === exerciseId);
      if (!ex) return;
      const { target } = getUserExerciseTarget(state.currentUser, ex, selectedDate);

      const accepted = persistOwnSlotLog(selectedDate, period, (currentDay) => {
        const nextExercises = {
          ...currentDay[period].exercises,
          [exerciseId]: {
            completed: true,
            target,
            completedAt: new Date().toISOString(),
          },
        };
        return {
          ...currentDay,
          [period]: { ...currentDay[period], exercises: nextExercises },
        };
      });
      if (!accepted) return;
      showToast(`${target}s ${ex.name} logged for ${SLOT_LABEL[period]}`, period);
    },
    [state, selectedDate, persistOwnSlotLog, showToast],
  );

  const handleLogin = useCallback(
    async (username: string, password: string) => {
      authGenRef.current += 1;
      const board = await loginAccount({ username, password });
      authGenRef.current += 1;
      lastHydrateOkRef.current = Date.now();
      syncServerClock(board);
      markGuestDismissedOnboarding();
      setGuestDismissed(true);
      setState(board);
      setLoadError(null);
      setFocusedMemberId(board.currentUser?.id ?? board.members[0]?.id ?? null);
      setCalendarScope('member');
      setActiveView('board');
      navigateToRoute({ screen: 'app' }, { replace: true });
      if (
        board.currentUser &&
        isWelcomeBannerPending(board.currentUser.id) &&
        !hasUserLoggedAnyExercise(board.logs[board.currentUser.id])
      ) {
        setWelcomeVisible(true);
      } else {
        setWelcomeVisible(false);
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [navigateToRoute, syncServerClock],
  );

  const handleRegister = useCallback(
    async (input: {
      username: string;
      password: string;
      name: string;
      role: string;
      color: string;
      inviteCode?: string;
      baselines: Record<string, number>;
    }) => {
      authGenRef.current += 1;
      const board = await registerAccount(input);
      authGenRef.current += 1;
      lastHydrateOkRef.current = Date.now();
      syncServerClock(board);
      markGuestDismissedOnboarding();
      setGuestDismissed(true);
      if (board.currentUser) {
        markWelcomeBannerPending(board.currentUser.id);
        setWelcomeVisible(true);
      }
      setState(board);
      setLoadError(null);
      setFocusedMemberId(board.currentUser?.id ?? null);
      setCalendarScope('member');
      setSelectedDate(todayKey);
      setActiveView('board');
      navigateToRoute({ screen: 'app' }, { replace: true });
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [todayKey, navigateToRoute, syncServerClock],
  );

  const handleLogout = useCallback(async () => {
    authGenRef.current += 1;
    const board = await logoutAccount();
    authGenRef.current += 1;
    lastHydrateOkRef.current = Date.now();
    syncServerClock(board);
    markGuestDismissedOnboarding();
    setGuestDismissed(true);
    setState(board);
    setActiveView('board');
    navigateToRoute({ screen: 'app' }, { replace: true });
    setWelcomeVisible(false);
  }, [navigateToRoute, syncServerClock]);

  const handleBrowseBoard = useCallback(() => {
    markGuestDismissedOnboarding();
    setGuestDismissed(true);
    setActiveView('board');
    navigateToRoute({ screen: 'app' });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [navigateToRoute]);

  const handleOpenAuth = useCallback(
    (mode: AuthMode) => {
      navigateToRoute({ screen: 'auth', mode }, { fromBoard: true });
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [navigateToRoute],
  );

  const handleChangeAuthMode = useCallback(
    (mode: AuthMode) => {
      navigateToRoute({ screen: 'auth', mode }, { fromBoard: cameFromBoard });
    },
    [navigateToRoute, cameFromBoard],
  );

  const handleChangeView = useCallback(
    (view: AppView) => {
      triggerHaptic('tap');
      if (shouldRedirectViewToAuth(view, Boolean(state?.currentUser))) {
        handleOpenAuth('login');
        return;
      }
      setActiveView(view);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [state?.currentUser, handleOpenAuth],
  );

  const handleOpenReminders = useCallback(() => {
    triggerHaptic('tap');
    if (!state?.currentUser) {
      handleOpenAuth('login');
      return;
    }
    setActiveView('account');
    window.setTimeout(() => {
      document
        .getElementById('push-reminders')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  }, [state?.currentUser, handleOpenAuth]);

  const handleOpenTargetsSettings = useCallback(() => {
    triggerHaptic('tap');
    if (!state?.currentUser) {
      handleOpenAuth('login');
      return;
    }
    setActiveView('account');
    window.setTimeout(() => {
      document
        .getElementById('my-targets')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  }, [state?.currentUser, handleOpenAuth]);

  const handleDismissWelcome = useCallback(() => {
    if (state?.currentUser) {
      dismissWelcomeBanner(state.currentUser.id);
    }
    setWelcomeVisible(false);
  }, [state]);

  const handleStartWelcomeStopwatch = useCallback(() => {
    setSelectedDate(todayKey);
    const d = parseDateKey(todayKey);
    setViewMonth({ year: d.getFullYear(), monthIndex: d.getMonth() });
    setTimerStartSignal((n) => n + 1);
  }, [todayKey]);

  // Auto-dismiss welcome banner as soon as the new member checks off their first exercise
  useEffect(() => {
    const userId = state?.currentUser?.id;
    if (!welcomeVisible || !userId || !state) return;
    if (hasUserLoggedAnyExercise(state.logs[userId])) {
      dismissWelcomeBanner(userId);
      setWelcomeVisible(false);
    }
  }, [welcomeVisible, state]);

  const handleUpdateProfile = useCallback(
    async (patch: {
      name?: string;
      role?: string;
      color?: string;
      baselines?: Record<string, number>;
      hiddenExerciseIds?: string[];
      currentPassword?: string;
      newPassword?: string;
    }) => {
      const board = await updateProfile(patch);
      setState(board);
    },
    [],
  );

  const handleUpdateProgression = useCallback(
    async (payload: { action: ProgressionAction; exerciseId?: string }) => {
      const board = await updateProgression(payload);
      syncServerClock(board);
      setState(board);
      triggerHaptic('tap');
      const ex = payload.exerciseId
        ? board.exercises.find((e) => e.id === payload.exerciseId)
        : null;
      const scopeLabel = ex ? ex.name : 'All workouts';
      if (payload.action === 'resume') {
        showToast(`${scopeLabel}: weekly Monday level-up resumed.`, 'emerald');
      } else if (payload.action === 'step_back') {
        showToast(`${scopeLabel}: stepped back 1 level and holding pace.`, 'am');
      } else if (payload.action === 'hold_current') {
        showToast(`${scopeLabel}: holding current numbers until you resume.`, 'am');
      } else {
        showToast(`${scopeLabel}: holding at last numbers until you resume.`, 'am');
      }
    },
    [showToast, syncServerClock],
  );

  const handleUpdateSettings = useCallback(
    async (patch: Partial<ClubSettings> & { clubName?: string }) => {
      const board = await updateClubSettings(patch);
      syncServerClock(board);
      setState(board);
    },
    [syncServerClock],
  );

  const handleCreateExercise = useCallback(
    async (input: {
      name: string;
      unit: ExerciseUnit;
      defaultBaseline: number;
      weeklyIncrement: number;
      icon?: ExerciseIconKind;
    }) => {
      const board = await createExercise(input);
      setState(board);
    },
    [],
  );

  const handleUpdateExercise = useCallback(
    async (
      exerciseId: string,
      patch: {
        name?: string;
        unit?: ExerciseUnit;
        defaultBaseline?: number;
        weeklyIncrement?: number;
        icon?: ExerciseIconKind;
        sortOrder?: number;
        active?: boolean;
      },
    ) => {
      const board = await updateExercise(exerciseId, patch);
      setState(board);
    },
    [],
  );

  const handleAdminDeleteUser = useCallback(async (userId: string) => {
    const board = await adminDeleteUser(userId);
    setState(board);
  }, []);

  const handlePinBadge = useCallback(async (badgeId: string | null) => {
    const board = await pinBadge(badgeId);
    setState(board);
    showToast(badgeId ? 'Pinned badge to your name!' : 'Unpinned badge.', 'emerald');
  }, [showToast]);

  const handleCreateBadge = useCallback(
    async (payload: {
      name: string;
      description: string;
      category?: BadgeCategory;
      shape?: BadgeShape;
      material?: BadgeMaterial;
      icon?: BadgeIconKind;
      rule: BadgeRule;
      isPhysical?: boolean;
      backfillExisting?: boolean;
    }): Promise<number> => {
      const res = await createBadge(payload);
      setState(res);
      return res.newlyAwardedCount ?? 0;
    },
    [],
  );

  const handleUpdateBadge = useCallback(
    async (badgeId: string, patch: { isPhysical?: boolean; active?: boolean }) => {
      const board = await updateBadge(badgeId, patch);
      setState(board);
    },
    [],
  );

  const handleGrantBadge = useCallback(
    async (
      badgeId: string,
      payload: { userId: string; dedication?: string; physicalStatus?: PhysicalBadgeStatus },
    ) => {
      const board = await grantBadge(badgeId, payload);
      setState(board);
    },
    [],
  );

  const handleUpdateBadgePhysicalStatus = useCallback(
    async (userId: string, badgeId: string, status: PhysicalBadgeStatus) => {
      const board = await updateBadgePhysicalStatus(userId, badgeId, status);
      setState(board);
    },
    [],
  );

  const handleInspectBadge = useCallback(
    (badge: BadgeDefinition, owner: Member, _award: UserBadge | null, stlPreview = false) => {
      triggerHaptic('tap');
      setInspectedBadge({ badgeId: badge.id, ownerId: owner.id, stlPreview });
    },
    [],
  );

  const handleCloseInspectBadge = useCallback(() => {
    setInspectedBadge(null);
  }, []);

  const badgeUnlockCounts = useMemo(
    () => getBadgeUnlockCounts(state?.userBadges),
    [state?.userBadges],
  );

  const handleOpenTrophyCase = useCallback(() => {
    triggerHaptic('tap');
    setLeaderboardTab('trophies');
    setActiveView('leaderboard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleInspectFromSideRail = useCallback(
    (memberId: string) => {
      triggerHaptic('tap');
      setFocusedMemberId(memberId);
      setCalendarScope('member');
      const member = state?.members.find((m) => m.id === memberId);
      if (member) {
        showToast(`Viewing ${member.name}’s calendar`, 'am');
      }
      if (window.innerWidth <= 1040) {
        document
          .getElementById('monthly-calendar')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [state, showToast],
  );

  const rankedStats = useMemo(() => {
    if (!state) return [];
    const list = state.members.map((member) =>
      computeMemberStats(member, state.exercises, state.logs, todayKey, state.settings, 'month'),
    );
    return sortLeaderboard(list);
  }, [state, todayKey]);

  const allTimeTotals = useMemo(() => {
    if (!state) return null;
    return computeTeamTotals(state, todayKey, 'all');
  }, [state, todayKey]);

  if (!state || !allTimeTotals || !resolvedScreen) {
    return (
      <div className={`app-shell ${route.screen === 'auth' ? 'is-auth-screen' : ''}`}>
        {loadError ? (
          <div className="loading-shell" role="status" aria-label="Connection error">
            <div className="panel" style={{ padding: 24 }}>
              <h1>Could not connect to SPBarOffice server</h1>
              <p className="panel-sub">{loadError}</p>
              <div style={{ marginTop: 12 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void hydrate({ force: true })}
                >
                  Retry
                </button>
              </div>
            </div>
          </div>
        ) : route.screen === 'auth' ? (
          <div
            className={`auth-loading-shell ${route.mode === 'register' ? 'is-onboarding' : 'is-signin'}`}
            role="status"
            aria-label="Loading SPBarOffice"
          >
            <div className="auth-loading-brand" />
            <div className="auth-loading-card" />
          </div>
        ) : (
          <div className="loading-shell" role="status" aria-label="Loading SPBarOffice">
            <div className="skeleton-bar" />
            <div className="skeleton-grid">
              <div className="skeleton-block" />
              <div className="skeleton-block" />
            </div>
          </div>
        )}
      </div>
    );
  }

  if (resolvedScreen.screen === 'auth') {
    return (
      <div className="app-shell is-auth-screen">
        <AuthScreen
          clubName={state.clubName}
          mode={resolvedScreen.authMode}
          isFirstSetup={resolvedScreen.isFirstSetup}
          canBrowseBoard={resolvedScreen.canBrowseBoard}
          cameFromBoard={cameFromBoard}
          requiresInviteCode={Boolean(state.settings.hasInviteCode)}
          exercises={state.exercises}
          members={state.members}
          settings={state.settings}
          todayKey={todayKey}
          onChangeMode={handleChangeAuthMode}
          onLogin={handleLogin}
          onRegister={handleRegister}
          onBrowseBoard={handleBrowseBoard}
        />
      </div>
    );
  }

  const currentUser = state.currentUser;
  const currentStats = currentUser
    ? (rankedStats.find((s) => s.member.id === currentUser.id) ?? null)
    : null;
  const focusedMember =
    state.members.find((m) => m.id === focusedMemberId) ?? currentUser ?? state.members[0] ?? null;
  const ownDayLog = currentUser
    ? getDayLog(state.logs, currentUser.id, selectedDate)
    : createEmptyDayLog();

  const currentWeekMon = getStartOfWeekKey(todayKey);
  const weeklyLevelUpItems = currentUser
    ? getWeeklyLevelUpItems(currentUser, state.exercises, todayKey)
    : [];
  const levelUpKey = currentUser ? `${currentUser.id}:${currentWeekMon}` : null;
  const showLevelUpCelebration = Boolean(
    currentUser &&
      !welcomeVisible &&
      weeklyLevelUpItems.length > 0 &&
      (replayingLevelUp ||
        (levelUpDismissedKey !== levelUpKey &&
          !hasSeenLevelUpCelebration(currentUser.id, currentWeekMon))),
  );

  const dismissLevelUpCelebration = () => {
    if (currentUser) {
      markLevelUpCelebrationSeen(currentUser.id, currentWeekMon);
      setLevelUpDismissedKey(`${currentUser.id}:${currentWeekMon}`);
    }
    setReplayingLevelUp(false);
  };

  return (
    <div className="app-shell">
      <Header
        clubName={state.clubName}
        exercises={state.exercises}
        requiredExercisesPerSession={state.settings.requiredExercisesPerSession}
        todayKey={todayKey}
        activeView={activeView}
        onChangeView={handleChangeView}
        currentUser={currentUser}
        onOpenAuth={handleOpenAuth}
        onOpenReminders={handleOpenReminders}
        onLogout={() => void handleLogout()}
      />

      <main className="main-container">
        <div key={activeView} className="view-stage">
          {activeView === 'board' && (
            <div className="board-grid">
              <div className="board-primary">
                {welcomeVisible && currentUser && (
                  <WelcomeLaunchpad
                    clubName={state.clubName}
                    currentUser={currentUser}
                    exercises={state.exercises}
                    requiredExercisesPerSession={state.settings.requiredExercisesPerSession}
                    todayKey={todayKey}
                    daySchedule={daySchedule}
                    onStartStopwatch={handleStartWelcomeStopwatch}
                    onCheckFirstSession={(period) => {
                      setSelectedDate(todayKey);
                      handleToggleWholeSession(todayKey, period);
                    }}
                    onDismiss={handleDismissWelcome}
                  />
                )}

                <SessionConsole
                  currentUser={currentUser}
                  currentStats={currentStats}
                  exercises={state.exercises}
                  settings={state.settings}
                  memberLogs={currentUser ? state.logs[currentUser.id] : undefined}
                  requiredExercisesPerSession={state.settings.requiredExercisesPerSession}
                  selectedDate={selectedDate}
                  todayKey={todayKey}
                  daySchedule={daySchedule}
                  dayLog={ownDayLog}
                  timerStartSignal={timerStartSignal}
                  onSelectDate={handleSelectDate}
                  onToggleExercise={handleToggleExercise}
                  onToggleWholeSession={(period) => handleToggleWholeSession(selectedDate, period)}
                  onLogTimedExercise={handleLogTimedExercise}
                  onOpenTargetsSettings={handleOpenTargetsSettings}
                  onOpenAuth={handleOpenAuth}
                />

                <MonthlyCalendar
                  state={state}
                  year={viewMonth.year}
                  monthIndex={viewMonth.monthIndex}
                  todayKey={todayKey}
                  selectedDate={selectedDate}
                  hasActiveWindow={Boolean(daySchedule.activeSlot)}
                  calendarScope={calendarScope}
                  focusedMember={focusedMember}
                  onChangeMonth={handleChangeMonth}
                  onJumpToday={handleJumpToday}
                  onChangeScope={setCalendarScope}
                  onSelectDate={handleSelectDate}
                  onFocusMember={(memberId) => {
                    setFocusedMemberId(memberId);
                    setCalendarScope('member');
                  }}
                />
              </div>

              <SideRail
                state={state}
                rankedStats={rankedStats}
                teamTotals={allTimeTotals}
                selectedDate={selectedDate}
                todayKey={todayKey}
                activeMemberId={currentUser?.id ?? ''}
                onSelectMember={handleInspectFromSideRail}
                onOpenLeaderboard={() => handleChangeView('leaderboard')}
              />
            </div>
          )}

          {activeView === 'matrix' && (
            <WallMatrix
              state={state}
              rankedStats={rankedStats}
              todayKey={todayKey}
              daySchedule={daySchedule}
              currentUserId={currentUser?.id ?? null}
              onToggleOwnSession={handleToggleWholeSession}
              onInspectMemberOnBoard={(dateKey, memberId) => {
                setFocusedMemberId(memberId);
                handleSelectDate(dateKey);
                setCalendarScope('member');
                handleChangeView('board');
              }}
              onOpenAuth={handleOpenAuth}
            />
          )}

          {activeView === 'leaderboard' && (
            <LeaderboardView
              key={`lb-${leaderboardTab}`}
              state={state}
              todayKey={todayKey}
              activeMemberId={currentUser?.id ?? ''}
              initialTab={leaderboardTab}
              initialTrophyMemberId={currentUser?.id ?? state.members[0]?.id}
              onSelectMember={(memberId) => {
                setFocusedMemberId(memberId);
                setCalendarScope('member');
                handleChangeView('board');
              }}
              onInspectBadge={handleInspectBadge}
            />
          )}

          {activeView === 'account' && currentUser && (
            <AccountSettingsView
              state={state}
              currentUser={currentUser}
              todayKey={todayKey}
              onLogout={handleLogout}
              onUpdateProfile={handleUpdateProfile}
              onUpdateProgression={handleUpdateProgression}
              onReplayLevelUp={
                weeklyLevelUpItems.length > 0 ? () => setReplayingLevelUp(true) : undefined
              }
              onUpdateSettings={handleUpdateSettings}
              onCreateExercise={handleCreateExercise}
              onUpdateExercise={handleUpdateExercise}
              onAdminResetPassword={async (userId, pw) => {
                await adminResetPassword(userId, pw);
              }}
              onAdminDeleteUser={handleAdminDeleteUser}
              onExportJson={exportBoardData}
              onCreateBadge={handleCreateBadge}
              onUpdateBadge={handleUpdateBadge}
              onGrantBadge={handleGrantBadge}
              onUpdateBadgePhysicalStatus={handleUpdateBadgePhysicalStatus}
              onInspectBadge={handleInspectBadge}
              onOpenTrophyCase={handleOpenTrophyCase}
            />
          )}
        </div>
      </main>

      {inspectedBadge && (() => {
        const badgeDef = (state.badges ?? []).find((b) => b.id === inspectedBadge.badgeId);
        const owner = state.members.find((m) => m.id === inspectedBadge.ownerId) ?? null;
        if (!badgeDef) return null;
        const award =
          (state.userBadges ?? []).find(
            (ub) => ub.userId === inspectedBadge.ownerId && ub.badgeId === inspectedBadge.badgeId,
          ) ?? null;
        return (
          <BadgeInspectModal
            badge={badgeDef}
            award={award}
            owner={owner}
            currentUser={currentUser}
            ownerLogs={owner ? state.logs[owner.id] : undefined}
            exercises={state.exercises}
            settings={state.settings}
            todayKey={todayKey}
            unlockedByCount={badgeUnlockCounts.get(badgeDef.id) ?? 0}
            totalMembers={state.members.length}
            initialStlPreview={inspectedBadge.stlPreview}
            onClose={handleCloseInspectBadge}
            onPinBadge={handlePinBadge}
            onUpdatePhysicalStatus={handleUpdateBadgePhysicalStatus}
          />
        );
      })()}

      {showLevelUpCelebration && currentUser && (
        <WeeklyLevelUpCelebration
          member={currentUser}
          weekMondayKey={currentWeekMon}
          items={weeklyLevelUpItems}
          onAccept={dismissLevelUpCelebration}
          onStayAtLastNumbers={async () => {
            dismissLevelUpCelebration();
            await handleUpdateProgression({ action: 'hold_last' });
          }}
          onEditInSettings={() => {
            dismissLevelUpCelebration();
            handleOpenTargetsSettings();
          }}
        />
      )}

      {badgeToast && currentUser && (
        <div
          key={badgeToast.id}
          className="badge-unlock-toast"
          role="status"
          aria-live="polite"
        >
          <BadgeCoin2D
            shape={badgeToast.badge.shape}
            material={badgeToast.badge.material}
            icon={badgeToast.badge.icon}
            size={34}
          />
          <div className="badge-unlock-toast-copy">
            <strong>
              Trophy Unlocked: {badgeToast.badge.name}
              {badgeToast.extraCount > 0 ? ` (+${badgeToast.extraCount})` : ''}
            </strong>
            <span>
              {badgeToast.badge.isPhysical
                ? '3D Print Edition queued for your desk.'
                : 'Added permanently to your trophies.'}
            </span>
          </div>
          <button
            type="button"
            className="badge-unlock-toast-btn"
            onClick={() => {
              const targetBadge = badgeToast.badge;
              setBadgeToast(null);
              setInspectedBadge({ badgeId: targetBadge.id, ownerId: currentUser.id });
            }}
          >
            Inspect 3D →
          </button>
        </div>
      )}

      {toast && !badgeToast && (
        <div
          key={toast.id}
          className={`action-toast is-${toast.tone}`}
          role="status"
          aria-live="polite"
        >
          <span className="action-toast-dot" aria-hidden="true" />
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}

export default App;
