// Discover pages share the same path in the phone and TV apps; kept as a
// hook point for any route that differs.
export function tvRoute(phoneHref: string): string {
  return phoneHref;
}
