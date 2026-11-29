export const routeContext = {
  id: Symbol.for('blokd.router.context'),
  defaultValue: null as { url: string; params: Record<string, string> } | null,
};
