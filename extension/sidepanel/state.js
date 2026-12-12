// Shared app state + a tiny event bus for the side panel.
export const state = {
  settings: null,
  conn: { status: 'checking', error: null, version: '' }, // checking | ok | offline | cors | nomodel
  models: [],
  model: '',
  visionModel: '',
  view: 'chat',
  full: false,
};

const bus = new EventTarget();
export const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));
export const on = (name, fn) => {
  const l = (e) => fn(e.detail);
  bus.addEventListener(name, l);
  return () => bus.removeEventListener(name, l);
};
