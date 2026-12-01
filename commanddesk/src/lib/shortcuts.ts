export type ShortcutAction =
  | 'open_palette'
  | 'quick_create'
  | 'open_status_picker'
  | 'open_priority_picker'
  | 'open_label_picker'
  | 'move_down'
  | 'move_up'
  | 'open_selected'
  | 'close_overlay'
  | 'toggle_view'
  | 'focus_filter';

export interface ShortcutEventLike {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  target?: EventTarget | null;
}

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

export function isEditableTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  if (el.isContentEditable) return true;
  if (typeof el.tagName === 'string' && EDITABLE_TAGS.has(el.tagName.toUpperCase())) {
    return true;
  }
  return false;
}

const SINGLE_KEY_MAP: Record<string, ShortcutAction> = {
  c: 'quick_create',
  s: 'open_status_picker',
  p: 'open_priority_picker',
  l: 'open_label_picker',
  j: 'move_down',
  k: 'move_up',
  b: 'toggle_view',
  '/': 'focus_filter',
  enter: 'open_selected',
};

export function resolveShortcut(event: ShortcutEventLike): ShortcutAction | null {
  const lower = event.key.toLowerCase();
  const hasPrimaryMod = Boolean(event.metaKey || event.ctrlKey);
  if (hasPrimaryMod && !event.altKey && lower === 'k') {
    return 'open_palette';
  }
  if (event.key === 'Escape') {
    return 'close_overlay';
  }
  if (hasPrimaryMod || event.altKey || isEditableTarget(event.target)) {
    return null;
  }
  return SINGLE_KEY_MAP[lower] ?? null;
}
