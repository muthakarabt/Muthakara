import { router } from 'expo-router';

/**
 * "Home" means the home screen, wherever the student came from. A plain back
 * only went one step, so finishing a session opened from a subject landed on
 * the subject page instead.
 */
export function goHome(): void {
  if (router.canDismiss()) router.dismissTo('/');
  else router.replace('/');
}
