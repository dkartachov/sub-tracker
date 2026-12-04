/**
 * Runs a widget's layout the way the widget's own runtime does: as the source text the `'widget'`
 * directive turns it into, with nothing in scope but the JSX functions, the Expo UI components and
 * modifiers. A reference to anything else (a Babel helper, an import) fails here as it would on
 * the home screen. Test files that use it mock `expo-widgets` with `widgetsMock` first, so
 * `createWidget` hands back the layout's source.
 */
import type { UpcomingWidgetCharge, UpcomingWidgetProps } from '@/widgets/upcoming-widget';

/** For `jest.mock('expo-widgets', widgetsMock)`. */
export const widgetsMock = () => ({
  createWidget: (_name: string, layout: unknown, initialProps: unknown) => ({ layout, initialProps }),
});

const COMPONENTS = ['Box', 'Column', 'Row', 'Text'];
const MODIFIERS = ['background', 'cornerRadius', 'fillMaxSize', 'fillMaxWidth', 'padding', 'paddingAll'];

type Element = { type: string; props: { children?: unknown } };

/** The texts a widget shows on `day` (`YYYY-MM-DD`, at noon local time), top to bottom. */
export function renderWidgetLayout(
  widget: unknown,
  props: UpcomingWidgetProps,
  day: string,
  colorScheme: 'light' | 'dark' = 'light'
): string[] {
  const source = (widget as { layout: string }).layout;
  jest.useFakeTimers({ now: new Date(`${day}T12:00:00`) });
  try {
    const jsx = (type: string, elementProps: Element['props']): Element => ({ type, props: elementProps });
    const layout = new Function('_jsx', '_jsxs', ...COMPONENTS, ...MODIFIERS, `return (${source});`)(
      jsx,
      jsx,
      ...COMPONENTS,
      ...MODIFIERS.map((name) => () => name)
    );
    return texts(layout(props, { colorScheme }));
  } finally {
    jest.useRealTimers();
  }
}

function texts(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(texts);
  if (node && typeof node === 'object' && 'props' in node) {
    const { type, props } = node as Element;
    if (type === 'Text') return [String(props.children)];
    return texts(props.children);
  }
  return [];
}

/** A charge as the app sends it, on a single day unless `until` says otherwise. */
export function widgetCharge(
  overrides: Partial<UpcomingWidgetCharge> & Pick<UpcomingWidgetCharge, 'name' | 'from'>
): UpcomingWidgetCharge {
  return { amount: '€10.00', until: overrides.from, date: overrides.from, isTrialEnd: false, ...overrides };
}

export function widgetProps(upcoming: UpcomingWidgetCharge[]): UpcomingWidgetProps {
  return { monthly: '€55.00', upcoming, emptyText: 'Nothing coming up.', staleText: 'Open the app.' };
}
