import type { StackNavigationProp } from '@react-navigation/stack';
import type { RootStackParamList } from '../types';

type StackNav = StackNavigationProp<RootStackParamList, keyof RootStackParamList>;

type ResetRouteItem = {
  name: keyof RootStackParamList;
  params?: Record<string, unknown>;
};

/**
 * Returns smoothly to the warm Home root without unmounting StudioScreen or
 * replaying cold-launch reveal animations whenever Home is already at index 0.
 * Falls back to a clean reset only when Home is absent (e.g. cold-resumed Processing).
 */
export function returnHomePreservingStack(navigation: StackNav): void {
  const state = navigation.getState();
  const routes = state?.routes ?? [];
  if (routes.length > 1 && routes[0]?.name === 'Home') {
    navigation.popToTop();
    return;
  }
  if (routes.length === 1 && routes[0]?.name === 'Home') {
    return;
  }
  navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
}

/**
 * Resets the stack to [Home, ...extraRoutes] while preserving the existing Home
 * route key when present so StudioScreen, StudyHub, and Notebook remain warm
 * in memory and never replay the cold-launch purple splash curtain.
 */
export function resetPreservingHome(
  navigation: StackNav,
  extraRoutes: readonly ResetRouteItem[],
): void {
  const state = navigation.getState();
  const existingHome = state?.routes?.find((route) => route.name === 'Home');
  const homeRoute = existingHome
    ? { name: 'Home' as const, key: existingHome.key }
    : { name: 'Home' as const };
  navigation.reset({
    index: extraRoutes.length,
    routes: [homeRoute, ...extraRoutes] as never,
  });
}
