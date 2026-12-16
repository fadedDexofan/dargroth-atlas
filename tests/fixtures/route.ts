import { vi } from 'vitest';

// Keep the real route, planner, Live polling and persistence. Record only the
// controls that get published. Browser tests cover focus, layout and painting.
export const draw = vi.fn();
export const build = vi.fn();
export const resize = vi.fn();
export const focus = vi.fn();
export const project = vi.fn();
export const fit = vi.fn();
export const jumpTo = vi.fn();
export const emphasize = <T>(value: T) => value;

export class Control extends EventTarget {
  children: Control[] = [];
  parentElement: Control | null = null;
  type = '';
  className = '';
  textContent = '';
  dataset: { stage?: string } = {};
  style = {};
  disabled = false;
  checked = false;
  open = false;
  onclick?: (event: Event) => void;
  classList = { add() {}, remove() {}, contains: () => false, toggle() {} };
  getContext() {
    return {};
  }
  contains() {
    return false;
  }
  querySelector() {
    return null;
  }
  setAttribute() {}
  after() {}
  add() {}
  close() {}
  insertAdjacentHTML() {}
  private attach(child: Control) {
    const previous = child.parentElement?.children;
    const index = previous?.indexOf(child) ?? -1;
    if (previous && index !== -1) previous.splice(index, 1);
    child.parentElement = this;
    return child;
  }
  append(...children: (Control | string)[]) {
    for (const child of children) if (typeof child !== 'string') this.children.push(this.attach(child));
  }
  prepend(...children: Control[]) {
    this.children.unshift(...children.map((child) => this.attach(child)));
  }
  replaceChildren(...children: Control[]) {
    for (const child of this.children) child.parentElement = null;
    this.children = [];
    this.append(...children);
  }
  all(): Control[] {
    return [this, ...this.children.flatMap((node) => node.all())];
  }
  click() {
    if (!this.onclick || this.disabled) throw Error('Inactive control ' + this.textContent);
    const event = new Event('click', { cancelable: true });
    this.onclick(event);
    return !event.defaultPrevented;
  }
}

const controls = new Map<string, Control>();
export function control(id: string) {
  const node = controls.get(id) ?? new Control();
  controls.set(id, node);
  return node;
}
