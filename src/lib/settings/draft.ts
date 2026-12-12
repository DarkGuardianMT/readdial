// The Settings form edits a copy (a draft) and saves it with Save. Another
// window can save settings meanwhile; then the form takes over the new values
// of the fields the reader did not touch, keeps the ones they did, and Save
// writes only what the reader changed.
// Pure module, unit-tested.

import type { Limits, Settings } from './schema';
import type { SettingsPatch } from './storage';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The fields that differ from `from` to `to`; limits field by field. */
export function settingsPatch(from: Settings, to: Settings): SettingsPatch {
  const patch: SettingsPatch = {};
  for (const key of Object.keys(to) as (keyof Settings)[]) {
    if (key === 'limits' || same(from[key], to[key])) continue;
    (patch as Record<string, unknown>)[key] = to[key];
  }
  const limits: Partial<Limits> = {};
  for (const key of Object.keys(to.limits) as (keyof Limits)[]) {
    if (from.limits[key] !== to.limits[key]) limits[key] = to.limits[key];
  }
  if (Object.keys(limits).length > 0) patch.limits = limits;
  return patch;
}

/**
 * The draft after the stored settings changed from `base` to `next`: fields
 * the reader changed in the draft stay as they are; the others take `next`.
 */
export function rebaseDraft(draft: Settings, base: Settings, next: Settings): Settings {
  const edited = settingsPatch(base, draft);
  return { ...next, ...edited, limits: { ...next.limits, ...edited.limits } };
}
