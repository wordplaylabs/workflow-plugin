// The types of catalogue.mjs's exports, for its tests: the script stays plain
// JavaScript so Claude Code runs it with node and nothing else.
export function catalogueFiles(path: string): { path: string; name: string }[];
export function tierOf(rule: string): { id: string; statement: string; tag: string } | null;
export function paragraphs(text: string): { item: string; line: number }[];
export function untiered(text: string): string[];
export function agentsChoice(text: string): string[];
