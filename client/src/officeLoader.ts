/** The office is a separate file with the whole game engine, so the entry screen does not wait for it. */
export const loadOffice = () => import('./office/Office.tsx').then((module) => ({ default: module.Office }));
