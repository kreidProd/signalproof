import { describe, expect, it } from 'vitest';
import { isEditableTarget, resolveShortcut } from './shortcuts';

describe('shortcuts', () => {
  it('detects editable targets', () => {
    expect(isEditableTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: false } as unknown as EventTarget)).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });

  it('resolves Cmd+K / Ctrl+K and Escape even inside inputs', () => {
    const input = { tagName: 'INPUT' } as unknown as EventTarget;
    expect(resolveShortcut({ key: 'k', metaKey: true, target: input })).toBe('open_palette');
    expect(resolveShortcut({ key: 'K', ctrlKey: true, target: input })).toBe('open_palette');
    expect(resolveShortcut({ key: 'Escape', target: input })).toBe('close_overlay');
  });

  it('suppresses single-key shortcuts inside editable targets', () => {
    const input = { tagName: 'INPUT' } as unknown as EventTarget;
    expect(resolveShortcut({ key: 'c', target: input })).toBeNull();
    expect(resolveShortcut({ key: 'j', target: input })).toBeNull();
    expect(resolveShortcut({ key: 'Enter', target: input })).toBeNull();
  });

  it('maps Linear single-key shortcuts when not editing', () => {
    const body = { tagName: 'BODY' } as unknown as EventTarget;
    expect(resolveShortcut({ key: 'c', target: body })).toBe('quick_create');
    expect(resolveShortcut({ key: 's', target: body })).toBe('open_status_picker');
    expect(resolveShortcut({ key: 'p', target: body })).toBe('open_priority_picker');
    expect(resolveShortcut({ key: 'l', target: body })).toBe('open_label_picker');
    expect(resolveShortcut({ key: 'j', target: body })).toBe('move_down');
    expect(resolveShortcut({ key: 'k', target: body })).toBe('move_up');
    expect(resolveShortcut({ key: 'Enter', target: body })).toBe('open_selected');
    expect(resolveShortcut({ key: 'b', target: body })).toBe('toggle_view');
    expect(resolveShortcut({ key: '/', target: body })).toBe('focus_filter');
  });
});
