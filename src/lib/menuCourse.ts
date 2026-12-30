export type MenuCourse = 'starter' | 'main_course' | 'dessert';
/** Cart / request: none = staff cleared the default. null = inherit catalog default. */
export type CartCourse = MenuCourse | 'none' | null;

export const MENU_COURSES: Array<{ id: MenuCourse; label: string; short: string }> = [
  { id: 'starter', label: 'Starter', short: 'Starter' },
  { id: 'main_course', label: 'Main', short: 'Main' },
  { id: 'dessert', label: 'Dessert', short: 'Dessert' },
];

export function parseMenuCourse(raw: unknown): MenuCourse | null {
  const value = String(raw ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (value === 'starter' || value === 'starters' || value === 'appetizer') return 'starter';
  if (value === 'main' || value === 'mains' || value === 'main_course' || value === 'maincourse') return 'main_course';
  if (value === 'dessert' || value === 'desserts') return 'dessert';
  return null;
}

export function courseLabel(course: MenuCourse | 'none' | null | undefined): string {
  if (course === 'starter') return 'Starter';
  if (course === 'main_course') return 'Main';
  if (course === 'dessert') return 'Dessert';
  return '';
}

export function courseBadgeClass(course: MenuCourse | null | undefined): string {
  if (course === 'starter') return 'border-lime-500/35 bg-lime-500/15 text-lime-400';
  if (course === 'main_course') return 'border-sky-500/35 bg-sky-500/15 text-sky-400';
  if (course === 'dessert') return 'border-fuchsia-500/35 bg-fuchsia-500/15 text-fuchsia-400';
  return '';
}

/** Omit when inheriting the menu default. Send none when staff cleared it. */
export function courseRequestValue(course: CartCourse | undefined): MenuCourse | 'none' | undefined {
  if (course === 'none') return 'none';
  if (course === 'starter' || course === 'main_course' || course === 'dessert') return course;
  return undefined;
}
