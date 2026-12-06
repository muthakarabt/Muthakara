import { router } from 'expo-router';

/**
 * "Home" means the home screen, wherever the student came from.
 * navigate('/') goes back to the home screen already in the stack (or opens it),
 * in one step. Two calls in a row (dismissAll, then replace) raced: the replace
 * could hit the subject page that was still on top.
 */
export function goHome(): void {
  router.navigate('/');
}
