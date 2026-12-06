import { router } from 'expo-router';

/**
 * "Home" means the home screen, wherever the student came from. A plain back
 * only went one step, so finishing a session opened from a subject landed on
 * the subject page instead.
 */
export function goHome(): void {
  // Pop every screen pushed on top of the home screen, then land on home either way.
  // dismissTo('/') alone did nothing when home was not in the stack, which left the subject page on screen.
  if (router.canDismiss()) router.dismissAll();
  router.replace('/');
}
