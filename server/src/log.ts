/** The single place where the server writes to the console. */
export const log = {
  info(message: string): void {
    console.log(message);
  },
  warn(message: string): void {
    console.warn(message);
  },
  error(message: string, detail?: unknown): void {
    if (detail === undefined) {
      console.error(message);
    } else {
      console.error(message, detail);
    }
  },
};
