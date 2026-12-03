/** Phones run one copy of the app, so there is nothing to wait for. */
export function useSingleTab(): boolean {
  return true;
}

export function tabMoving(): boolean {
  return false;
}
